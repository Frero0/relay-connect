import {
  randomBytes,
  randomUUID,
  createHash,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Store } from "./db.js";
import { ApiError, string } from "./validation.js";
export interface User {
  id: string;
  username: string;
  name: string;
}
export class Auth {
  channels = new Map<string, Set<() => void>>();
  attempts = new Map<string, { count: number; until: number }>();
  timer: ReturnType<typeof setInterval>;
  constructor(public store: Store) {
    store.db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
    this.timer = setInterval(() => {
      for (const key of this.channels.keys())
        if (!this.byKey(key)) this.invalidate(key);
    }, 1000);
    this.timer.unref();
  }
  key(cookie = "") {
    const token = cookie
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("connect_session="))
      ?.slice(16);
    return token && /^[a-f0-9]{64}$/.test(token)
      ? createHash("sha256").update(token).digest("hex")
      : "";
  }
  byKey(key: string): User | undefined {
    return this.store.db
      .prepare(
        "SELECT u.id,u.username,u.name FROM sessions s JOIN users u ON u.id=s.userId WHERE s.hash=? AND s.expires>?",
      )
      .get(key, Date.now()) as unknown as User | undefined;
  }
  user(req: IncomingMessage) {
    return this.byKey(this.key(req.headers.cookie));
  }
  require(req: IncomingMessage) {
    const user = this.user(req);
    if (!user) throw new ApiError("UNAUTHORIZED", 401);
    return user;
  }
  watch(key: string, close: () => void) {
    const set = this.channels.get(key) || new Set();
    set.add(close);
    this.channels.set(key, set);
    return () => {
      set.delete(close);
      if (!set.size) this.channels.delete(key);
    };
  }
  invalidate(key: string) {
    this.store.db.prepare("DELETE FROM sessions WHERE hash=?").run(key);
    const handlers = this.channels.get(key);
    this.channels.delete(key);
    for (const close of handlers || []) close();
  }
  limit(ip: string) {
    if (this.attempts.size > 10000)
      for (const [k, v] of this.attempts)
        if (v.until < Date.now()) this.attempts.delete(k);
    let row = this.attempts.get(ip);
    if (!row || row.until < Date.now()) {
      row = { count: 0, until: Date.now() + 600000 };
      this.attempts.set(ip, row);
    }
    if (++row.count > 12) throw new ApiError("RATE_LIMITED", 429);
  }
  pending = 0;
  hash(password: string, salt: string) {
    if (this.pending >= 2) throw new ApiError("RATE_LIMITED", 429);
    this.pending++;
    return new Promise<Buffer>((resolve, reject) =>
      scrypt(
        password,
        salt,
        64,
        { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
        (err, key) => {
          this.pending--;
          if (err) reject(err);
          else resolve(key);
        },
      ),
    );
  }
  async register(body: Record<string, unknown>) {
    const username = string(body.username, 3, 30).toLowerCase(),
      name = string(body.name, 1, 60);
    if (!/^[a-z0-9_]+$/.test(username)) throw new ApiError("INVALID_INPUT");
    const password = this.password(body.password);
    if (
      this.store.db
        .prepare("SELECT id FROM users WHERE username=?")
        .get(username)
    )
      throw new ApiError("USERNAME_EXISTS", 409);
    const salt = randomBytes(16).toString("hex"),
      hash = (await this.hash(password, salt)).toString("hex");
    const user = { id: randomUUID(), username, name };
    try {
      this.store.db
        .prepare("INSERT INTO users VALUES(?,?,?,?,?)")
        .run(user.id, username, name, salt, hash);
    } catch {
      throw new ApiError("USERNAME_EXISTS", 409);
    }
    return user;
  }
  password(value: unknown) {
    if (typeof value !== "string" || value.length < 12 || value.length > 128)
      throw new ApiError("INVALID_INPUT");
    return value;
  }
  async login(body: Record<string, unknown>) {
    const username = string(body.username, 3, 30).toLowerCase(),
      password = this.password(body.password);
    const row = this.store.db
      .prepare("SELECT * FROM users WHERE username=?")
      .get(username) as
      | {
          id: string;
          username: string;
          name: string;
          salt: string;
          hash: string;
        }
      | undefined;
    const derived = await this.hash(
      password,
      row?.salt || "00000000000000000000000000000000",
    );
    if (!row || !timingSafeEqual(derived, Buffer.from(row.hash, "hex")))
      throw new ApiError("BAD_CREDENTIALS", 401);
    return { id: row.id, username: row.username, name: row.name };
  }
  session(user: User, res: ServerResponse, secure: boolean) {
    const token = randomBytes(32).toString("hex"),
      key = createHash("sha256").update(token).digest("hex");
    const expires = Date.now() + 12 * 3600000;
    this.store.db
      .prepare("INSERT INTO sessions VALUES(?,?,?)")
      .run(key, user.id, expires);
    res.setHeader(
      "Set-Cookie",
      `connect_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure ? "; Secure" : ""}`,
    );
    return user;
  }
  close() {
    clearInterval(this.timer);
    for (const handlers of this.channels.values())
      for (const close of handlers) close();
    this.channels.clear();
  }
}
