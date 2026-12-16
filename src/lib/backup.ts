import type Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

// Lazy require: instrumentation builds for the edge runtime too, where the
// native better-sqlite3 binding cannot be resolved at bundle time.
// Returns the constructor itself so callers can `new` it.
function loadDatabase(): typeof Database {
  return require("better-sqlite3");
}

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "desa_masaran.db");
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const KEEP = 10;

function quote(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "bigint") return v.toString();
  return "'" + String(v).replace(/'/g, "''") + "'";
}

export function dumpSql(): string {
  const db = loadDatabase()(DB_PATH, { readonly: true });
  try {
    const lines: string[] = [];
    const tables = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
      .all() as { name: string; sql: string | null }[];
    for (const t of tables) {
      if (t.sql) lines.push(t.sql + ";");
      const rows = db.prepare(`SELECT * FROM "${t.name}"`).all() as Record<string, unknown>[];
      const cols = rows.length
        ? Object.keys(rows[0])
        : (db.prepare(`PRAGMA table_info("${t.name}")`).all() as { name: string }[]).map((c) => c.name);
      for (const row of rows) {
        const vals = cols.map((c) => quote(row[c])).join(", ");
        lines.push(`INSERT INTO "${t.name}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${vals});`);
      }
    }
    return lines.join("\n") + "\n";
  } finally {
    db.close();
  }
}

// Restore a dump produced by dumpSql(): recreate the schema from scratch,
// then replay every statement. Returns the number of rows restored per table.
export function restoreSql(sql: string): Record<string, number> {
  const db = loadDatabase()(DB_PATH);
  const counts: Record<string, number> = {};
  try {
    db.exec("BEGIN");
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[];
    for (const t of tables) {
      db.prepare(`DROP TABLE IF EXISTS "${t.name}"`).run();
    }
    db.exec(sql);
    for (const t of db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[]) {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM "${t.name}"`).get() as
        | { n: number }
        | undefined;
      counts[t.name] = row?.n ?? 0;
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // rollback failed — the transaction was already gone
    }
    throw err;
  } finally {
    db.close();
  }
  return counts;
}

export function runBackup(): string {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const name = `desa-masaran-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.sql`;
  const file = path.join(BACKUP_DIR, name);
  fs.writeFileSync(file, dumpSql());
  // keep only the newest KEEP files
  const files = fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => ({ f, m: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);
  for (const old of files.slice(KEEP)) {
    fs.unlinkSync(path.join(BACKUP_DIR, old.f));
  }
  return name;
}