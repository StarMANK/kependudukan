"""FastAPI app: pages, JSON APIs, shared submission pipeline."""
import json
import os
import re
import sqlite3
import tempfile
from datetime import date
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from starlette.background import BackgroundTask
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from . import db, docs, excelio

APP_DIR = Path(__file__).resolve().parent
TEMPLATES = Jinja2Templates(directory=str(APP_DIR / "templates"))

_RT_RE = re.compile(r"RT\s*\.?\s*(\d+)", re.I)


def clean_id(value) -> str:
    """Strip Excel text-marker noise from NIK/KK/nama cells: leading/trailing
    quotes, backticks, stars, colons and whitespace. Index-based: str methods
    like rstrip behave oddly with '*' in this build."""
    s = ("" if value is None else str(value)).strip()
    while s and s[0] in ("'", "`", "*", ":"):
        s = s[1:].lstrip()
    while s and s[-1] in ("'", "`", "*", ":"):
        s = s[:-1].rstrip()
    return s


TEMPLATES.env.filters["clean_id"] = clean_id
excelio.clean_id = clean_id  # import + display share one marker-cleaning implementation

app = FastAPI(title="Desa Masaran — Kependudukan", docs_url=None, redoc_url=None)
app.mount("/static", StaticFiles(directory=str(APP_DIR / "static")), name="static")

KATEGORI_LABEL = {
    "datang": "Datang",
    "pindah": "Pindah",
    "perubahan_data": "Perubahan Data",
    "suk": "Surat Keterangan Umum",
}

KATEGORI_SLUG = {"datang": "datang", "pindah": "pindah",
                 "perubahan-data": "perubahan_data",
                 "surat-keterangan-umum": "suk", "surat-keterangan": "suk"}

NAV = [
    ("home", "/", "Beranda"),
    ("kependudukan", "/kependudukan", "Kependudukan"),
    ("arsip", "/arsip", "Arsip"),
    ("data", "/data-penduduk", "Data Penduduk"),
]


@app.on_event("startup")
def startup() -> None:
    db.init_db()
    docs.build_all_if_missing()
    conn = db.connect()
    try:
        if db.counts(conn)["residents"] == 0:
            try:
                excelio.import_master(wipe=False)
            except FileNotFoundError:
                pass  # master xlsx not present yet — import manually later
    finally:
        conn.close()


def ctx(request: Request, active: str, **extra) -> dict:
    conn = db.connect()
    try:
        counts = db.counts(conn)
    finally:
        conn.close()
    return {"request": request, "active": active, "nav": NAV,
            "counts": counts, "pending": counts["pending_sync"], **extra}


# ------------------------------------------------------------------ beranda

@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    return TEMPLATES.TemplateResponse(request, "home.html", ctx(request, "home"))


# ------------------------------------------------------------------ api

@app.get("/api/residents")
def api_residents(q: str = Query("", max_length=80)):
    conn = db.connect()
    try:
        rows = db.search_residents(conn, q, limit=20)
    finally:
        conn.close()
    return [{"nik": clean_id(r["nik"]), "nama": clean_id(r["nama"]),
             "no_kk": clean_id(r["no_kk"] or ""),
             "rt": r["rt"], "rw": r["rw"], "alamat_rt": r["alamat_rt"],
             "tempat_lahir": r["tempat_lahir"], "tanggal_lahir": r["tanggal_lahir"],
             "jenis_kelamin": r["jenis_kelamin"], "agama": r["agama"],
             "pekerjaan": r["pekerjaan"], "status_kawin": r["status_kawin"],
             "pendidikan": r["pendidikan"], "status": r["status"]} for r in rows]


@app.post("/api/sync/retry")
def api_sync_retry():
    try:
        result = excelio.retry_sync()
    except Exception as exc:   # keep a stuck queue from breaking the page
        result = {"done": 0, "failed": 0,
                  "errors": [f"{type(exc).__name__}: {str(exc)[:80]}"]}
    parts = []
    if result["done"]:
        parts.append(f"{result['done']} perubahan tersinkron ke Excel.")
    if result["failed"]:
        parts.append(f"{result['failed']} masih terkunci — coba lagi nanti.")
    for err in result.get("errors", [])[:3]:
        parts.append(err)
    if not parts:
        parts.append("Tidak ada antrean sync.")
    return RedirectResponse("/data-penduduk?msg=" + _enc(" ".join(parts)),
                            status_code=303)


