"""SQLite schema + query helpers. WAL mode, one connection per request."""
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "desa_masaran.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS residents (
    id                INTEGER PRIMARY KEY,
    nik               TEXT NOT NULL UNIQUE,
    no_kk             TEXT,
    nama              TEXT NOT NULL,
    jenis_kelamin     TEXT,
    tempat_lahir      TEXT,
    tanggal_lahir     TEXT,            -- ISO yyyy-mm-dd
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
    status            TEXT NOT NULL DEFAULT 'AKTIF',   -- AKTIF | PINDAH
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
    status      TEXT NOT NULL DEFAULT 'pending',   -- pending | done
    error       TEXT,
    created_at  TEXT NOT NULL,
    synced_at   TEXT
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);
"""

RESIDENT_FIELDS = (
    "nik", "no_kk", "nama", "jenis_kelamin", "tempat_lahir", "tanggal_lahir",
    "posyandu", "alamat_rt", "alamat_kk", "kategori_umur", "agama", "pendidikan",
    "kb", "bpjs", "pekerjaan", "status_kawin", "rt", "rw", "status", "source_sheet",
)


def now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    conn = connect()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
    finally:
        conn.close()


# ---------------------------------------------------------------- settings

def get_setting(conn: sqlite3.Connection, key: str, default: str | None = None) -> str | None:
    row = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO settings(key,value) VALUES(?,?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, value),
    )


def next_surat_seq(conn: sqlite3.Connection, year: int | None = None) -> int:
    """Per-year surat sequence. Key 'surat_seq:<YYYY>' -> int.
    year defaults to the current year; callers pass the letter's year so a
    back-dated submission does not consume this year's sequence."""
    year = year or datetime.now().year
    key = f"surat_seq:{year}"
    cur = int(get_setting(conn, key, "0") or 0) + 1
    set_setting(conn, key, str(cur))
    return cur


# ---------------------------------------------------------------- residents

