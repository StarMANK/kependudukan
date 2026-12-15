# EVIDENCE.md

| Claim | Source | Status | Allowed wording |
| --- | --- | --- | --- |
| ~5,490 residents in `DATA BASE PUSKESMAS` | workbook inspection (5,491 rows incl. header) | verified | "≈5.500 penduduk" or live count from SQLite |
| Logbook header row 5, data from row 6 | DATANG/PINDAH/SKUM xlsx inspection | verified | append-after-last-data-row behavior |
| Master NIK/KK may carry `'` prefix or `*` suffix | workbook inspection | verified | import normalizes; UI need not mention |
| `DATA BASE PUSKESMAS (2)` is a stale subset | sheet names + row counts | verified | ignored on import |
| SUKET letterhead, kode desa, nomor format, 10 fields, signatures | SUKET.rtf text extraction | verified | docx mirror content |
| F-1.03 / F-1.06 have no form fields | PDF text extraction (flat layout) | verified | "template PDF tanpa field" flag |
| DATANG has no template | folder listing | verified | hide Datang download |
| Desa bio / address / service hours | user paste — not supplied | blocked | labeled placeholder on Beranda |
| Kepala Desa name YULIANTO PUJI RAHARJO | SUKET.rtf signature block | verified | docx signature block |
| Village code 33143/2008, nomor 500.6.51/285/03.2008/2026 | SUKET.rtf | verified | letterhead + nomor pattern `500.6.51/<seq>/<MM.YYYY>` |

No stock imagery, no customer metrics, no testimonials. Counts shown live from
SQLite (labeled as such). Demo/sample data: none — all data is real imported data.