# ------------------------------------------------------------------ forms

def _today() -> str:
    return date.today().isoformat()


@app.get("/kependudukan", response_class=HTMLResponse)
def kependudukan_hub(request: Request, q: str = ""):
    """Hub page: resident search + per-resident actions.

    Surat Keterangan / Pindah / Perubahan Data need a resident to act on;
    Datang (new resident) is always offered. No query -> Datang only."""
    conn = db.connect()
    try:
        resident = None
        if q:
            hit = db.resident_by_nik(conn, q)
            if hit is None:
                hits = db.search_residents(conn, q, limit=1)
                hit = hits[0] if hits else None
            resident = hit
    finally:
        conn.close()
    return TEMPLATES.TemplateResponse(
        request,
        "kependudukan.html",
        ctx(request, "kependudukan", q=q, resident=resident),
    )


@app.get("/kependudukan/{slug}", response_class=HTMLResponse)
def form_page(request: Request, slug: str):
    kategori = KATEGORI_SLUG.get(slug)
    if kategori is None:
        return RedirectResponse("/", status_code=303)
    conn = db.connect()
    try:
        riwayat = [dict(r) | {"payload": json.loads(r["payload_json"])}
                   for r in db.list_submissions(conn, kategori, limit=50)]
        missing = {r["doc_filename"] for r in db.list_submissions(conn, kategori, limit=50)
                   if r["doc_filename"]
                   and not (docs.GENERATED_DIR / r["doc_filename"]).is_file()}
        nik_q = request.query_params.get("nik", "")
        resident = db.resident_by_nik(conn, nik_q) if nik_q else None
        lookup_q = request.query_params.get("q", "").strip()
        if not resident and lookup_q:
            hit = db.resident_by_nik(conn, lookup_q)
            if hit is None:
                hits = db.search_residents(conn, lookup_q, limit=20)
                hit = hits[0] if hits else None
            resident = hit
            lookup_q = lookup_q if hit is None else ""
    finally:
        conn.close()
    return TEMPLATES.TemplateResponse(
        request,
        f"form_{kategori}.html",
        ctx(request, slug, kategori=kategori, label=KATEGORI_LABEL[kategori],
            riwayat=riwayat, resident=resident, today=_today(),
            default_rt=_default_rt(resident), missing_docs=missing,
            lookup_q=lookup_q, prefill_q=lookup_q),
    )


def _default_rt(resident) -> str:
    """Prefill RT from the resident's free-text ALAMAT (RT) when rt is NULL."""
    if resident is None or resident["rt"]:
        return (resident["rt"] if resident else "") or ""
    m = _RT_RE.search(resident["alamat_rt"] or "")
    return m.group(1) if m else ""


