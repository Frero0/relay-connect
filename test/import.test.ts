import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/db.js";
import { Auth } from "../server/auth.js";
import { importRelay } from "../server/import-relay.js";
import { read, write, drafts, seenRooms } from "../src/local.js";
import { stopStream } from "../src/MediaPeer.js";
test("explicit snapshot import preserves legacy authors and never assigns their ownership by label", async () => {
  const dir = await mkdtemp(join(tmpdir(), "connect-import-"));
  try {
    const source = join(dir, "snapshot"),
      target = join(dir, "imported");
    const legacy = new Store(source);
    legacy.addRoom("studio", "Studio", "A fictional snapshot");
    legacy.insert(
      {
        id: "old",
        participantId: "untrusted-id",
        author: "Same Name",
        roomId: "studio",
        text: "Legacy fixture",
        date: "2026-01-01T12:00:00Z",
        attachment: null,
        replyId: null,
      },
      "original",
    );
    legacy.close();
    const original = await readFile(join(source, "relay.sqlite"));
    const result = await importRelay(source, target);
    assert.equal(result.messages, 1);
    assert.deepEqual(await readFile(join(source, "relay.sqlite")), original);
    assert.deepEqual(
      await readFile(join(target, "source-backup", "relay.sqlite")),
      original,
    );
    const next = new Store(target);
    const auth = new Auth(next);
    try {
      const user = await auth.register({
        username: "same_name",
        name: "Same Name",
        password: "Fixture-password-2026",
      });
      const old = next.message("old")!;
      assert.equal(old.author, "Same Name");
      assert.ok(old.participantId.startsWith("legacy-"));
      assert.notEqual(old.participantId, "account-" + user.id);
      assert.equal(
        next.db.prepare("SELECT count(*) n FROM sessions").get()!.n,
        0,
      );
    } finally {
      auth.close();
      next.close();
    }
    await assert.rejects(() => importRelay(source, target), /new target/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("draft/read data are namespaced by account; storage errors do not invent saved state", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) || null,
    setItem: (k: string, v: string) => {
      values.set(k, v);
    },
  };
  Object.defineProperty(globalThis, "sessionStorage", {
    value: storage,
    configurable: true,
  });
  try {
    assert.equal(
      write("drafts", { studio: "Alice draft" }, true, "alice"),
      true,
    );
    assert.deepEqual(drafts("alice"), { studio: "Alice draft" });
    assert.deepEqual(drafts("bob"), {});
    write("seen", { studio: 42 }, true, "alice");
    assert.deepEqual(seenRooms("bob"), {});
    assert.deepEqual(seenRooms("alice"), { studio: 42 });
    assert.equal(read("absent", "fallback", true, "bob"), "fallback");
  } finally {
    Reflect.deleteProperty(globalThis, "sessionStorage");
  }
  assert.equal(write("drafts", {}, true, "alice"), false);
  let stopped = 0;
  stopStream({
    getTracks: () => [
      {
        stop() {
          stopped++;
        },
      },
      {
        stop() {
          stopped++;
        },
      },
    ],
  } as unknown as MediaStream);
  assert.equal(stopped, 2);
});
test("startup finalizes interrupted calls as failed and produces a typed conversation event", async () => {
  const dir = await mkdtemp(join(tmpdir(), "connect-recovery-"));
  try {
    const store = new Store(dir);
    store.addRoom("room", "Room", "Fixture");
    const auth = new Auth(store);
    const a = await auth.register({
        username: "recovery_a",
        name: "A",
        password: "Fixture-password-2026",
      }),
      b = await auth.register({
        username: "recovery_b",
        name: "B",
        password: "Fixture-password-2026",
      });
    store.db
      .prepare("INSERT INTO calls VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(
        "interrupted",
        "room",
        a.id,
        b.id,
        "audio",
        "connecting",
        Date.now(),
        Date.now(),
        null,
        null,
        null,
      );
    auth.close();
    store.close();
    const { createServer } = await import("../server/server.js");
    const app = createServer(dir);
    try {
      const row = app.store.db
        .prepare("SELECT * FROM calls WHERE id=?")
        .get("interrupted")!;
      assert.equal(row.outcome, "failed");
      assert.equal(row.state, "ended");
      const page = app.store.page("room", Number.MAX_SAFE_INTEGER, 40);
      assert.equal(page.items[0].kind, "call");
      assert.equal(page.items[0].callId, "interrupted");
    } finally {
      await app.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
