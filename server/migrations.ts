import type { DatabaseSync } from "node:sqlite";
const migrations = [
  {
    version: 1,
    sql: `

 CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE,description TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS participants(id TEXT PRIMARY KEY,name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,roomId TEXT NOT NULL REFERENCES rooms(id),participantId TEXT NOT NULL REFERENCES participants(id),author TEXT NOT NULL,text TEXT NOT NULL,date TEXT NOT NULL,attachment TEXT,replyId TEXT REFERENCES messages(id),requestId TEXT NOT NULL,UNIQUE(participantId,requestId));
 CREATE INDEX IF NOT EXISTS room_seq ON messages(roomId,seq); CREATE INDEX IF NOT EXISTS reply_id ON messages(replyId);
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS imports(hash TEXT PRIMARY KEY);
 `,
  },
  {
    version: 2,
    sql: `CREATE VIRTUAL TABLE IF NOT EXISTS messages_search USING fts5(text,content=messages,content_rowid=seq,tokenize=unicode61); INSERT INTO messages_search(messages_search) VALUES('rebuild'); CREATE TRIGGER IF NOT EXISTS message_search_insert AFTER INSERT ON messages BEGIN INSERT INTO messages_search(rowid,text) VALUES(new.seq,new.text); END;`,
  },
  {
    version: 3,
    sql: `
 CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,name TEXT NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL);
 CREATE TABLE sessions(hash TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
 CREATE INDEX session_expiry ON sessions(expires);
 CREATE TABLE calls(id TEXT PRIMARY KEY,roomId TEXT NOT NULL REFERENCES rooms(id),caller TEXT NOT NULL REFERENCES users(id),callee TEXT NOT NULL REFERENCES users(id),mode TEXT NOT NULL,state TEXT NOT NULL,requested INTEGER NOT NULL,accepted INTEGER,connected INTEGER,ended INTEGER,outcome TEXT);
 ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';
 ALTER TABLE messages ADD COLUMN callId TEXT;
 `,
  },
];
export function migrateSchema(db: DatabaseSync) {
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY)",
  );
  for (const migration of migrations) {
    if (
      db
        .prepare("SELECT version FROM migrations WHERE version=?")
        .get(migration.version)
    )
      continue;
    db.exec("BEGIN");
    try {
      db.exec(migration.sql);
      db.prepare("INSERT INTO migrations VALUES(?)").run(migration.version);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}
