"""Excel IO: master import/export, logbook appends, pending-sync queue drain.

Every xlsx write copies `<file>.bak` first. Writes that hit a locked file
(PermissionError) are queued in excel_sync_queue and retried by retry_sync().
"""
import datetime
import json
import os
import shutil
import threading
from pathlib import Path

from openpyxl import Workbook, load_workbook

from . import db

# Serialises all xlsx reads/writes: openpyxl load+save is not atomic across
# threads, and the async submit route blocks the event loop for seconds.
IO_LOCK = threading.RLock()

APP_DIR = Path(__file__).resolve().parent          # KEPENDUDUKAN/app
BASE_DIR = APP_DIR.parent                           # KEPENDUDUKAN
DATA_DIR = BASE_DIR.parent                          # SURAT KETERANGAN 2027/KEPENDUDUKAN

MASTER_PATH = DATA_DIR / "DATA PENDUDUK DESA MASARAN.xlsx"
MASTER_SHEET = "DATA BASE PUSKESMAS"
POSYANDU_SHEETS = ["sm 1", "SM 2", "sm 3", "SM 5", "SM 6", "SM 7", "SM 8",
                   "SM 9", "SM 10", "SM 11"]

LOGBOOKS = {
    "datang": DATA_DIR / "DATANG" / "DAFTAR PENDUDUK DATANG.xlsx",
    "pindah": DATA_DIR / "PINDAH" / "DAFTAR PENDUDUK PINDAH.xlsx",
    "suk": DATA_DIR / "SURAT KETERANGAN UMUM" / "SURAT KETERANGAN UMUM.xlsx",
}

HEADER_ROW = 5  # logbook title rows 1-3 merged, blank row 4, header row 5

# master sheet column order (15 cols, matches workbook row 1)
MASTER_COLS = [
    "timestamp", "posyandu", "alamat_rt", "no_kk", "nama", "nik", "jenis_kelamin",
    "tempat_lahir", "tanggal_lahir", "alamat_kk", "kategori_umur", "agama",
    "pendidikan", "kb", "bpjs",
]
DB_TO_MASTER = {
    "timestamp": None,          # regenerated at export
    "posyandu": "posyandu",
    "alamat_rt": "alamat_rt",
    "no_kk": "no_kk",
    "nama": "nama",
    "nik": "nik",
    "jenis_kelamin": "jenis_kelamin",
    "tempat_lahir": "tempat_lahir",
    "tanggal_lahir": "tanggal_lahir",
    "alamat_kk": "alamat_kk",
    "kategori_umur": "kategori_umur",
    "agama": "agama",
    "pendidikan": "pendidikan",
    "kb": "kb",
    "bpjs": "bpjs",
}

EXCEL_EPOCH = datetime.datetime(1899, 12, 30)


# ------------------------------------------------------------------ helpers

def clean_id(value) -> str:
    """NIK/KK/nama cells: strip Excel text-marker noise — leading ' ` * : and
    trailing ' ` * : — then trim. Index-based: str.lstrip/rstrip behave oddly
    with '*' in this build, so the loops slice explicitly."""
    if value is None:
        return ""
    s = str(value).strip()
    while s and s[0] in ("'", "`", "*", ":"):
        s = s[1:].lstrip()
    while s and s[-1] in ("'", "`", "*", ":"):
        s = s[:-1].rstrip()
    return s


