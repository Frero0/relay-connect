import { Auth } from "./auth.js";
import { Calls } from "./calls.js";
import { createHmac } from "node:crypto";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, join, extname } from "node:path";
import { randomUUID } from "node:crypto";
import { Store } from "./db.js";
import { Events } from "./events.js";
import { ApiError, string, identifier, integer } from "./validation.js";
import { attachment, removeAttachment } from "./attachments.js";
import { limits } from "./config.js";
const locks = new Map<string, Promise<unknown>>();
export function createServer(dir: string, allowedOrigin?: string) {
  const store = new Store(dir),
    events = new Events(store);
  const auth = new Auth(store);
  const server = http.createServer(async (req, res) => {
    const json = (status: number, value: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
    };
    try {
      const origin = allowedOrigin || `http://${req.headers.host}`;
      const url = new URL(req.url || "/", origin);
      const path = url.pathname;
      if (
        !allowedOrigin &&
        (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
          Number(url.port) !== (server.address() as { port: number })?.port)
      )
        throw new ApiError("INVALID_ORIGIN", 403);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "same-origin");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; script-src 'self'; frame-ancestors 'none'",
      );
      if (!["GET", "HEAD"].includes(req.method || "")) {
        if (req.headers.origin !== origin)
          return json(403, { error: { code: "INVALID_ORIGIN" } });
        if (!req.headers["content-type"]?.startsWith("application/json"))
          throw new ApiError("INVALID_INPUT", 415);
      }
      const body = async () => {
        if (Number(req.headers["content-length"] || 0) > limits.body) {
          req.resume();
          throw new ApiError("TOO_LARGE", 413);
        }
        let size = 0;
        const chunks: Buffer[] = [];
        for await (const c of req) {
          size += c.length;
          if (size > limits.body) throw new ApiError("TOO_LARGE", 413);
          chunks.push(c);
        }
        try {
          const value = JSON.parse(Buffer.concat(chunks).toString());
          if (!value || typeof value !== "object" || Array.isArray(value))
            throw new ApiError("INVALID_INPUT");
          return value;
        } catch {
          throw new ApiError("INVALID_INPUT");
        }
      };
      const paging = () => ({
        before: integer(
          url.searchParams.get("before"),
          Number.MAX_SAFE_INTEGER,
        ),
        limit: integer(
          url.searchParams.get("limit"),
          limits.page,
          1,
          limits.page,
        ),
      });
      if (path === "/api/auth/me" && req.method === "GET")
        return json(200, auth.user(req) || null);
      if (
        ["/api/auth/register", "/api/auth/login"].includes(path) &&
        req.method === "POST"
      ) {
        auth.limit(req.socket.remoteAddress || "local");
        const data = await body();
        const user = path.endsWith("register")
          ? await auth.register(data)
          : await auth.login(data);
        const old = auth.key(req.headers.cookie);
        if (old) auth.invalidate(old);
        auth.session(user, res, origin.startsWith("https:"));
        return json(200, user);
      }
      if (path === "/api/auth/logout" && req.method === "POST") {
        auth.require(req);
        auth.invalidate(auth.key(req.headers.cookie));
        res.setHeader(
          "Set-Cookie",
          "connect_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
        );
        return json(200, { ok: true });
      }
      const user =
        path.startsWith("/api/") || path.startsWith("/uploads/")
          ? auth.require(req)
          : null;
      if (path === "/api/ice" && req.method === "GET") {
        const urls = JSON.parse(
          process.env.CONNECT_ICE_URLS || "[]",
        ) as string[];
        if (
          !Array.isArray(urls) ||
          urls.some(
            (u) => typeof u !== "string" || !/^stuns?:|^turns?:/.test(u),
          )
        )
          throw new ApiError("SERVER_ERROR", 500);
        const servers: RTCIceServer[] = [];
        const stun = urls.filter((u) => u.startsWith("stun")),
          turn = urls.filter((u) => u.startsWith("turn"));
        if (stun.length) servers.push({ urls: stun });
        if (turn.length) {
          if (!process.env.CONNECT_TURN_SECRET)
            throw new ApiError("SERVER_ERROR", 500);
          const username = Math.floor(Date.now() / 1000 + 600) + ":" + user!.id;
          servers.push({
            urls: turn,
            username,
            credential: createHmac("sha1", process.env.CONNECT_TURN_SECRET)
              .update(username)
              .digest("base64"),
          });
        }
        return json(200, {
          iceServers: servers,
          iceTransportPolicy:
            process.env.CONNECT_ICE_RELAY === "1" ? "relay" : "all",
        });
      }
      if (path === "/api/calls" && req.method === "GET")
        return json(200, {
          items: store.db
            .prepare(
              "SELECT c.*,a.name callerName,b.name calleeName FROM calls c JOIN users a ON a.id=c.caller JOIN users b ON b.id=c.callee WHERE c.caller=? OR c.callee=? ORDER BY requested DESC LIMIT 50",
            )
            .all(user!.id, user!.id),
        });
      if (path === "/api/events" && req.method === "GET") {
        const key = auth.key(req.headers.cookie);
        const unwatch = auth.watch(key, () => res.end());
        res.on("close", unwatch);
        events.connect(
          res,
          integer(
            String(
              req.headers["last-event-id"] ||
                url.searchParams.get("after") ||
                "0",
            ),
            0,
            0,
          ),
          () => !!auth.byKey(key),
        );
        return;
      }
      if (path === "/api/rooms" && req.method === "GET")
        return json(200, { items: store.rooms() });
      if (path === "/api/rooms" && req.method === "POST") {
        const b = await body(),
          name = string(b.name, 1, 50),
          description = string(b.description || "", 0, 240);
        if (store.rooms().length >= limits.rooms)
          throw new ApiError("LIMIT_REACHED", 409);
        if (
          store.rooms().some((r) => r.name.toLowerCase() === name.toLowerCase())
        )
          throw new ApiError("ROOM_EXISTS", 409);
        const r = store.addRoom(randomUUID(), name, description);
        events.emit(store.event({ kind: "room", roomId: r.id }));
        return json(201, r);
      }
      const roomMatch = path.match(/^\/api\/rooms\/([^/]+)\/messages$/);
      if (roomMatch && req.method === "GET") {
        const id = identifier(roomMatch[1]);
        if (!store.room(id)) throw new ApiError("NOT_FOUND", 404);
        const p = paging();
        return json(200, store.page(id, p.before, p.limit));
      }
      if (path === "/api/search" && req.method === "GET") {
        const q = string(url.searchParams.get("q"), 2, 100),
          room = url.searchParams.get("room");
        if (room && !store.room(room)) throw new ApiError("NOT_FOUND", 404);
        const p = paging();
        return json(200, store.search(q, room, p.before, p.limit));
      }
      const context = path.match(/^\/api\/messages\/([^/]+)(\/context)?$/);
      if (context && req.method === "GET") {
        const m = context[2]
          ? store.context(identifier(context[1]))
          : store.message(identifier(context[1]));
        if (!m) throw new ApiError("NOT_FOUND", 404);
        return json(200, m);
      }
      if (path === "/api/messages" && req.method === "POST") {
        const b = await body(),
          participantId = "account-" + user!.id,
          requestId = identifier(b.requestId),
          roomId = identifier(b.roomId),
          author = user!.name,
          text = string(b.text || "", 0, limits.text);
        if (!store.room(roomId)) throw new ApiError("NOT_FOUND", 404);
        if (!text && !b.image) throw new ApiError("EMPTY_MESSAGE");
        const replyId = b.replyId ? identifier(b.replyId) : null;
        if (replyId && store.message(replyId)?.roomId !== roomId)
          throw new ApiError("NOT_FOUND", 404);
        const key = dir + participantId + ":" + requestId;
        const work = async () => {
          const duplicate = store.duplicate(participantId, requestId);
          if (duplicate) return duplicate;
          const file = await attachment(b.image, dir);
          try {
            const m = store.insert(
              {
                id: randomUUID(),
                roomId,
                participantId,
                author,
                text,
                date: new Date().toISOString(),
                attachment: file,
                replyId,
              },
              requestId,
            );
            events.emit(store.event({ kind: "message", roomId, seq: m.seq }));
            return m;
          } catch (e) {
            await removeAttachment(dir, file);
            throw e;
          }
        };
        const pending = locks.get(key) || work();
        locks.set(key, pending);
        try {
          return json(201, await pending);
        } finally {
          if (locks.get(key) === pending) locks.delete(key);
        }
      }
      if (path.startsWith("/api/")) throw new ApiError("NOT_FOUND", 404);
      if (!["GET", "HEAD"].includes(req.method || ""))
        throw new ApiError("NOT_FOUND", 404);
      let file: string;
      if (path.startsWith("/uploads/")) {
        const name = path.slice(9);
        if (!store.attachment(name)) throw new ApiError("NOT_FOUND", 404);
        file = join(dir, "uploads", name);
      } else {
        const base = resolve("dist/client");
        file = resolve(base, "." + decodeURIComponent(path));
        if (!file.startsWith(base + "/") && file !== base)
          throw new ApiError("NOT_FOUND", 404);
        if (path === "/" || !extname(path)) file = join(base, "index.html");
      }
      const buffer = await readFile(file).catch(() => {
        throw new ApiError("NOT_FOUND", 404);
      });
      res.writeHead(200, {
        "Content-Type":
          (
            {
              ".html": "text/html",
              ".js": "text/javascript",
              ".css": "text/css",
              ".webp": "image/webp",
              ".svg": "image/svg+xml",
              ".txt": "text/plain",
            } as Record<string, string>
          )[extname(file)] || "application/octet-stream",
        "Cache-Control": path.startsWith("/assets/")
          ? "public,max-age=31536000,immutable"
          : "no-cache",
      });
      res.end(req.method === "HEAD" ? undefined : buffer);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError("SERVER_ERROR", 500);
      if (!res.headersSent) json(err.status, { error: { code: err.code } });
      else res.end();
    }
  });
  const calls = new Calls(server, store, auth, events, allowedOrigin);
  server.requestTimeout = 20000;
  server.headersTimeout = 15000;
  server.on("close", () => {
    auth.close();
    events.close();
    store.close();
  });
  return {
    server,
    store,
    auth,
    calls,
    events,
    close: async () => {
      const completion = calls.close();
      auth.close();
      events.close();
      server.closeAllConnections();
      await completion;
    },
  };
}
