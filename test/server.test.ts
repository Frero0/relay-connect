import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { io, Socket } from "socket.io-client";
import { createServer } from "../server/server.js";
import sharp from "sharp";
test("authenticated chat, presence, authorization and call lifecycle with synthetic signaling", async () => {
  const dir = await mkdtemp(join(tmpdir(), "connect-api-"));
  const app = createServer(dir);
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base =
    "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
  const sockets: Socket[] = [];
  const post = (path: string, body: unknown, cookie = "", origin = base) =>
    fetch(base + "/api" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        Cookie: cookie,
      },
      body: JSON.stringify(body),
    });
  const get = (path: string, cookie = "") =>
    fetch(base + "/api" + path, { headers: { Cookie: cookie } });
  const connect = async (cookie: string) => {
    const s = io(base, {
      transports: ["websocket"],
      extraHeaders: { Origin: base, Cookie: cookie },
      reconnection: false,
    });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.on("connect", resolve);
      s.on("connect_error", reject);
    });
    return s;
  };
  const request = async (s: Socket, action: string, body: unknown) =>
    s.timeout(3000).emitWithAck("call:" + action, body);
  try {
    for (const path of ["/rooms", "/events", "/calls", "/ice"])
      assert.equal((await get(path)).status, 401);
    assert.equal((await fetch(base + "/uploads/missing.webp")).status, 401);
    const users = [];
    for (const username of ["alice", "bob", "third"]) {
      const r = await post("/auth/register", {
        username,
        name: username === "third" ? "Third" : "Same display name",
        password: "Fixture-password-2026",
      });
      assert.equal(r.status, 200);
      assert.match(r.headers.get("set-cookie")!, /HttpOnly; SameSite=Strict/);
      users.push({
        user: await r.json(),
        cookie: r.headers.get("set-cookie")!.split(";")[0],
      });
    }
    const [a, b, c] = users;
    assert.equal(
      (
        await post(
          "/rooms",
          { name: "Shared", description: "Fixtures" },
          a.cookie,
          "https://evil.example",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await post("/auth/login", {
          username: "alice",
          password: "Incorrect-password-2026",
        })
      ).status,
      401,
    );
    const room = await (
      await post(
        "/rooms",
        { name: "Shared", description: "Fixtures" },
        a.cookie,
      )
    ).json();
    const m = {
      roomId: room.id,
      participantId: "forged-third",
      author: "Forged",
      text: "A real authenticated fixture",
      requestId: "request1",
    };
    const first = await (await post("/messages", m, a.cookie)).json();
    assert.equal(first.participantId, "account-" + a.user.id);
    assert.equal(first.author, a.user.name);
    assert.equal(
      (await (await post("/messages", m, a.cookie)).json()).id,
      first.id,
    );
    for (let i = 0; i < 43; i++)
      assert.equal(
        (
          await post(
            "/messages",
            { ...m, text: "History item " + i, requestId: "r" + i },
            a.cookie,
          )
        ).status,
        201,
      );
    const page = await (
      await get(`/rooms/${room.id}/messages?limit=10`, b.cookie)
    ).json();
    assert.equal(page.items.length, 10);
    const earlier = await (
      await get(
        `/rooms/${room.id}/messages?before=${page.cursor}&limit=10`,
        b.cookie,
      )
    ).json();
    assert.ok(earlier.items.at(-1).seq < page.items[0].seq);
    assert.equal(
      (await (await get("/search?q=authenticated", b.cookie)).json()).items[0]
        .id,
      first.id,
    );
    assert.equal(
      (await (await get(`/messages/${first.id}/context`, b.cookie)).json())
        .items[0].id,
      first.id,
    );
    const image = await sharp({
      create: { width: 5, height: 5, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();
    const pic = await (
      await post(
        "/messages",
        {
          ...m,
          requestId: "image",
          image: "data:image/png;base64," + image.toString("base64"),
        },
        b.cookie,
      )
    ).json();
    assert.equal(
      (
        await fetch(base + "/uploads/" + pic.attachment, {
          headers: { Cookie: b.cookie },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await post(
          "/messages",
          {
            ...m,
            requestId: "badimage",
            image: "data:image/png;base64,PHN2Zz4=",
          },
          a.cookie,
        )
      ).status,
      400,
    );
    const [sa, sb, sc, sb2] = await Promise.all([
      connect(a.cookie),
      connect(b.cookie),
      connect(c.cookie),
      connect(b.cookie),
    ]);
    for (const s of sockets) await s.timeout(3000).emitWithAck("room", room.id);
    const result = await request(sa, "start", {
      target: b.user.id,
      roomId: room.id,
      mode: "video",
    });
    assert.ok(result.value.id);
    const id = result.value.id;
    assert.equal((await request(sc, "accept", { id })).error, "FORBIDDEN");
    assert.equal(
      (
        await request(sc, "signal", {
          id,
          data: { description: { type: "offer", sdp: "synthetic" } },
        })
      ).error,
      "FORBIDDEN",
    );
    assert.equal(
      (
        await request(sb, "start", {
          target: a.user.id,
          roomId: room.id,
          mode: "audio",
        })
      ).error,
      "BUSY",
    );
    assert.equal((await request(sb, "accept", { id })).ok, true);
    assert.equal((await request(sb2, "accept", { id })).error, "STALE_CALL");
    assert.equal((await request(sb2, "end", { id })).error, "FORBIDDEN");
    assert.equal(
      (
        await request(sa, "signal", {
          id,
          data: {
            description: { type: "offer", sdp: "synthetic-not-real-WebRTC" },
          },
        })
      ).ok,
      true,
    );
    await request(sa, "connected", { id });
    assert.equal(app.calls.active.get(id)!.call.connected, null);
    await request(sb, "connected", { id });
    assert.ok(app.calls.active.get(id)!.call.connected);
    assert.equal((await request(sc, "end", { id })).error, "FORBIDDEN");
    await request(sa, "end", { id });
    assert.equal((await request(sa, "end", { id })).value.outcome, "ended");
    assert.equal((await request(sb, "accept", { id })).error, "STALE_CALL");
    const second = (
      await request(sa, "start", {
        target: b.user.id,
        roomId: room.id,
        mode: "audio",
      })
    ).value;
    await request(sb, "decline", { id: second.id });
    assert.equal(
      (await (await get("/calls", a.cookie)).json()).items[0].outcome,
      "declined",
    );
    const third = (
      await request(sa, "start", {
        target: b.user.id,
        roomId: room.id,
        mode: "audio",
      })
    ).value;
    await request(sa, "end", { id: third.id });
    assert.equal(
      (await (await get("/calls", a.cookie)).json()).items[0].outcome,
      "cancelled",
    );
    app.calls.ringMs = 80;
    const fourth = (
      await request(sa, "start", {
        target: b.user.id,
        roomId: room.id,
        mode: "audio",
      })
    ).value;
    const active = app.calls.active.get(fourth.id)!;
    assert.ok(active);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      (await (await get("/calls", a.cookie)).json()).items[0].outcome,
      "unanswered",
    );
    app.calls.ringMs = 45000;
    app.calls.connectMs = 80;
    const pending = (
      await request(sa, "start", {
        target: b.user.id,
        roomId: room.id,
        mode: "audio",
      })
    ).value;
    await request(sb, "accept", { id: pending.id });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      (await (await get("/calls", a.cookie)).json()).items[0].outcome,
      "failed",
    );
    const logoutPending = (
      await request(sa, "start", {
        target: b.user.id,
        roomId: room.id,
        mode: "audio",
      })
    ).value;
    assert.ok(logoutPending.id);
    await post("/auth/logout", {}, a.cookie);
    assert.equal((await get("/rooms", a.cookie)).status, 401);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(sa.connected, false);
    app.store.db
      .prepare("UPDATE sessions SET expires=0 WHERE userId=?")
      .run(b.user.id);
    assert.equal((await get("/rooms", b.cookie)).status, 401);
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal(sb.connected, false);
    assert.equal(sb2.connected, false);
    const bytes = await readFile(join(dir, "relay.sqlite"));
    assert.ok(bytes.length > 0);
  } finally {
    for (const s of sockets) s.disconnect();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