def clean_text(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def norm_date(value) -> str:
    """datetime | int Excel serial | string -> ISO date or ''."""
    if value is None:
        return ""
    if isinstance(value, datetime.datetime):
        return value.date().isoformat()
    if isinstance(value, datetime.date):
        return value.isoformat()
    if isinstance(value, (int, float)) and value > 0:
        try:
            return (EXCEL_EPOCH + datetime.timedelta(days=int(value))).date().isoformat()
        except OverflowError:
            return ""
    s = str(value).strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    return ""


def _backup(path: Path) -> None:
    if path.exists():
        bak = path.with_suffix(path.suffix + ".bak")
        shutil.copy2(path, bak)
        # copy2 preserves the source mode; a read-only source must not
        # leave a read-only .bak behind.
        if not os.access(bak, os.W_OK):
            os.chmod(bak, path.stat().st_mode | 0o200)


def _save(wb: Workbook, path: Path) -> None:
    """Backup + save; raises PermissionError if the file is open in Excel."""
    _backup(path)
    wb.save(path)


def _cell(value):
    """Write a value so Excel keeps NIK/KK as text."""
    if value in (None, ""):
        return None
    if isinstance(value, str) and value.isdigit() and len(value) >= 15:
        return value  # stays text in openpyxl
    return value


# ------------------------------------------------------------------ import

def import_master(wipe: bool = False) -> dict:
    """Load master + posyandu sheets into SQLite. Returns a summary dict.

    Dedup: first occurrence wins (master sheet first, then posyandu in order).
    Rows with empty NAMA+NIK are skipped. Re-import with wipe=True clears
    residents first.
    """
    with IO_LOCK:
        wb = load_workbook(MASTER_PATH, read_only=True, data_only=True)
        conn = db.connect()
        try:
            if wipe:
                conn.execute("DELETE FROM residents")

            imported = duplicated = skipped = 0
            seen: set[str] = set()
            sheets = [MASTER_SHEET] + [s for s in POSYANDU_SHEETS if s in wb.sheetnames]

            for sheet_name in sheets:
                ws = wb[sheet_name]
                # SM 10's header claims a POSYANDU column but its data rows
                # omit it — everything sits one cell left (NO, ALAMAT, NOKK,
                # NAMA, NIK, ...). Detect from the first data row.
                off = 0
                if sheet_name != MASTER_SHEET:
                    first = next(ws.iter_rows(min_row=2, max_row=2, values_only=True), None)
                    if first and not any("SM" in str(x or "").upper() for x in first[:2]):
                        off = -1
                for row in ws.iter_rows(min_row=2):
                    vals = [c.value for c in row]
                    pos = 1 + off          # POSYANDU column index
                    nik = clean_id(vals[5 + off])
                    nama = clean_id(vals[4 + off])
                    if not nik and not nama:
                        skipped += 1
                        continue
                    if not nik:
                        skipped += 1
                        continue
                    if nik in seen:
                        duplicated += 1
                        continue
                    seen.add(nik)
                    posyandu = clean_text(vals[pos]) if off == 0 else sheet_name.upper()
                    data = {
                        "nik": nik,
                        "no_kk": clean_id(vals[3 + off]),
                        "nama": nama,
                        "jenis_kelamin": clean_text(vals[6 + off]),
                        "tempat_lahir": clean_text(vals[7 + off]),
                        "tanggal_lahir": norm_date(vals[8 + off]),
                        "posyandu": posyandu,
                        "alamat_rt": clean_text(vals[2 + off]),
                        "alamat_kk": clean_text(vals[9 + off]),
                        "kategori_umur": clean_text(vals[10 + off]),
                        "agama": clean_text(vals[11 + off]),
                        "pendidikan": clean_text(vals[12 + off]),
                        "kb": clean_text(vals[13 + off]),
                        "bpjs": clean_text(vals[14 + off]),
                        "source_sheet": sheet_name,
                    }
                    # status lives in the master's spare column 16 (written by
                    # export); read it back so re-import doesn't reset PINDAH
                    if off == 0 and len(vals) > 15:
                        status = clean_text(vals[15])
                        if status:
                            data["status"] = status
                    db.insert_resident(conn, data)
                    imported += 1

            db.set_setting(conn, "last_import", db.now())
            conn.commit()
            return {"imported": imported, "duplicated": duplicated, "skipped": skipped,
                    "wiped": bool(wipe)}
        finally:
            conn.close()
            wb.close()


# ------------------------------------------------------------------ export

def export_master() -> str:
    """Rewrite the DATA BASE PUSKESMAS data rows from SQLite (header kept)."""
    with IO_LOCK:
        wb = load_workbook(MASTER_PATH)
        ws = wb[MASTER_SHEET]
        # wipe existing data rows below header
        if ws.max_row > 1:
            ws.delete_rows(2, ws.max_row - 1)
        conn = db.connect()
        try:
            rows = conn.execute("SELECT * FROM residents ORDER BY id").fetchall()
            stamp = datetime.datetime.now().strftime("%Y-%m-%d %I:%M:%S %p")
            r = 1
            for row in rows:
                r += 1
                for ci, key in enumerate(MASTER_COLS, start=1):
                    field = DB_TO_MASTER[key]
                    value = stamp if field is None else row[field]
                    ws.cell(row=r, column=ci, value=_cell(value))
                # status lives in the spare column 16 (master has no status column)
                if row["status"] and row["status"] != "AKTIF":
                    ws.cell(row=r, column=16, value=_cell(row["status"]))
            _save(wb, MASTER_PATH)
        finally:
            conn.close()
        return f"{len(rows)} baris diekspor ke {MASTER_PATH.name}"


# ------------------------------------------------------------------ logbooks

def _find_first_empty_row(ws) -> int:
    """First row after the last data row. Gaps *within* the data block are
    kept as-is; only trailing empties decide the append position."""
    last = HEADER_ROW
    for r in range(HEADER_ROW + 1, ws.max_row + 1):
        if any(ws.cell(row=r, column=c).value not in (None, "") for c in range(1, 7)):
            last = r
    return last + 1


def _last_number(ws) -> int:
    last = 0
    for r in range(HEADER_ROW + 1, ws.max_row + 1):
        v = ws.cell(row=r, column=1).value
        if isinstance(v, (int, float)):
            last = int(v)
    return last


def append_logbook(target: str, row_values: list) -> None:
    """Append one row after the last data row. target in datang|pindah|suk."""
    path = LOGBOOKS[target]
    with IO_LOCK:
        # openpyxl 3.1 reads cells eagerly, so under IO_LOCK the read-modify-
        # write is atomic across threads.
        wb = load_workbook(path)
        ws = wb.active
        r = _find_first_empty_row(ws)
        no = _last_number(ws) + 1
        ws.cell(row=r, column=1, value=no)
        for ci, v in enumerate(row_values, start=2):
            ws.cell(row=r, column=ci, value=v)
        _save(wb, path)


# fields without a master column share the spare column 16; they must not
# clobber each other, so only 'status' is stored there
SPARE_FIELDS = {"status"}


def _update_master_cell(nik: str, field: str, value) -> None:
    """Update one field cell; non-master fields (status) go to column 16."""
    update_master_cells([(nik, field, value)])


def update_master_cells(cells: list[tuple[str, str, object]]) -> None:
    """Apply several (nik, field, value) updates in ONE workbook load/save.
    The master xlsx is ~1 MB; a full load+save costs ~6 s, so multi-field
    submissions batch here instead of rewriting per field."""
    cells = [(n, f, v) for (n, f, v) in cells
             if f in MASTER_COLS or f in SPARE_FIELDS]
    if not cells:
        return
    with IO_LOCK:
        wb = load_workbook(MASTER_PATH)
        ws = wb[MASTER_SHEET]
        cols = {f: (MASTER_COLS.index(f) + 1 if f in MASTER_COLS else 16)
                for _, f, _ in cells}
        row_of = {}
        for r in range(2, ws.max_row + 1):
            row_of.setdefault(clean_id(ws.cell(row=r, column=6).value), r)
        for nik, field, value in cells:
            r = row_of.get(nik)
            if r:
                ws.cell(row=r, column=cols[field], value=_cell(value))
        _save(wb, MASTER_PATH)


def _apply_cells_to_db(conn, cells: list[tuple[str, str, object]]) -> None:
    """Mirror (nik, field, value) updates into SQLite residents so the DB and
    Excel stay in sync when the sync queue is drained (retry_sync only writes
    Excel otherwise). Fields not in RESIDENT_FIELDS (e.g. 'timestamp') are
    skipped; unknown NIKs are skipped."""
    for nik, field, value in cells:
        if field not in db.RESIDENT_FIELDS:
            continue
        if db.resident_by_nik(conn, nik) is None:
            continue
        db.update_resident(conn, nik, {field: value})


# ------------------------------------------------------------------ queue ops

def _run_op(target: str, op: str, payload: dict) -> None:
    if target == "master":
        if op == "upsert_resident":
            nik = payload["nik"]
            with IO_LOCK:
                wb = load_workbook(MASTER_PATH)
                ws = wb[MASTER_SHEET]
                data = payload["data"]
                found = False
                for r in range(2, ws.max_row + 1):
                    if clean_id(ws.cell(row=r, column=6).value) == nik:
                        found = True
                        for ci, key in enumerate(MASTER_COLS, start=1):
                            f = DB_TO_MASTER[key]
                            if f and f in data:
                                ws.cell(row=r, column=ci, value=_cell(data[f]))
                        break
                if not found:  # append as new row
                    r = ws.max_row + 1
                    ws.cell(row=r, column=1,
                            value=datetime.datetime.now().strftime("%Y-%m-%d %I:%M:%S %p"))
                    for ci, key in enumerate(MASTER_COLS, start=1):
                        f = DB_TO_MASTER[key]
                        if f:
                            ws.cell(row=r, column=ci, value=_cell(data.get(f)))
                _save(wb, MASTER_PATH)
        elif op == "update_master_cell":
            _update_master_cell(payload["nik"], payload["field"], payload["value"])
        # 'status' is not a master column; _update_master_cell routes it to
        # the spare column 16 automatically.
        else:
            raise ValueError(f"unknown master op {op}")
    elif target in LOGBOOKS:
        append_logbook(target, payload["row"])
    else:
        raise ValueError(f"unknown target {target}")


def try_write(target: str, op: str, payload: dict, conn=None) -> bool:
    """Write immediately; on PermissionError enqueue and return False."""
    own = conn is None
    conn = conn or db.connect()
    try:
        try:
            _run_op(target, op, payload)
            return True
        except PermissionError:
            db.enqueue(conn, target, op, payload)
            return False
    finally:
        if own:
            conn.commit()
            conn.close()


def try_write_cells(cells: list[tuple[str, str, object]], conn=None) -> bool:
    """Batched variant of try_write for multiple master-cell updates."""
    own = conn is None
    conn = conn or db.connect()
    try:
        try:
            update_master_cells(cells)
            return True
        except PermissionError:
            for nik, field, value in cells:
                db.enqueue(conn, "master", "update_master_cell",
                           {"nik": nik, "field": field, "value": value})
            return False
    finally:
        if own:
            conn.commit()
            conn.close()


def retry_sync() -> dict:
    """Drain the pending queue in order. Consecutive master cell updates are
    merged into one workbook load/save. Returns {done, failed, errors}."""
    import json
    conn = db.connect()
    try:
        done = failed = 0
        errors: list[str] = []
        queue = db.claim_queue(conn)
        i = 0
        while i < len(queue):
            q = queue[i]
            payload = json.loads(q["payload_json"])
            # merge a run of master update_master_cell ops into one save
            if q["target"] == "master" and q["op"] == "update_master_cell":
                cells = [(payload["nik"], payload["field"], payload["value"])]
                ids = [q["id"]]
                j = i + 1
                while j < len(queue) and queue[j]["target"] == "master" \
                        and queue[j]["op"] == "update_master_cell":
                    pj = json.loads(queue[j]["payload_json"])
                    cells.append((pj["nik"], pj["field"], pj["value"]))
                    ids.append(queue[j]["id"])
                    j += 1
                # collapse duplicate (nik, field) within the run: the LAST
                # queued value wins, matching sequential single-cell updates
                dedup: dict[tuple[str, str], tuple[str, str, object]] = {}
                for nik, field, value in cells:
                    dedup[(nik, field)] = (nik, field, value)
                cells = list(dedup.values())
                try:
                    update_master_cells(cells)
                    # keep SQLite in sync: queue-drained cell edits must also
                    # reach residents (retry_sync only touches Excel otherwise)
                    _apply_cells_to_db(conn, cells)
                    for qid in ids:
                        db.mark_queue_done(conn, qid)
                    done += len(ids)
                except PermissionError:
                    for qid in ids:
                        db.mark_queue_error(conn, qid, "file masih terbuka di Excel")
                    failed += len(ids)
                    errors.append(f"master x{len(ids)}: file terkunci")
                i = j
                continue
            try:
                _run_op(q["target"], q["op"], payload)
                db.mark_queue_done(conn, q["id"])
                done += 1
            except PermissionError:
                db.mark_queue_error(conn, q["id"], "file masih terbuka di Excel")
                failed += 1
                errors.append(f"#{q['id']} {q['target']}: file terkunci")
            i += 1
        conn.commit()
        return {"done": done, "failed": failed, "errors": errors}
    finally:
        conn.close()