def resident_by_nik(conn: sqlite3.Connection, nik: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM residents WHERE nik=?", (nik,)).fetchone()


def _like(q: str) -> str:
    """Escape LIKE metacharacters so a query of '%' or '_' matches literally
    instead of becoming a wildcard. Pair with ESCAPE '\\' in the query."""
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search_residents(conn: sqlite3.Connection, q: str, limit: int = 20) -> list[sqlite3.Row]:
    """Prefix search on NIK and nama (index-backed); falls back to a contains
    scan on nama only when the prefix search finds nothing."""
    q = q.strip()
    if not q:
        return []
    esc = _like(q)
    cols = ("nik, nama, alamat_rt, rt, rw, no_kk, tempat_lahir, tanggal_lahir, "
            "jenis_kelamin, agama, pekerjaan, status_kawin, pendidikan, posyandu, "
            "kategori_umur, alamat_kk, kb, bpjs, status")
    rows = conn.execute(
        f"SELECT {cols} FROM residents WHERE nik LIKE ? ESCAPE '\\' ORDER BY nik LIMIT ?",
        (esc + "%", limit),
    ).fetchall()
    if len(rows) < limit:
        rows += conn.execute(
            f"SELECT {cols} FROM residents WHERE nama LIKE ? ESCAPE '\\' "
            "AND nik NOT LIKE ? ESCAPE '\\' ORDER BY nama LIMIT ?",
            (esc + "%", esc + "%", limit - len(rows)),
        ).fetchall()
    if not rows:
        # middle-of-name query (e.g. "hastuti") — contains scan on nama
        rows = conn.execute(
            f"SELECT {cols} FROM residents WHERE nama LIKE ? ESCAPE '\\' ORDER BY nama LIMIT ?",
            ("%" + esc + "%", limit),
        ).fetchall()
    return rows


def insert_resident(conn: sqlite3.Connection, data: dict) -> int | None:
    """Insert a resident; returns the row id, or None when a resident with
    this NIK already exists (INSERT OR IGNORE makes concurrent first-submits
    of the same NIK idempotent instead of raising UNIQUE)."""
    cols = [f for f in RESIDENT_FIELDS if f in data]
    vals = [data[f] for f in cols]
    ts = now()
    cur = conn.execute(
        f"INSERT OR IGNORE INTO residents ({','.join(cols)}, created_at, updated_at) "
        f"VALUES ({','.join('?' * len(cols))}, ?, ?)",
        (*vals, ts, ts),
    )
    return cur.lastrowid if cur.rowcount else None


def update_resident(conn: sqlite3.Connection, nik: str, data: dict) -> None:
    cols = [f for f in RESIDENT_FIELDS if f in data and f != "nik"]
    if not cols:
        return
    sets = ",".join(f"{c}=?" for c in cols)
    conn.execute(
        f"UPDATE residents SET {sets}, updated_at=? WHERE nik=?",
        (*[data[c] for c in cols], now(), nik),
    )


def list_residents(
    conn: sqlite3.Connection, q: str = "", page: int = 1, per_page: int = 50
) -> tuple[list[sqlite3.Row], int]:
    where, params = "", []
    if q.strip():
        q = q.strip()
        esc = _like(q)
        # same cascade as search_residents: NIK prefix -> nama prefix -> nama
        # contains, so the table page matches the fetch-bar results
        matched = False
        for cond, p in ((f"nik LIKE ? ESCAPE '\\'", esc + "%"),
                        (f"nama LIKE ? ESCAPE '\\'", esc + "%"),
                        (f"nama LIKE ? ESCAPE '\\'", "%" + esc + "%")):
            total = conn.execute(
                f"SELECT COUNT(*) FROM residents WHERE {cond}", (p,)
            ).fetchone()[0]
            if total:
                where, params = f"WHERE {cond}", [p]
                matched = True
                break
        if not matched:
            return [], 0
    else:
        total = conn.execute("SELECT COUNT(*) FROM residents").fetchone()[0]
    rows = conn.execute(
        f"SELECT * FROM residents {where} ORDER BY nama, nik LIMIT ? OFFSET ?",
        (*params, per_page, (page - 1) * per_page),
    ).fetchall()
    return rows, total


# ---------------------------------------------------------------- submissions

def insert_submission(
    conn: sqlite3.Connection, kategori: str, tanggal: str, nik: str | None, payload: dict
) -> int:
    nomor = conn.execute(
        "SELECT COALESCE(MAX(nomor),0)+1 FROM submissions WHERE kategori=?", (kategori,)
    ).fetchone()[0]
    cur = conn.execute(
        "INSERT INTO submissions (kategori, tanggal, nomor, nik, payload_json, created_at) "
        "VALUES (?,?,?,?,?,?)",
        (kategori, tanggal, nomor, nik, json.dumps(payload, ensure_ascii=False), now()),
    )
    return cur.lastrowid


def set_submission_doc(conn: sqlite3.Connection, sub_id: int, filename: str) -> None:
    conn.execute("UPDATE submissions SET doc_filename=? WHERE id=?", (filename, sub_id))


def list_submissions(
    conn: sqlite3.Connection, kategori: str | None = None, limit: int = 100
) -> list[sqlite3.Row]:
    if kategori:
        return conn.execute(
            "SELECT * FROM submissions WHERE kategori=? ORDER BY id DESC LIMIT ?",
            (kategori, limit),
        ).fetchall()
    return conn.execute(
        "SELECT * FROM submissions ORDER BY id DESC LIMIT ?", (limit,)
    ).fetchall()


def get_submission(conn: sqlite3.Connection, sub_id: int) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM submissions WHERE id=?", (sub_id,)).fetchone()


def list_suk_archive(conn: sqlite3.Connection, q: str = "", sort: str = "tanggal",
                     limit: int = 200) -> list[sqlite3.Row]:
    """SKUM submissions joined to residents for the Arsip table. q matches
    payload nama/keperluan (payload_json LIKE), nik, or resident nama."""
    sql = ("SELECT s.id, s.tanggal, s.nomor, s.nik, s.doc_filename, s.payload_json, "
           "CASE WHEN r.rt IS NOT NULL AND r.rw IS NOT NULL THEN r.rt || '/' || r.rw "
           "WHEN r.rt IS NOT NULL THEN r.rt ELSE NULL END AS rt, "
           "r.nama AS resident_nama FROM submissions s "
           "LEFT JOIN residents r ON r.nik = s.nik WHERE s.kategori='suk'")
    params: list = []
    if q:
        esc = "%" + _like(q) + "%"
        sql += (" AND (s.payload_json LIKE ? ESCAPE '\\' OR s.nik LIKE ? ESCAPE '\\' "
                "OR r.nama LIKE ? ESCAPE '\\')")
        params += [esc, esc, esc]
    order = {"tanggal": "s.tanggal DESC, s.id DESC", "nama": "r.nama ASC"}
    sql += " ORDER BY " + order.get(sort, order["tanggal"]) + " LIMIT ?"
    params.append(limit)
    return conn.execute(sql, params).fetchall()


# ---------------------------------------------------------------- audit

def add_audit(
    conn: sqlite3.Connection, nik: str, field: str, old, new, submission_id: int
) -> None:
    conn.execute(
        "INSERT INTO audit (resident_nik, field, old_value, new_value, submission_id, created_at) "
        "VALUES (?,?,?,?,?,?)",
        (nik, field, None if old is None else str(old), None if new is None else str(new),
         submission_id, now()),
    )


def list_audit_for(conn: sqlite3.Connection, nik: str | None = None, limit: int = 200) -> list[sqlite3.Row]:
    if nik:
        return conn.execute(
            "SELECT * FROM audit WHERE resident_nik=? ORDER BY id DESC LIMIT ?", (nik, limit)
        ).fetchall()
    return conn.execute("SELECT * FROM audit ORDER BY id DESC LIMIT ?", (limit,)).fetchall()


# ---------------------------------------------------------------- sync queue

def enqueue(conn: sqlite3.Connection, target: str, op: str, payload: dict) -> int:
    cur = conn.execute(
        "INSERT INTO excel_sync_queue (target, op, payload_json, created_at) VALUES (?,?,?,?)",
        (target, op, json.dumps(payload, ensure_ascii=False), now()),
    )
    return cur.lastrowid


def claim_queue(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    """Atomically claim pending rows: BEGIN IMMEDIATE takes the write lock
    before the SELECT, so two concurrent retry_sync runs see disjoint sets
    instead of both reading the same pending rows. 'in-flight' rows left by
    a process that died mid-drain are reclaimed first, so the queue never
    stalls."""
    conn.execute("BEGIN IMMEDIATE")
    conn.execute(
        "UPDATE excel_sync_queue SET status='pending' WHERE status='in-flight'"
    )
    rows = conn.execute(
        "SELECT * FROM excel_sync_queue WHERE status='pending' ORDER BY id"
    ).fetchall()
    if rows:
        conn.execute(
            "UPDATE excel_sync_queue SET status='in-flight' WHERE status='pending'"
        )
    conn.commit()
    return rows


def pending_count(conn: sqlite3.Connection) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM excel_sync_queue WHERE status='pending'"
    ).fetchone()[0]


def mark_queue_done(conn: sqlite3.Connection, qid: int) -> None:
    conn.execute(
        "UPDATE excel_sync_queue SET status='done', synced_at=? WHERE id=?", (now(), qid)
    )


def mark_queue_error(conn: sqlite3.Connection, qid: int, error: str) -> None:
    conn.execute(
        "UPDATE excel_sync_queue SET status='pending', error=? WHERE id=?", (error, qid)
    )


# ---------------------------------------------------------------- counts

def counts(conn: sqlite3.Connection) -> dict:
    c = {
        "residents": conn.execute("SELECT COUNT(*) FROM residents").fetchone()[0],
        "status_pindah": conn.execute(
            "SELECT COUNT(*) FROM residents WHERE status='PINDAH'"
        ).fetchone()[0],
        "pending_sync": pending_count(conn),
        "last_import": get_setting(conn, "last_import"),
    }
    for k in ("datang", "pindah", "perubahan_data", "suk"):
        c[k] = conn.execute(
            "SELECT COUNT(*) FROM submissions WHERE kategori=?", (k,)
        ).fetchone()[0]
    return c