@app.post("/kependudukan/{slug}")
async def form_submit(request: Request, slug: str):
    kategori = KATEGORI_SLUG.get(slug)
    if kategori is None:
        return RedirectResponse("/", status_code=303)
    form = await request.form()
    data = {k: (v.strip() if isinstance(v, str) else v) for k, v in form.items()}
    action = data.get("action", "save")
    nik = data.get("nik", "")
    tanggal = data.get("tanggal") or _today()
    try:
        date.fromisoformat(tanggal)
    except ValueError:
        tanggal = _today()

    def run_pipeline() -> dict:
        conn = db.connect()
        try:
            resident = db.resident_by_nik(conn, nik) if nik else None
            if kategori == "datang":
                result = _submit_datang(conn, data, tanggal, resident)
            elif kategori == "pindah":
                result = _submit_pindah(conn, data, tanggal, resident)
            elif kategori == "perubahan_data":
                result = _submit_perubahan(conn, data, tanggal, resident)
            else:
                result = _submit_suk(conn, data, tanggal, resident,
                                     print=(action == "print"))
            conn.commit()
            return {"result": result, "pending": db.pending_count(conn)}
        finally:
            conn.close()

    # xlsx writes block for seconds — keep them off the event loop; an
    # unexpected error (corrupt cell, etc.) becomes a flash instead of a 500
    try:
        out = await run_in_threadpool(run_pipeline)
    except Exception as exc:
        params = {"ok": "Gagal memproses formulir.",
                  "warning": f"{type(exc).__name__}: {str(exc)[:120]}"}
        return RedirectResponse(
            f"/kependudukan/{slug}?" + "&".join(
                f"{k}={_enc(v)}" for k, v in params.items()), status_code=303)
    result, pending = out["result"], out["pending"]
    if kategori == "suk" and result.get("print_doc"):
        # "Simpan & Cetak": land on the archived print view instead of the form
        return RedirectResponse(f"/arsip/cetak/{result['sub_id']}", status_code=303)
    params = {"ok": result["message"], "pending": pending}
    if result.get("doc"):
        params["doc"] = result["doc"]
    if result.get("warning"):
        params["warning"] = result["warning"]
    return RedirectResponse(
        f"/kependudukan/{slug}?" + "&".join(
            f"{k}={_enc(v)}" for k, v in params.items()), status_code=303)


def _enc(v) -> str:
    return quote(str(v))


def _r(row, field, default="-"):
    """Resident field or fallback when the resident is unknown (manual entry)."""
    v = row[field] if row is not None else None
    return v if v not in (None, "") else default


def _iso_or_none(value: str) -> str:
    """ISO date or '' — keeps junk ('32/13/9999', 'not-a-date') out of the
    stored tanggal_lahir so date widgets and docx dates stay valid."""
    try:
        date.fromisoformat(value)
        return value
    except (ValueError, TypeError):
        return ""


# ------------------------------------------------------------------ pipeline

def _submit_datang(conn, data: dict, tanggal: str, resident) -> dict:
    if not data.get("nik"):
        return {"message": "NIK wajib diisi untuk data datang."}
    payload = {
        "no_kk": data.get("no_kk", ""), "nama": data.get("nama", ""),
        "nik": data["nik"], "alamat": data.get("alamat", ""),
        "jenis_kelamin": data.get("jenis_kelamin", ""),
        "tempat_lahir": data.get("tempat_lahir", ""),
        "tanggal_lahir": _iso_or_none(data.get("tanggal_lahir", "")),
        "posyandu": data.get("posyandu", ""),
        "kategori_umur": data.get("kategori_umur", ""),
    }
    message = "Data datang tersimpan."
    if resident:
        upd = {k: v for k, v in (
            ("no_kk", payload["no_kk"]), ("nama", payload["nama"]),
            ("alamat_rt", payload["alamat"]), ("jenis_kelamin", payload["jenis_kelamin"]),
            ("tempat_lahir", payload["tempat_lahir"]),
            ("tanggal_lahir", payload["tanggal_lahir"])) if v}
        db.update_resident(conn, resident["nik"], upd)
        message = f"NIK sudah ada — data {resident['nama']} diperbarui (bukan penduduk baru)."
        sub_id = db.insert_submission(conn, "datang", tanggal, payload["nik"], payload)
        ok = excelio.try_write("master", "upsert_resident",
                               {"nik": payload["nik"], "data": upd}, conn)
        db.add_audit(conn, payload["nik"], "datang-update", "", "update", sub_id)
        if not ok:
            return {"message": message, "warning": "Excel sedang terkunci — masuk antrean sync."}
        return {"message": message}

    inserted = db.insert_resident(conn, {**payload, "status": "AKTIF"}) is not None
    if not inserted:
        # concurrent first-submit of the same NIK won by another thread:
        # update instead of appending a second logbook row
        upd = {k: v for k, v in (
            ("no_kk", payload["no_kk"]), ("nama", payload["nama"]),
            ("alamat_rt", payload["alamat"]), ("jenis_kelamin", payload["jenis_kelamin"]),
            ("tempat_lahir", payload["tempat_lahir"]),
            ("tanggal_lahir", payload["tanggal_lahir"])) if v}
        db.update_resident(conn, data["nik"], upd)
        message = f"NIK sudah ada — data diperbarui (bukan penduduk baru)."
        sub_id = db.insert_submission(conn, "datang", tanggal, payload["nik"], payload)
        ok = excelio.try_write("master", "upsert_resident",
                               {"nik": payload["nik"], "data": upd}, conn)
        db.add_audit(conn, payload["nik"], "datang-update", "", "update", sub_id)
        if not ok:
            return {"message": message, "warning": "Excel sedang terkunci — masuk antrean sync."}
        return {"message": message}
    sub_id = db.insert_submission(conn, "datang", tanggal, payload["nik"], payload)
    ok1 = excelio.try_write("master", "upsert_resident",
                            {"nik": payload["nik"], "data": payload}, conn)
    ok2 = excelio.try_write("datang", "append",
                            {"row": [tanggal, payload["no_kk"], payload["nik"],
                                     payload["alamat"]]}, conn)
    warning = None
    if not (ok1 and ok2):
        warning = "Excel sedang terkunci — masuk antrean sync."
    return {"message": message, "warning": warning}


