# PRODUCT.md

## What it is
Internal web app for Desa Masaran (Kec. Masaran, Kab. Sragen; IG `@desa_masaran_sragen`)
staff to do daily kependudukan data entry: Datang (new arrivals), Pindah (moves),
Perubahan Data (element changes), and Surat Keterangan Umum (SKUM letters).

## Audience & task
Village office staff on a Windows PC over localhost/LAN browser. No auth.
Task: fetch a resident by NIK/Nama, fill a category form, persist to SQLite,
keep the master Excel + category logbook Excel aligned, download filled documents.

## Supplied facts (closed set)
- Master workbook `DATA PENDUDUK DESA MASARAN.xlsx`: 12 sheets; `DATA BASE PUSKESMAS`
  is the master (15 cols); 10 posyandu sheets add unseen NIKs; `(2)` sheet ignored.
- Logbooks: DATANG (`NO|TANGGAL|NOMOR KK|NIK|ALAMAT`), PINDAH (`…|ALAMAT PINDAH`),
  SKUM (`NO|TANGGAL|NIK|NAMA|RT|KEPERLUAN`); header row 5, data from row 6.
  PERUBAHAN DATA has **no logbook xlsx** — SQLite audit is the log.
- SUKET.rtf gives the SKUM letter: letterhead PEMERINTAH KABUPATEN SRAGEN /
  KECAMATAN: MASARAN / DESA/KELURAHAN: MASARAN, kode `33143 / 2008`,
  `Nomor: 500.6.51/285/03.2008/2026`, 10 numbered fields, signatures
  (`Tanda tangan pemegang` + `Camat MASARAN`) and `Kepala Desa MASARAN —
  YULIANTO PUJI RAHARJO`.
- F-1.03 (Pindah) and F-1.06 (Perubahan) are flat Word-exported PDFs — no form
  fields; docx mirrors reproduce their layout, PDFs flagged in UI.
- DATANG has no template file — no document download for Datang.

## Capability claims allowed in UI
Import master -> SQLite; sub-second NIK/Nama search (limit 20); per-category
forms with auto-fill; submissions persisted first, Excel sync second with
`.bak` + pending queue + Retry Sync; DOCX documents for SKUM/Pindah/Perubahan
with re-download from Riwayat; editable resident records + Re-import/Export Master.

## Constraints & non-goals
- Workspace restricted to `KEPENDUDUKAN/` (code, db, generated docs) + the
  pre-existing data files it reads/writes.
- Very light: system fonts, no icon libs, no animation lib, inline SVG only,
  static payload < ~50 KB; SQLite WAL, one connection per request.
- No auth, no dark mode, no npm build.

## Missing facts (visible placeholders)
- Village bio/address/service-hours block — user-paste placeholder on Beranda.

## Working assumptions
- Nomor surat = `500.6.51/<seq>/<MM.YYYY>` with per-year sequence from `settings.surat_seq`.
- "Datang" with existing NIK updates instead of duplicating (noted in response).
- Re-import wipes residents and reloads (confirm dialog).