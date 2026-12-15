# PRODUCT.md — Desa Masaran Kependudukan

Internal app for one village office (Kantor Desa Masaran, Kec. Masaran,
Kab. Sragen). Staff log resident events and print official letters.

## Audience

Village staff (perangkat desa), one office, low traffic. Desktop first,
phone usable. Indonesian-language UI, ported 1:1 from the existing
FastAPI app (`SURAT KETERANGAN 2027/KEPENDUDUKAN/KEPENDUDUKAN/`).

## Closed fact set (capabilities)

| Capability | Source |
|---|---|
| Datang: new/updated resident → SQLite + master xlsx + logbook DATANG | ported from Python app |
| Pindah: update resident + status marker in master | ported from Python app |
| Perubahan data: field edits, audit-logged | ported from Python app |
| Surat keterangan umum: letter with number `500.6.51/<ordinal>/<MM>.<YYYY>` | ported from Python app |
| SQLite is source of truth; master xlsx mirrored with `.bak` before every write | ported from Python app |
| Resident data is restricted: master xlsx + logbooks are NOT in the repo/image; the db comes into existence only after the operator copies the master Excel into `data/` and clicks Re-import master | user decision |
| Sync queue + retry when the xlsx is locked/open | ported from Python app |
| Login required for every visitor (welcome page when logged out) | user decision |
| Automatic full backups every 2 days into a named volume | user decision |
| Resident count is computed live from SQLite (5,357 master rows + new arrivals) | computed, not hardcoded |
| DOCX letters generated from templates into `data/generated/` | ported from Python app |

## Missing facts (must not appear in copy)

- Prices, metrics-as-claims, customers, testimonials, shipping terms.
- Village bio text — placeholder labelled "PLACEHOLDER — MENUNGGU TEKS
  DARI KANTOR DESA" until the office supplies it.
- No offline mode, no automation promises, no team limits — not supplied.

## Numbers shown on screen

All numeric tiles are computed live from SQLite at render time
(`db.counts()`), never hardcoded marketing figures.

The surat keterangan letter body has ten fixed fields, numbered 1–10 in the
printed form (source: user, from the original DOCX template). Each field is a
labelled row, not a metric tile:
- source: user — "10. Keterangan lain-lain*)" is the tenth printed field label.