def _submit_pindah(conn, data: dict, tanggal: str, resident) -> dict:
    if not data.get("nik"):
        return {"message": "NIK wajib diisi untuk data pindah."}
    # unknown NIK: register the pemohon so the letter, logbook and master
    # all carry a real identity (same as _submit_suk)
    if resident is None:
        new_res = {
            "nik": data["nik"], "nama": data.get("nama", ""),
            "no_kk": data.get("no_kk", ""), "source_sheet": "FORM",
        }
        db.insert_resident(conn, new_res)
        excelio.try_write("master", "upsert_resident",
                          {"nik": data["nik"], "data": new_res}, conn)
        resident = db.resident_by_nik(conn, data["nik"])
    daftar = []
    for i in (1, 2, 3):
        n, m, s = data.get(f"anggota_nik_{i}"), data.get(f"anggota_nama_{i}"), \
            data.get(f"anggota_shdk_{i}")
        if n or m:
            daftar.append({"nik": n or "", "nama": m or "", "shdk": s or ""})
    payload = {
        "no_kk": data.get("no_kk", ""), "nama": data.get("nama", ""), "nik": data["nik"],
        "jenis_permohonan": data.get("jenis_permohonan", ""),
        "alamat_asal": data.get("alamat_asal", ""),
        "klasifikasi": data.get("klasifikasi", ""),
        "alamat_pindah": data.get("alamat_pindah", ""),
        "alasan": data.get("alasan", ""),
        "jenis_kepindahan": data.get("jenis_kepindahan", ""),
        "status_anggota": data.get("status_anggota", ""),
        "daftar_anggota": daftar,
        "tanggal_pindah": data.get("tanggal_pindah", ""),
        "tandai_pindah": bool(data.get("tandai_pindah")),
    }
    sub_id = db.insert_submission(conn, "pindah", tanggal, payload["nik"], payload)
    message = "Data pindah tersimpan."
    warning = None
    ok2 = excelio.try_write("pindah", "append",
                            {"row": [tanggal, payload["no_kk"], payload["nik"],
                                     payload["alamat_pindah"]]}, conn)
    if payload["tandai_pindah"] and resident:
        if resident["status"] != "PINDAH":   # skip no-op re-mark
            db.update_resident(conn, resident["nik"], {"status": "PINDAH"})
            ok1 = excelio.try_write("master", "update_master_cell",
                                    {"nik": resident["nik"], "field": "status",
                                     "value": "PINDAH"}, conn)
            db.add_audit(conn, resident["nik"], "status", resident["status"],
                         "PINDAH", sub_id)
        else:
            ok1 = True
        if not (ok1 and ok2):
            warning = "Excel sedang terkunci — masuk antrean sync."
    elif not ok2:
        warning = "Excel sedang terkunci — masuk antrean sync."
    fname, path = docs.render_pindah(conn, db.get_submission(conn, sub_id), resident)
    db.set_submission_doc(conn, sub_id, fname)
    return {"message": message, "warning": warning, "doc": fname}


