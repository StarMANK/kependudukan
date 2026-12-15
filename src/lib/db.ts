import type Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";

// Lazy require: instrumentation builds for the edge runtime too, where the
// native better-sqlite3 binding cannot be resolved at bundle time.
// Returns the constructor itself so callers can `new` it.
function loadDatabase(): typeof Database {
  return require("better-sqlite3");
}

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "desa_masaran.db");

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS residents (
    id                INTEGER PRIMARY KEY,
    nik               TEXT NOT NULL UNIQUE,
    no_kk             TEXT,
    nama              TEXT NOT NULL,
    jenis_kelamin     TEXT,
    tempat_lahir      TEXT,
    tanggal_lahir     TEXT,
    posyandu          TEXT,
    alamat_rt         TEXT,
    alamat_kk         TEXT,
    kategori_umur     TEXT,
    agama             TEXT,
    pendidikan        TEXT,
    kb                TEXT,
    bpjs              TEXT,
    pekerjaan         TEXT,
    status_kawin      TEXT,
    rt                TEXT,
    rw                TEXT,
    status            TEXT NOT NULL DEFAULT 'AKTIF',
    source_sheet      TEXT,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_residents_nama ON residents(nama);
CREATE INDEX IF NOT EXISTS idx_residents_nik  ON residents(nik);

CREATE TABLE IF NOT EXISTS submissions (
    id           INTEGER PRIMARY KEY,
    kategori     TEXT NOT NULL CHECK (kategori IN ('datang','pindah','perubahan_data','suk')),
    tanggal      TEXT,
    nomor        INTEGER,
    nik          TEXT,
    payload_json TEXT NOT NULL,
    doc_filename TEXT,
    created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_submissions_kategori ON submissions(kategori);

CREATE TABLE IF NOT EXISTS audit (
    id            INTEGER PRIMARY KEY,
    resident_nik  TEXT,
    field         TEXT,
    old_value     TEXT,
    new_value     TEXT,
    submission_id INTEGER,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS excel_sync_queue (
    id          INTEGER PRIMARY KEY,
    target      TEXT NOT NULL CHECK (target IN ('master','datang','pindah','suk')),
    op          TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    error       TEXT,
    created_at  TEXT NOT NULL,
    synced_at   TEXT
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'staff',
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
    id         INTEGER PRIMARY KEY,
    username   TEXT NOT NULL,
    action     TEXT NOT NULL,
    detail     TEXT,
    created_at TEXT NOT NULL
);
`;

export const RESIDENT_FIELDS = [
  "nik", "no_kk", "nama", "jenis_kelamin", "tempat_lahir", "tanggal_lahir",
  "posyandu", "alamat_rt", "alamat_kk", "kategori_umur", "agama", "pendidikan",
  "kb", "bpjs", "pekerjaan", "status_kawin", "rt", "rw", "status", "source_sheet",
] as const;

export type ResidentRow = Record<string, unknown>;
type Row = Record<string, unknown>;

// better-sqlite3 returns `unknown` from prepare().get(); cast to named shapes.
type CountRow = { n: number };
type ValueRow = { value: string };

type DB = InstanceType<typeof Database>;

let _db: DB | null = null;

export function db(): DB {
  if (!_db) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    _db = loadDatabase()(DB_PATH);
    _db.pragma("journal_mode = WAL");
    _db.pragma("foreign_keys = ON");
    _db.exec(SCHEMA);
    // Idempotent migration: existing users tables predate the role column.
    const cols = _db.prepare("PRAGMA table_info(users)").all() as { name: string }[];
    if (!cols.some((c) => c["name"] === "role")) {
      _db.prepare("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'staff'").run();
    }
    // The pre-existing seeded admin row predates roles; keep it an admin.
    _db.prepare("UPDATE users SET role='admin' WHERE username='admin' AND role='staff'").run();
  }
  return _db;
}

function countOf(sql: string, ...params: unknown[]): number {
  const row = db().prepare(sql).get(...params) as CountRow | undefined;
  return row?.n ?? 0;
}

export function now(): string {
  return new Date().toLocaleString("sv-SE");
}

// ---------------------------------------------------------------- settings

export function getSetting(key: string, def: string | null = null): string | null {
  const row = db().prepare("SELECT value FROM settings WHERE key=?").get(key) as ValueRow | undefined;
  return row ? row.value : def;
}

export function setSetting(key: string, value: string): void {
  db().prepare(
    "INSERT INTO settings(key,value) VALUES(?,?) " +
    "ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  ).run(key, value);
}

export function nextSuratSeq(year?: number): number {
  const y = year || new Date().getFullYear();
  const key = `surat_seq:${y}`;
  const cur = Number(getSetting(key, "0") || 0) + 1;
  setSetting(key, String(cur));
  return cur;
}

// ---------------------------------------------------------------- residents

function likeEsc(q: string): string {
  return q.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

export function residentByNik(nik: string): ResidentRow | undefined {
  return db().prepare("SELECT * FROM residents WHERE nik=?").get(nik) as ResidentRow | undefined;
}

const SEARCH_COLS =
  "nik, nama, alamat_rt, rt, rw, no_kk, tempat_lahir, tanggal_lahir, " +
  "jenis_kelamin, agama, pekerjaan, status_kawin, pendidikan, posyandu, " +
  "kategori_umur, alamat_kk, kb, bpjs, status";

export function searchResidents(q: string, limit = 20): Row[] {
  q = q.trim();
  if (!q) return [];
  const esc = likeEsc(q);
  const d = db();
  let rows = d.prepare(
    `SELECT ${SEARCH_COLS} FROM residents WHERE nik LIKE ? ESCAPE '\\' ORDER BY nik LIMIT ?`
  ).all(esc + "%", limit) as Row[];
  if (rows.length < limit) {
    rows = rows.concat(
      d.prepare(
        `SELECT ${SEARCH_COLS} FROM residents WHERE nama LIKE ? ESCAPE '\\' ` +
        "AND nik NOT LIKE ? ESCAPE '\\' ORDER BY nama LIMIT ?"
      ).all(esc + "%", esc + "%", limit - rows.length) as Row[]
    );
  }
  if (!rows.length) {
    rows = d.prepare(
      `SELECT ${SEARCH_COLS} FROM residents WHERE nama LIKE ? ESCAPE '\\' ORDER BY nama LIMIT ?`
    ).all("%" + esc + "%", limit) as Row[];
  }
  return rows;
}

export function insertResident(data: Row): number | null {
  const cols = RESIDENT_FIELDS.filter((f) => f in data);
  const vals = cols.map((f) => (data[f] === undefined ? null : data[f]));
  const ts = now();
  const cur = db().prepare(
    `INSERT OR IGNORE INTO residents (${cols.join(",")}, created_at, updated_at) ` +
    `VALUES (${cols.map(() => "?").join(",")}, ?, ?)`
  ).run(...vals, ts, ts);
  return cur.changes ? Number(cur.lastInsertRowid) : null;
}

export function updateResident(nik: string, data: Row): void {
  const cols = RESIDENT_FIELDS.filter((f) => f in data && f !== "nik");
  if (!cols.length) return;
  const sets = cols.map((c) => `${c}=?`).join(",");
  db().prepare(
    `UPDATE residents SET ${sets}, updated_at=? WHERE nik=?`
  ).run(...cols.map((c) => data[c]), now(), nik);
}

export function listResidents(
  q = "",
  page = 1,
  perPage = 50
): { rows: ResidentRow[]; total: number } {
  const d = db();
  let where = "";
  let params: unknown[] = [];
  if (q.trim()) {
    const esc = likeEsc(q.trim());
    const conditions: [string, string][] = [
      [`nik LIKE ? ESCAPE '\\'`, esc + "%"],
      [`nama LIKE ? ESCAPE '\\'`, esc + "%"],
      [`nama LIKE ? ESCAPE '\\'`, "%" + esc + "%"],
    ];
    let matched = false;
    for (const [cond, p] of conditions) {
      const total = countOf(`SELECT COUNT(*) AS n FROM residents WHERE ${cond}`, p);
      if (total) {
        where = `WHERE ${cond}`;
        params = [p];
        matched = true;
        break;
      }
    }
    if (!matched) return { rows: [], total: 0 };
  }
  const total = countOf(`SELECT COUNT(*) AS n FROM residents ${where}`, ...params);
  const rows = d.prepare(
    `SELECT * FROM residents ${where} ORDER BY nama, nik LIMIT ? OFFSET ?`
  ).all(...params, perPage, (page - 1) * perPage) as ResidentRow[];
  return { rows, total };
}

// ---------------------------------------------------------------- submissions

export function insertSubmission(
  kategori: string,
  tanggal: string,
  nik: string | null,
  payload: Row
): number {
  const d = db();
  const nomor = countOf(
    "SELECT COALESCE(MAX(nomor),0)+1 AS n FROM submissions WHERE kategori=?",
    kategori
  );
  const cur = d.prepare(
    "INSERT INTO submissions (kategori, tanggal, nomor, nik, payload_json, created_at) " +
    "VALUES (?,?,?,?,?,?)"
  ).run(kategori, tanggal, nomor, nik, JSON.stringify(payload), now());
  return Number(cur.lastInsertRowid);
}

export function setSubmissionDoc(subId: number, filename: string): void {
  db().prepare("UPDATE submissions SET doc_filename=? WHERE id=?").run(filename, subId);
}

export function listSubmissions(kategori?: string, limit = 100): Row[] {
  if (kategori) {
    return db().prepare(
      "SELECT * FROM submissions WHERE kategori=? ORDER BY id DESC LIMIT ?"
    ).all(kategori, limit) as Row[];
  }
  return db().prepare("SELECT * FROM submissions ORDER BY id DESC LIMIT ?").all(limit) as Row[];
}

export function getSubmission(subId: number): Row | undefined {
  return db().prepare("SELECT * FROM submissions WHERE id=?").get(subId) as Row | undefined;
}

export function listSukArchive(q = "", sort = "tanggal", limit = 200): Row[] {
  let sql =
    "SELECT s.id, s.tanggal, s.nomor, s.nik, s.doc_filename, s.payload_json, " +
    "CASE WHEN r.rt IS NOT NULL AND r.rw IS NOT NULL THEN r.rt || '/' || r.rw " +
    "WHEN r.rt IS NOT NULL THEN r.rt ELSE NULL END AS rt, " +
    "r.nama AS resident_nama FROM submissions s " +
    "LEFT JOIN residents r ON r.nik = s.nik WHERE s.kategori='suk'";
  const params: unknown[] = [];
  if (q) {
    const esc = "%" + likeEsc(q) + "%";
    sql +=
      " AND (s.payload_json LIKE ? ESCAPE '\\' OR s.nik LIKE ? ESCAPE '\\' " +
      "OR r.nama LIKE ? ESCAPE '\\')";
    params.push(esc, esc, esc);
  }
  const order: Record<string, string> = { tanggal: "s.tanggal DESC, s.id DESC", nama: "r.nama ASC" };
  sql += " ORDER BY " + (order[sort] || order["tanggal"]) + " LIMIT ?";
  params.push(limit);
  return db().prepare(sql).all(...params) as Row[];
}

// ---------------------------------------------------------------- audit

export function addAudit(
  nik: string,
  field: string,
  oldVal: unknown,
  newVal: unknown,
  submissionId: number
): void {
  db().prepare(
    "INSERT INTO audit (resident_nik, field, old_value, new_value, submission_id, created_at) " +
    "VALUES (?,?,?,?,?,?)"
  ).run(nik, field, oldVal == null ? null : String(oldVal), newVal == null ? null : String(newVal), submissionId, now());
}

export function listAuditFor(nik?: string | null, limit = 200): Row[] {
  if (nik) {
    return db().prepare(
      "SELECT * FROM audit WHERE resident_nik=? ORDER BY id DESC LIMIT ?"
    ).all(nik, limit) as Row[];
  }
  return db().prepare("SELECT * FROM audit ORDER BY id DESC LIMIT ?").all(limit) as Row[];
}

// ---------------------------------------------------------------- sync queue

export function enqueue(target: string, op: string, payload: Row): number {
  const cur = db().prepare(
    "INSERT INTO excel_sync_queue (target, op, payload_json, created_at) VALUES (?,?,?,?)"
  ).run(target, op, JSON.stringify(payload), now());
  return Number(cur.lastInsertRowid);
}

export function claimQueue(): Row[] {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  d.exec("UPDATE excel_sync_queue SET status='pending' WHERE status='in-flight'");
  const rows = d.prepare(
    "SELECT * FROM excel_sync_queue WHERE status='pending' ORDER BY id"
  ).all() as Row[];
  if (rows.length) {
    d.exec("UPDATE excel_sync_queue SET status='in-flight' WHERE status='pending'");
  }
  d.exec("COMMIT");
  return rows;
}

export function pendingCount(): number {
  return countOf("SELECT COUNT(*) AS n FROM excel_sync_queue WHERE status='pending'");
}

export function markQueueDone(qid: number): void {
  db().prepare("UPDATE excel_sync_queue SET status='done', synced_at=? WHERE id=?").run(now(), qid);
}

export function markQueueError(qid: number, error: string): void {
  db().prepare("UPDATE excel_sync_queue SET status='pending', error=? WHERE id=?").run(error, qid);
}

// ---------------------------------------------------------------- users

export function listUsers(): Row[] {
  return db().prepare(
    "SELECT id, username, role, created_at FROM users ORDER BY username"
  ).all() as Row[];
}

export function userByUsername(username: string): Row | undefined {
  return db().prepare("SELECT * FROM users WHERE username=?").get(username) as Row | undefined;
}

export function insertUser(username: string, passwordHash: string, role: string): number {
  const cur = db().prepare(
    "INSERT INTO users (username, password_hash, role, created_at) VALUES (?,?,?,?)"
  ).run(username, passwordHash, role, now());
  return Number(cur.lastInsertRowid);
}

export function updateUserPassword(id: number, passwordHash: string): void {
  db().prepare("UPDATE users SET password_hash=? WHERE id=?").run(passwordHash, id);
}

export function updateUserRole(id: number, role: string): void {
  db().prepare("UPDATE users SET role=? WHERE id=?").run(role, id);
}

export function deleteUser(id: number): void {
  db().prepare("DELETE FROM users WHERE id=?").run(id);
}

export function countUsers(): number {
  return countOf("SELECT COUNT(*) AS n FROM users");
}

// ---------------------------------------------------------------- activity

export function addActivity(username: string, action: string, detail: string): void {
  db().prepare(
    "INSERT INTO activity (username, action, detail, created_at) VALUES (?,?,?,?)"
  ).run(username, action, detail, now());
}

export function listActivity(limit = 100): Row[] {
  return db().prepare(
    "SELECT * FROM activity ORDER BY id DESC LIMIT ?"
  ).all(limit) as Row[];
}

// ---------------------------------------------------------------- counts

export function counts(): Row {
  const c: Row = {
    residents: countOf("SELECT COUNT(*) AS n FROM residents"),
    status_pindah: countOf("SELECT COUNT(*) AS n FROM residents WHERE status='PINDAH'"),
    pending_sync: pendingCount(),
    last_import: getSetting("last_import"),
  };
  for (const k of ["datang", "pindah", "perubahan_data", "suk"]) {
    c[k] = countOf("SELECT COUNT(*) AS n FROM submissions WHERE kategori=?", k);
  }
  return c;
}