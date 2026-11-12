import { resolve, join } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import sharp from "sharp";
import { Store } from "./db.js";
const dir = resolve(process.env.CONNECT_STORAGE || ".data/demo");
if (existsSync(join(dir, "relay.sqlite")))
  throw Error(
    "Seed requires a new storage directory. Existing data was not changed.",
  );
mkdirSync(dir, { recursive: true });
const store = new Store(dir);
for (const r of [
  ["studio", "Studio", "Ideas, decisions and work in progress."],
  ["design", "Design library", "A shared place for visual experiments."],
  ["weekend", "Off topic", "Everything beyond the project."],
])
  store.addRoom(...(r as [string, string, string]));
const svg =
  '<svg width="720" height="420" xmlns="http://www.w3.org/2000/svg"><rect width="720" height="420" fill="#e9e9f3"/><rect x="55" y="50" width="610" height="320" rx="20" fill="#fff"/><rect x="80" y="80" width="120" height="260" rx="10" fill="#5467d8"/><rect x="225" y="90" width="310" height="20" rx="8" fill="#d5d9f2"/><rect x="225" y="140" width="400" height="150" rx="14" fill="#eff0f8"/><circle cx="420" cy="215" r="52" fill="#a3b0ee"/></svg>';
await sharp(Buffer.from(svg))
  .webp()
  .toFile(join(dir, "uploads", "00000000-0000-4000-8000-000000000001.webp"));
const texts = [
  "Morning team! I’ve gathered the first ideas for the workspace.",
  "Love the quieter palette. Can we keep the navigation really simple?",
  "Absolutely. One clear place for every conversation.",
  "Here is the first layout exploration. What do you think?",
  "The spacing works well. Let’s test the narrow layout too.",
  "Agreed — I’ll bring an updated version to our next review.",
];
texts.forEach((text, i) =>
  store.insert(
    {
      id: "demo-" + i,
      roomId: "studio",
      participantId: i % 2 ? "demo-jamie" : "demo-alex",
      author: i % 2 ? "Jamie Chen" : "Alex Morgan",
      text,
      date: new Date(Date.UTC(2026, 10, 10, 9, i * 7)).toISOString(),
      attachment: i === 3 ? "00000000-0000-4000-8000-000000000001.webp" : null,
      replyId: i === 4 ? "demo-3" : null,
    },
    "seed-" + i,
  ),
);
const { Auth } = await import("./auth.js");
const auth = new Auth(store);
for (const [username, name, pid] of [
  ["alex_demo", "Alex Morgan", "demo-alex"],
  ["jamie_demo", "Jamie Chen", "demo-jamie"],
]) {
  const user = await auth.register({
    username,
    name,
    password: "Demo-only-pass-2026",
  });
  store.db
    .prepare("INSERT INTO participants VALUES(?,?)")
    .run("account-" + user.id, name);
  store.db
    .prepare("UPDATE messages SET participantId=? WHERE participantId=?")
    .run("account-" + user.id, pid);
}
auth.close();
store.close();
console.log("Fictional seed created in " + dir);