def _submit_perubahan(conn, data: dict, tanggal: str, resident) -> dict:
    if not data.get("nik"):
        return {"message": "NIK wajib diisi untuk perubahan data."}
    fields = {
        "pendidikan": ("pendidikan_terakhir", data.get("pendidikan_menjadi", "")),
        "pekerjaan": ("pekerjaan", data.get("pekerjaan_menjadi", "")),
        "agama": ("agama", data.get("agama_menjadi", "")),
        "rt": ("rt", data.get("rt", "")),
        "rw": ("rw", data.get("rw", "")),
        "no_kk": ("no_kk", data.get("no_kk", "")),
        "alamat_rt": ("alamat_rt", data.get("alamat", "")),
    }
    payload = {
        "nik": data["nik"], "nama": data.get("nama", ""),
        "pendidikan_semula": data.get("pendidikan_semula", ""),
        "pendidikan_menjadi": data.get("pendidikan_menjadi", ""),
        "pekerjaan_semula": data.get("pekerjaan_semula", ""),
        "pekerjaan_menjadi": data.get("pekerjaan_menjadi", ""),
        "agama_semula": data.get("agama_semula", ""),
        "agama_menjadi": data.get("agama_menjadi", ""),
        "rt": data.get("rt", ""), "rw": data.get("rw", ""),
        "no_kk": data.get("no_kk", ""), "alamat": data.get("alamat", ""),
        "keterangan": data.get("keterangan", ""),
        "dasar_perubahan": data.get("dasar_perubahan", ""),
    }
    sub_id = db.insert_submission(conn, "perubahan_data", tanggal, data["nik"], payload)
    changed = []
    cells = []
    if resident:
        for field, (_label, new) in fields.items():
            old = resident[field]
            if new and new != old:
                db.update_resident(conn, resident["nik"], {field: new})
                db.add_audit(conn, resident["nik"], field, old, new, sub_id)
                cells.append((resident["nik"], field, new))
                changed.append(field)
    warning = None
    if cells:
        # one workbook load/save for all field changes (~6 s each otherwise)
        ok = excelio.try_write_cells(cells, conn)
        if not ok:
            warning = "Excel sedang terkunci — masuk antrean sync."
    message = ("Perubahan data tersimpan: " + ", ".join(changed) + ".") if changed \
        else "Perubahan data tersimpan (tidak ada field yang berubah)."
    fname, path = docs.render_perubahan(conn, db.get_submission(conn, sub_id), resident)
    db.set_submission_doc(conn, sub_id, fname)
    return {"message": message, "warning": warning, "doc": fname}


def _submit_suk(conn, data: dict, tanggal: str, resident,
                print: bool = False) -> dict:
    nik = data.get("nik", "")
    if not nik:
        return {"message": "NIK wajib diisi untuk surat keterangan."}
    # unknown NIK: register the pemohon as a resident so the letter,
    # logbook and master all carry a real identity
    if resident is None and nik:
        new_res = {
            "nik": nik, "nama": data.get("nama", ""),
            "rt": data.get("rt", ""), "rw": data.get("rw", ""),
            "no_kk": "", "source_sheet": "FORM",
        }
        db.insert_resident(conn, new_res)
        excelio.try_write("master", "upsert_resident",
                          {"nik": nik, "data": new_res}, conn)
        resident = db.resident_by_nik(conn, nik)
    payload = {
        "nik": nik, "nama": data.get("nama", ""),
        "rt": data.get("rt", ""), "rw": data.get("rw", ""),
        "keperluan": data.get("keperluan", ""),
        "berlaku_mulai": data.get("berlaku_mulai", ""),
        "keterangan_lain": data.get("keterangan_lain", ""),
    }
    sub_id = db.insert_submission(conn, "suk", tanggal, nik, payload)
    message = "Surat Keterangan tersimpan."
    warning = None
    ok = excelio.try_write("suk", "append",
                           {"row": [tanggal, payload["nik"], payload["nama"],
                                    f"{payload['rt'] or '-'}/{payload['rw'] or '-'}",
                                    payload["keperluan"]]}, conn)
    if not ok:
        warning = "Excel sedang terkunci — masuk antrean sync."
    fname, path = docs.render_skum(conn, db.get_submission(conn, sub_id), resident)
    db.set_submission_doc(conn, sub_id, fname)
    return {"message": message, "warning": warning, "doc": fname,
            "sub_id": sub_id, "print_doc": fname if print else None}


