import { migrateSchema } from "./migrations.js";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, existsSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Message, Room, Page, RelayEvent } from "../src/types.js";
export class Store {
  db: DatabaseSync;
  epoch: string;
  constructor(
    public dir: string,
    cleanup = true,
  ) {
    mkdirSync(join(dir, "uploads"), { recursive: true });
    this.db = new DatabaseSync(join(dir, "relay.sqlite"));
    migrateSchema(this.db);
    this.epoch = randomUUID();
    if (cleanup) this.cleanOrphans();
  }
  cleanOrphans() {
    const refs = new Set(
      (
        this.db
          .prepare(
            "SELECT attachment FROM messages WHERE attachment IS NOT NULL",
          )
          .all() as { attachment: string }[]
      ).map((x) => x.attachment),
    );
    for (const f of readdirSync(join(this.dir, "uploads"), {
      withFileTypes: true,
    }))
      if (f.isFile() && /^[a-f0-9-]+\.webp$/.test(f.name) && !refs.has(f.name))
        unlinkSync(join(this.dir, "uploads", f.name));
  }
  rooms() {
    return this.db
      .prepare(
        `SELECT r.*,COALESCE((SELECT max(seq) FROM messages m WHERE m.roomId=r.id),0) lastSeq,(SELECT count(*) FROM messages m WHERE m.roomId=r.id) count,(SELECT substr(text,1,120) FROM messages m WHERE m.roomId=r.id ORDER BY seq DESC LIMIT 1) lastText,(SELECT author FROM messages m WHERE m.roomId=r.id ORDER BY seq DESC LIMIT 1) lastAuthor,(SELECT kind FROM messages m WHERE m.roomId=r.id ORDER BY seq DESC LIMIT 1) lastKind FROM rooms r ORDER BY lastSeq DESC,r.name`,
      )
      .all() as unknown as Room[];
  }
  room(id: string) {
    return this.rooms().find((r) => r.id === id);
  }
  addRoom(id: string, name: string, description: string) {
    this.db
      .prepare("INSERT INTO rooms VALUES(?,?,?)")
      .run(id, name, description);
    return this.room(id)!;
  }
  message(id: string) {
    return this.db
      .prepare(
        `SELECT m.*,(SELECT mode FROM calls WHERE id=m.callId) callMode,(SELECT outcome FROM calls WHERE id=m.callId) callOutcome,(SELECT name FROM users u JOIN calls c ON c.caller=u.id WHERE c.id=m.callId) callCallerName,(SELECT name FROM users u JOIN calls c ON c.callee=u.id WHERE c.id=m.callId) callCalleeName,q.text replyText,q.author replyAuthor FROM messages m LEFT JOIN messages q ON q.id=m.replyId WHERE m.id=?`,
      )
      .get(id) as unknown as Message | undefined;
  }
  page(room: string, before: number, limit: number): Page {
    const rows = this.db
      .prepare(
        `SELECT m.*,(SELECT mode FROM calls WHERE id=m.callId) callMode,(SELECT outcome FROM calls WHERE id=m.callId) callOutcome,(SELECT name FROM users u JOIN calls c ON c.caller=u.id WHERE c.id=m.callId) callCallerName,(SELECT name FROM users u JOIN calls c ON c.callee=u.id WHERE c.id=m.callId) callCalleeName,q.text replyText,q.author replyAuthor FROM messages m LEFT JOIN messages q ON q.id=m.replyId WHERE m.roomId=? AND m.seq<? ORDER BY m.seq DESC LIMIT ?`,
      )
      .all(room, before, limit + 1) as unknown as Message[];
    const more = rows.length > limit;
    rows.splice(limit);
    return { items: rows.reverse(), cursor: more ? rows[0].seq : null };
  }
  context(id: string) {
    const m = this.message(id);
    if (!m) return null;
    const ids = this.db
      .prepare(
        "SELECT id FROM messages WHERE roomId=? AND seq BETWEEN ? AND ? ORDER BY seq",
      )
      .all(m.roomId, m.seq - 20, m.seq + 20) as { id: string }[];
    return {
      items: ids.map((x) => this.message(x.id)!),
      cursor: ids.length ? this.message(ids[0].id)!.seq : null,
    };
  }
  search(q: string, room: string | null, before: number, limit: number): Page {
    const rows = this.db
      .prepare(
        `SELECT m.*,(SELECT mode FROM calls WHERE id=m.callId) callMode,(SELECT outcome FROM calls WHERE id=m.callId) callOutcome,(SELECT name FROM users u JOIN calls c ON c.caller=u.id WHERE c.id=m.callId) callCallerName,(SELECT name FROM users u JOIN calls c ON c.callee=u.id WHERE c.id=m.callId) callCalleeName,q.text replyText,q.author replyAuthor FROM messages m JOIN messages_search ON messages_search.rowid=m.seq LEFT JOIN messages q ON q.id=m.replyId WHERE (? IS NULL OR m.roomId=?) AND m.seq<? AND messages_search MATCH ? ORDER BY m.seq DESC LIMIT ?`,
      )
      .all(
        room,
        room,
        before,
        '"' + q.replaceAll('"', '""') + '"*',
        limit + 1,
      ) as unknown as Message[];
    const more = rows.length > limit;
    rows.splice(limit);
    return { items: rows, cursor: more ? rows.at(-1)!.seq : null };
  }
  duplicate(p: string, request: string) {
    const row = this.db
      .prepare("SELECT id FROM messages WHERE participantId=? AND requestId=?")
      .get(p, request) as { id: string } | undefined;
    return row ? this.message(row.id) : undefined;
  }
  insert(m: Omit<Message, "seq">, requestId: string) {
    this.db
      .prepare(
        "INSERT INTO participants VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name",
      )
      .run(m.participantId, m.author);
    this.db
      .prepare(
        "INSERT INTO messages(id,roomId,participantId,author,text,date,attachment,replyId,requestId) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        m.id,
        m.roomId,
        m.participantId,
        m.author,
        m.text,
        m.date,
        m.attachment,
        m.replyId,
        requestId,
      );
    return this.message(m.id)!;
  }
  event(payload: Omit<RelayEvent, "id" | "version">) {
    const n = this.db
      .prepare("INSERT INTO events(payload) VALUES(?)")
      .run(JSON.stringify(payload));
    const e = {
      ...payload,
      id: Number(n.lastInsertRowid),
      version: 1 as const,
    };
    this.db.prepare("DELETE FROM events WHERE id < ?").run(e.id - 1000);
    return e;
  }
  events(after: number) {
    return this.db
      .prepare("SELECT * FROM events WHERE id>? ORDER BY id")
      .all(after)
      .map((x) => ({
        ...JSON.parse(String(x.payload)),
        version: 1,
        id: Number(x.id),
      })) as RelayEvent[];
  }
  latest() {
    return Number(
      this.db.prepare("SELECT coalesce(max(id),0) n FROM events").get()!.n,
    );
  }
  closed = false;
  close() {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
  attachment(name: string) {
    return (
      /^[a-f0-9-]+\.webp$/.test(name) &&
      existsSync(join(this.dir, "uploads", name))
    );
  }
}
