# Desa Masaran — Kependudukan

Internal web app for daily resident data entry (Datang, Pindah, Perubahan Data,
Surat Keterangan Umum). Master Excel <-> SQLite -> Excel sync + DOCX letters.

## Setup (Windows)

```bat
cd KEPENDUDUKAN
py -3.12 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## Start

```bat
python run.py        :: http://127.0.0.1:8000  (localhost)
python run.py --lan  :: http://<ip-komputer>:8000  (LAN)
```

First visit: click **Re-import** on Data Penduduk (or it auto-imports on first
page load) to load `DATA PENDUDUK DESA MASARAN.xlsx` into `desa_masaran.db`.

## Layout

- `app/main.py` — FastAPI routes
- `app/db.py` — SQLite schema + queries (`desa_masaran.db`, WAL mode)
- `app/excelio.py` — master import/export, logbook append, pending-sync queue
- `app/docs.py` — DOCX template fill (`app/templates/*.docx` -> `app/generated/`)
- `app/static/app.css`, `app/static/app.js` — UI
- `.venv/` — local virtualenv (safe to delete; recreate above)

Data files (master xlsx, logbooks, PDF/RTF templates) stay in the parent folder
`SURAT KETERANGAN 2027/KEPENDUDUKAN/`; the app reads/writes them in place and
keeps `.bak` copies before every write.