# ------------------------------------------------------------------ data penduduk

@app.get("/data-penduduk", response_class=HTMLResponse)
def data_penduduk(request: Request, q: str = "", page: int = 1, per_page: int = 0,
                  vw: int = 0):
    if per_page not in (0, 20, 50, 100):
        per_page = 0
    # mobile gets fewer cards per page (stacked cards are tall); desktop 50.
    # The browser tells the app its viewport width via the ?vw= param that
    # app.js appends on load — a header sniff can't see it server-side.
    if per_page == 0:
        per_page = 20 if 0 < vw <= 600 else 50
    conn = db.connect()
    try:
        _, total = db.list_residents(conn, q, 1, per_page)  # count first
        pages = max(1, -(-total // per_page))
        page = min(max(1, page), pages)
        rows, total = db.list_residents(conn, q, page, per_page)
        last_import = db.get_setting(conn, "last_import") or "—"
    finally:
        conn.close()
    return TEMPLATES.TemplateResponse(
        request,
        "data_penduduk.html",
        ctx(request, "data", q=q, rows=rows, total=total, page=page,
            pages=pages, per_page=per_page, last_import=last_import,
            vw=vw if per_page == 20 and vw else 0),
    )


@app.post("/data-penduduk/reimport")
def reimport():
    summary = excelio.import_master(wipe=True)
    msg = (f"Re-import selesai: {summary['imported']} penduduk dimuat, "
           f"{summary['duplicated']} duplikat dilewati, {summary['skipped']} baris kosong.")
    return RedirectResponse(f"/data-penduduk?msg={_enc(msg)}", status_code=303)


@app.post("/data-penduduk/export")
def export_master():
    try:
        msg = excelio.export_master()
    except PermissionError:
        msg = "Gagal export — file master masih terbuka di Excel."
    return RedirectResponse(f"/data-penduduk?msg={_enc(msg)}", status_code=303)


@app.get("/data-penduduk/{nik}", response_class=HTMLResponse)
def edit_penduduk(request: Request, nik: str):
    conn = db.connect()
    try:
        resident = db.resident_by_nik(conn, nik)
        if resident is None:
            return RedirectResponse("/data-penduduk", status_code=303)
        audit = db.list_audit_for(conn, nik, limit=50)
    finally:
        conn.close()
    return TEMPLATES.TemplateResponse(
        request,
        "edit_penduduk.html",
        ctx(request, "data", resident=dict(resident), audit=audit),
    )


@app.post("/data-penduduk/{nik}")
async def save_penduduk(nik: str, request: Request):
    form = await request.form()
    data = {k: (v.strip() if isinstance(v, str) else v) for k, v in form.items()}
    conn = db.connect()
    try:
        resident = db.resident_by_nik(conn, nik)
        if resident is None:
            return RedirectResponse("/data-penduduk", status_code=303)
        editable = ("no_kk", "nama", "jenis_kelamin", "tempat_lahir", "tanggal_lahir",
                    "agama", "pendidikan", "kb", "bpjs", "pekerjaan", "status_kawin",
                    "rt", "rw", "status", "alamat_rt")
        upd = {f: data.get(f, "") for f in editable if f in data}
        if "tanggal_lahir" in upd:
            upd["tanggal_lahir"] = _iso_or_none(upd["tanggal_lahir"])
        changed = []
        cells = []
        for f, v in upd.items():
            old = resident[f]
            if (v or "") != (old or ""):   # None and "" are the same empty value
                db.add_audit(conn, nik, f, old, v, None)
                changed.append(f)
                cells.append((nik, f, v))
        db.update_resident(conn, nik, upd)
        conn.commit()
        warning = None
        if cells:
            # xlsx write blocks for seconds — keep it off the event loop;
            # non-PermissionError must not 500 the save (DB already committed)
            try:
                ok = await run_in_threadpool(excelio.try_write_cells, cells, conn)
            except Exception as exc:
                ok = False
                warning = f"Gagal sinkron Excel ({type(exc).__name__})."
            if not ok and warning is None:
                warning = "Excel sedang terkunci — masuk antrean sync."
        msg = f"Data penduduk disimpan ({len(changed)} field berubah)." if changed \
            else "Data penduduk disimpan (tidak ada perubahan)."
    finally:
        conn.close()
    params = {"msg": msg}
    if warning:
        params["warning"] = warning
    return RedirectResponse(
        f"/data-penduduk/{nik}?" + "&".join(f"{k}={_enc(v)}" for k, v in params.items()),
        status_code=303)



# ------------------------------------------------------------------ arsip

@app.get("/arsip", response_class=HTMLResponse)
def arsip(request: Request, q: str = "", sort: str = "tanggal"):
    if sort not in ("tanggal", "nama"):
        sort = "tanggal"
    conn = db.connect()
    try:
        rows = db.list_suk_archive(conn, q, sort, limit=200)
        missing = {r["doc_filename"] for r in rows
                   if r["doc_filename"]
                   and not (docs.GENERATED_DIR / r["doc_filename"]).is_file()}
        out = []
        for r in rows:
            d = dict(r)
            d["payload"] = json.loads(r["payload_json"])
            # RT display: resident join first, then the form payload
            rt = r["rt"] or d["payload"].get("rt")
            rw = d["payload"].get("rw")
            if rt and rw:
                rt = f"{rt}/{rw}"
            d["rt_display"] = rt or "—"
            out.append(d)
    finally:
        conn.close()
    return TEMPLATES.TemplateResponse(
        request,
        "arsip.html",
        ctx(request, "arsip", q=q, sort=sort, rows=out,
            missing_docs=missing),
    )


@app.get("/arsip/cetak/{sub_id}", response_class=HTMLResponse)
def arsip_cetak(request: Request, sub_id: int):
    conn = db.connect()
    try:
        sub = db.get_submission(conn, sub_id)
        if sub is None or sub["kategori"] != "suk":
            return RedirectResponse("/arsip", status_code=303)
        resident = db.resident_by_nik(conn, sub["nik"]) if sub["nik"] else None
        ordinal, nomor, mapping = docs.skum_mapping(conn, sub, resident)
    finally:
        conn.close()
    return TEMPLATES.TemplateResponse(
        request,
        "arsip_cetak.html",
        ctx(request, "arsip", sub=dict(sub), mapping=mapping, nomor=nomor),
    )


@app.post("/arsip/backups")
def arsip_backup():
    """One-click full .sql text dump via iterdump; temp file unlinked after send."""
    try:
        conn = db.connect()
        tmp = tempfile.NamedTemporaryFile(
            mode="w", suffix=".sql", delete=False,
            prefix="desa-masaran-backup-", encoding="utf-8")
        try:
            with tmp:
                for line in conn.iterdump():
                    tmp.write(line + "\n")
        finally:
            conn.close()
    except sqlite3.Error:
        return RedirectResponse("/arsip?msg=" + _enc("Gagal membuat backup."),
                                status_code=303)
    return FileResponse(
        tmp.name,
        filename=f"desa-masaran-backup-{date.today().isoformat()}.sql",
        media_type="text/sql",
        background=BackgroundTask(os.unlink, tmp.name),
    )

# ------------------------------------------------------------------ downloads

@app.get("/unduh/{filename}")
def unduh(filename: str):
    if "\x00" in filename:
        return HTMLResponse("Dokumen tidak ditemukan.", status_code=404)
    path = (docs.GENERATED_DIR / filename).resolve()
    gen = docs.GENERATED_DIR.resolve()
    if path.parent != gen or not path.is_file():
        return HTMLResponse("Dokumen tidak ditemukan.", status_code=404)
    return FileResponse(path, filename=path.name,
                        media_type="application/vnd.openxmlformats-officedocument."
                                   "wordprocessingml.document")