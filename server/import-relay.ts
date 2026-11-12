import { DatabaseSync } from "node:sqlite";
import { resolve, join } from "node:path";
import {
  readFile,
  writeFile,
  mkdir,
  copyFile,
  stat,
  lstat,
  cp,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { Store } from "./db.js";
import { attachment } from "./attachments.js";
import { identifier, string } from "./validation.js";
export async function importRelay(source: string, target: string) {
  source = resolve(source);
  target = resolve(target);
  if (target === source || target.startsWith(source + "/"))
    throw Error("Choose a separate new target directory");
  if (existsSync(target)) throw Error("Import requires a new target directory");
  if (
    existsSync(join(source, "relay.sqlite-wal")) &&
    (await stat(join(source, "relay.sqlite-wal"))).size
  )
    throw Error("Source must be a cleanly stopped, checkpointed copy");
  if (!(await lstat(join(source, "relay.sqlite"))).isFile())
    throw Error("Snapshot database must be a regular file");
  if (
    existsSync(join(source, "uploads")) &&
    !(await lstat(join(source, "uploads"))).isDirectory()
  )
    throw Error("Snapshot uploads must be a regular directory");
  await mkdir(join(target, "source-backup"), { recursive: true });
  await copyFile(
    join(source, "relay.sqlite"),
    join(target, "source-backup", "relay.sqlite"),
  );
  if (existsSync(join(source, "uploads")))
    await cp(
      join(source, "uploads"),
      join(target, "source-backup", "uploads"),
      { recursive: true, dereference: false },
    );
  const src = new DatabaseSync(join(target, "source-backup", "relay.sqlite"), {
    readOnly: true,
  });
  const dest = new Store(target, false);
  try {
    if (
      Object.values(src.prepare("PRAGMA quick_check").get()!)[0] !== "ok" ||
      src.prepare("PRAGMA foreign_key_check").all().length
    )
      throw Error("Invalid source snapshot");
    dest.db.exec("BEGIN");
    const rooms = src.prepare("SELECT id,name,description FROM rooms").all();
    for (const r of rooms)
      dest.addRoom(
        identifier(r.id),
        string(r.name, 1, 50),
        string(r.description, 0, 240),
      );
    const messages = src.prepare("SELECT * FROM messages ORDER BY seq").all();
    for (const m of messages) {
      if (!Number.isFinite(Date.parse(String(m.date))))
        throw Error("Invalid legacy timestamp");
      let image: string | null = null;
      if (m.attachment) {
        const name = String(m.attachment);
        if (!/^[a-f0-9-]+\.webp$/.test(name))
          throw Error("Invalid attachment reference");
        if (
          !(
            await lstat(join(target, "source-backup", "uploads", name))
          ).isFile()
        )
          throw Error("Snapshot attachments must be regular files");
        const buffer = await readFile(
          join(target, "source-backup", "uploads", name),
        );
        image = await attachment(
          "data:image/webp;base64," + buffer.toString("base64"),
          target,
        );
      }
      dest.insert(
        {
          id: identifier(m.id),
          roomId: identifier(m.roomId),
          participantId:
            "legacy-" +
            createHash("sha256").update(String(m.participantId)).digest("hex"),
          author: string(m.author, 1, 60),
          text: string(m.text, 0, 4000),
          date: String(m.date),
          attachment: image,
          replyId: m.replyId ? identifier(m.replyId) : null,
        },
        "import-" + identifier(m.id),
      );
    }
    dest.db.exec("COMMIT");
    const report = {
      version: 1,
      rooms: rooms.length,
      messages: messages.length,
      legacyAuthors: true,
      backup: "source-backup",
      complete: true,
    };
    await writeFile(
      join(target, "import-report.json"),
      JSON.stringify(report, null, 2),
    );
    return report;
  } catch (e) {
    try {
      dest.db.exec("ROLLBACK");
    } catch {
      /* import did not begin */
    }
    throw e;
  } finally {
    src.close();
    dest.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [source, target] = process.argv.slice(2);
  if (!source || !target)
    throw Error(
      "Usage: npm run migrate -- /path/to/stopped-relay-copy /path/to/new-connect-storage",
    );
  console.log(await importRelay(source, target));
}
