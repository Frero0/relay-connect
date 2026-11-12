import { Server, Socket } from "socket.io";
import { randomUUID } from "node:crypto";
import type { Server as HttpServer } from "node:http";
import type { Store } from "./db.js";
import type { Auth, User } from "./auth.js";
import type { Events } from "./events.js";
import type { Call } from "../src/types.js";
import { ApiError, identifier } from "./validation.js";
interface Active {
  call: Call;
  callerSocket: string;
  calleeSocket?: string;
  connected: Set<string>;
  timer: ReturnType<typeof setTimeout>;
}
export class Calls {
  io: Server;
  active = new Map<string, Active>();
  ringMs = 45000;
  connectMs = 30000;
  constructor(
    server: HttpServer,
    public store: Store,
    public auth: Auth,
    public events: Events,
    origin?: string,
  ) {
    const interrupted = this.store.db
      .prepare("SELECT * FROM calls WHERE state!='ended'")
      .all() as unknown as Call[];
    this.io = new Server(server, {
      maxHttpBufferSize: 100000,
      pingInterval: 10000,
      pingTimeout: 10000,
      allowRequest: (req, done) => {
        const expected = origin || `http://${req.headers.host}`;
        done(null, req.headers.origin === expected && !!auth.user(req));
      },
    });
    for (const call of interrupted) {
      const a: Active = {
        call,
        callerSocket: "",
        connected: new Set(),
        timer: setTimeout(() => {}, 1000),
      };
      this.active.set(call.id, a);
      this.finish(a, "failed");
    }
    this.io.use((socket, next) => {
      const user = auth.user(socket.request);
      if (!user) return next(Error("UNAUTHORIZED"));
      socket.data.user = user;
      socket.data.key = auth.key(socket.request.headers.cookie);
      next();
    });
    this.io.on("connection", (socket) => {
      const unwatch = auth.watch(socket.data.key, () =>
        socket.disconnect(true),
      );
      socket.join("user:" + socket.data.user.id);
      socket.use((_, next) => {
        if (!auth.byKey(socket.data.key)) {
          socket.disconnect(true);
          return next(Error("UNAUTHORIZED"));
        }
        next();
      });
      socket.on("room", (roomId, ack = () => {}) => {
        if (typeof roomId !== "string" || !store.room(roomId))
          return ack({ error: "NOT_FOUND" });
        socket.data.roomId = roomId;
        this.presence();
        ack({ ok: true });
      });
      for (const name of [
        "start",
        "accept",
        "decline",
        "end",
        "signal",
        "connected",
      ] as const)
        socket.on("call:" + name, async (body, ack = () => {}) => {
          try {
            const result = this.handle(socket, name, body);
            ack({ ok: true, value: result });
          } catch (e) {
            ack({ error: e instanceof ApiError ? e.code : "INVALID_INPUT" });
          }
        });
      socket.on("disconnect", () => {
        unwatch();
        for (const a of [...this.active.values()]) {
          if (
            a.callerSocket === socket.id ||
            a.calleeSocket === socket.id ||
            (a.call.callee === socket.data.user.id &&
              ![...this.io.sockets.sockets.values()].some(
                (s) => s.data.user.id === a.call.callee,
              ))
          )
            this.finish(a, "failed");
        }
        this.presence();
      });
      this.presence();
    });
  }
  emitSocket(id: string, event: string, payload: unknown) {
    const s = this.io.sockets.sockets.get(id);
    if (!s) return;
    if (!this.auth.byKey(s.data.key)) {
      s.disconnect(true);
      return;
    }
    s.emit(event, payload);
  }
  busy(id: string) {
    return [...this.active.values()].some(
      (a) => a.call.caller === id || a.call.callee === id,
    );
  }
  presence() {
    const rows = new Map<string, User & { roomId: string; busy: boolean }>();
    for (const s of this.io.sockets.sockets.values()) {
      const u = s.data.user as User;
      if (!this.auth.byKey(s.data.key)) continue;
      rows.set(u.id + ":" + (s.data.roomId || ""), {
        ...u,
        roomId: s.data.roomId || "",
        busy: this.busy(u.id),
      });
    }
    for (const s of this.io.sockets.sockets.values())
      this.emitSocket(s.id, "presence", [...rows.values()]);
  }
  send(a: Active) {
    for (const id of [a.call.caller, a.call.callee])
      for (const s of this.io.sockets.sockets.values())
        if (s.data.user.id === id) this.emitSocket(s.id, "call:state", a.call);
    this.presence();
  }
  finish(a: Active, outcome: string) {
    if (!this.active.has(a.call.id)) return;
    clearTimeout(a.timer);
    a.call = { ...a.call, state: "ended", ended: Date.now(), outcome };
    this.persist(a.call);
    this.active.delete(a.call.id);
    this.send(a);
    const user = this.store.db
      .prepare("SELECT name FROM users WHERE id=?")
      .get(a.call.caller)!;
    const message = this.store.insert(
      {
        id: randomUUID(),
        roomId: a.call.roomId,
        participantId: "system-calls",
        author: "Relay Connect",
        text: `${(user as { name: string }).name} → ${(this.store.db.prepare("SELECT name FROM users WHERE id=?").get(a.call.callee) as { name: string }).name}: ${a.call.mode} · ${outcome}`,
        date: new Date(a.call.ended!).toISOString(),
        attachment: null,
        replyId: null,
      },
      "call-" + a.call.id,
    );
    this.store.db
      .prepare("UPDATE messages SET kind='call',callId=? WHERE id=?")
      .run(a.call.id, message.id);
    void user;
    this.events.emit(
      this.store.event({
        kind: "message",
        roomId: a.call.roomId,
        seq: message.seq,
      }),
    );
  }
  persist(c: Call) {
    this.store.db
      .prepare(
        "UPDATE calls SET state=?,accepted=?,connected=?,ended=?,outcome=? WHERE id=?",
      )
      .run(c.state, c.accepted, c.connected, c.ended, c.outcome, c.id);
  }
  handle(socket: Socket, action: string, body: Record<string, unknown>) {
    if (!body || typeof body !== "object") throw new ApiError("INVALID_INPUT");
    const user = socket.data.user as User;
    if (action === "start") {
      const target = identifier(body.target),
        roomId = identifier(body.roomId);
      if (
        !["audio", "video"].includes(String(body.mode)) ||
        target === user.id ||
        socket.data.roomId !== roomId ||
        !this.store.room(roomId)
      )
        throw new ApiError("INVALID_INPUT");
      if (this.busy(user.id) || this.busy(target))
        throw new ApiError("BUSY", 409);
      if (
        ![...this.io.sockets.sockets.values()].some(
          (s) =>
            s.data.user.id === target &&
            s.data.roomId === roomId &&
            this.auth.byKey(s.data.key),
        )
      )
        throw new ApiError("UNAVAILABLE", 409);
      const call: Call = {
        id: randomUUID(),
        roomId,
        caller: user.id,
        callee: target,
        mode: body.mode as Call["mode"],
        state: "ringing",
        requested: Date.now(),
        accepted: null,
        connected: null,
        ended: null,
        outcome: null,
      };
      this.store.db
        .prepare("INSERT INTO calls VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run(
          call.id,
          roomId,
          user.id,
          target,
          call.mode,
          call.state,
          call.requested,
          null,
          null,
          null,
          null,
        );
      const a: Active = {
        call,
        callerSocket: socket.id,
        connected: new Set(),
        timer: setTimeout(() => this.finish(a, "unanswered"), this.ringMs),
      };
      this.active.set(call.id, a);
      this.send(a);
      return call;
    }
    const id = identifier(body.id),
      a = this.active.get(id);
    if (!a) {
      const c = this.store.db
        .prepare("SELECT * FROM calls WHERE id=?")
        .get(id) as unknown as Call | undefined;
      if (
        c &&
        (c.caller === user.id || c.callee === user.id) &&
        action === "end"
      )
        return c;
      throw new ApiError("STALE_CALL", 409);
    }
    if (a.call.caller !== user.id && a.call.callee !== user.id)
      throw new ApiError("FORBIDDEN", 403);
    if (action === "accept") {
      if (user.id !== a.call.callee || a.call.state !== "ringing")
        throw new ApiError("STALE_CALL", 409);
      a.calleeSocket = socket.id;
      clearTimeout(a.timer);
      a.call = { ...a.call, state: "connecting", accepted: Date.now() };
      a.timer = setTimeout(() => this.finish(a, "failed"), this.connectMs);
      this.persist(a.call);
      this.send(a);
      this.emitSocket(a.callerSocket, "call:ready", { id, initiator: true });
      this.emitSocket(socket.id, "call:ready", { id, initiator: false });
      return a.call;
    }
    if (action === "decline") {
      if (user.id !== a.call.callee || a.call.state !== "ringing")
        throw new ApiError("STALE_CALL", 409);
      this.finish(a, "declined");
      return a.call;
    }
    const owner = user.id === a.call.caller ? a.callerSocket : a.calleeSocket;
    if (socket.id !== owner) throw new ApiError("FORBIDDEN", 403);
    if (action === "end") {
      this.finish(
        a,
        a.call.state === "ringing"
          ? "cancelled"
          : body.failed
            ? "failed"
            : "ended",
      );
      return a.call;
    }
    if (!["connecting", "connected"].includes(a.call.state))
      throw new ApiError("STALE_CALL", 409);
    if (action === "signal") {
      const data = body.data as {
        description?: { type?: string; sdp?: string };
        candidate?: unknown;
      };
      if (
        !data ||
        typeof data !== "object" ||
        JSON.stringify(data).length > 85000 ||
        (!data.description && !("candidate" in data))
      )
        throw new ApiError("INVALID_INPUT");
      if (
        data.description &&
        (!["offer", "answer"].includes(data.description.type || "") ||
          typeof data.description.sdp !== "string")
      )
        throw new ApiError("INVALID_INPUT");
      const other =
        socket.id === a.callerSocket ? a.calleeSocket : a.callerSocket;
      if (other) this.emitSocket(other, "call:signal", { id, data });
      return;
    }
    if (action === "connected") {
      a.connected.add(socket.id);
      if (a.connected.size === 2 && a.call.state === "connecting") {
        clearTimeout(a.timer);
        a.call = { ...a.call, state: "connected", connected: Date.now() };
        this.persist(a.call);
        this.send(a);
      }
      return a.call;
    }
    throw new ApiError("INVALID_INPUT");
  }
  close() {
    for (const a of [...this.active.values()]) this.finish(a, "failed");
    this.io.disconnectSockets(true);
    return new Promise<void>((resolve) => this.io.close(() => resolve()));
  }
}
