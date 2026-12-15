# Desa Masaran — Kependudukan

Aplikasi pencatatan data kependudukan Desa Masaran (datang, pindah, perubahan
data, surat keterangan umum) dengan SQLite sebagai sumber kebenaran dan file
Excel master yang selalu tersinkron.

## Menjalankan

```bash
./install.sh        # atau ./update.sh — sama saja
```

Script-nya: install dulu yang belum ada (Docker engine, compose plugin,
curl), tanya password admin (Enter = `desa`, disimpan ke `.env`),
build image, start container, tunggu sampai siap. Flag: `--password PASS`
untuk tanpa prompt, `--clean` untuk hapus volume dulu (destruktif).

Atau manual: `docker compose up -d --build`.

Lalu buka `http://localhost:8000`. Login pertama: `admin` / `desa`
(atau `ADMIN_PASSWORD` yang kamu set).

### Import data pertama kali (wajib)

Data penduduk **tidak ikut di repo/image** — informasi terbatas. Setelah
container jalan:

1. Salin `DATA PENDUDUK DESA MASARAN.xlsx` ke folder `data/`
   (di dalam container: `/app/data`, yaitu volume `kependudukan-data`).
   Cepat: `docker compose cp "DATA PENDUDUK DESA MASARAN.xlsx" web:/app/data/`
2. Buka **Data Penduduk** → klik **Re-import master**.

Sebelum diimpor, halaman beranda menampilkan banner "Master Excel belum
diimpor" dan sidebar menampilkan status yang sama. Form tetap bisa dipakai
(data masuk SQLite + antrean), tapi sinkron Excel menunggu file master.

> **Catatan build (DNS di dalam buildkit):** image ini perlu `apt-get`
> (python3/make/g++ untuk native better-sqlite3). Pada beberapa host,
> buildkit default tidak bisa resolve DNS saat `RUN apt-get`. Jika build
> gagal dengan `Temporary failure resolving 'deb.debian.org'`, buat builder
> berjejaring host sekali saja:
>
> ```bash
> docker buildx create --name hostnet --driver docker-container --driver-opt network=host --use
> docker compose up -d --build
> ```

### Environment

| Variabel | Default | Fungsi |
|---|---|---|
| `ADMIN_PASSWORD` | `desa` | Kata sandi user `admin` saat seeding pertama |
| `SESSION_SECRET` | `change-me` | Rahasia HMAC cookie sesi — ganti di produksi |

Ganti `ADMIN_PASSWORD` setelah start pertama tidak otomatis mengubah sandi —
hapus baris user di volume (atau hapus volume) lalu start ulang.

## Update setelah tambah fitur

Dari root proyek:

```bash
docker compose up -d --build
```

Itu saja — rebuild image, recreate container, data volume tetap aman.

| Layer | Perilaku saat update |
|---|---|
| Code (`.next`, `src`) | Diganti oleh image baru |
| Named volume `kependudukan-data` | **Tetap ada** — SQLite db, backups, generated DOCX, edit logbook selamat |
| Seed data (`data/templates/`) | Hanya di-copy saat **start pertama** (ketika `desa_masaran.db` belum ada). Master xlsx & logbook tidak dibake di image — lihat *Import data pertama kali* di atas |

### Jebakan per jenis fitur

- **Kolom/tabel baru** → edit `SCHEMA` di `src/lib/db.ts`. Diterapkan dengan
  `CREATE TABLE IF NOT EXISTS`, jadi idempoten tapi **tidak menambah kolom ke
  tabel yang sudah ada**. Untuk ubah kolom di volume live perlu migrasi
  (`ALTER TABLE ... ADD COLUMN` dengan pengecekan) atau one-off:
  `docker compose exec web node -e "..."`.
- **Env var baru** → tambah di `docker-compose.yml` `environment:` (dan `.env`
  kalau pakai secret).
- **Dependency npm baru** → `npm install` lokal dulu supaya
  `package-lock.json` update, lalu Docker build ikut (`npm ci` di build stage).
- **Route/halaman baru** → tidak perlu apa-apa; Next.js build ke image.

### Verifikasi cepat setelah update

```bash
docker compose ps                          # web harus "Up"
curl -s -o /dev/null -w "%{http_code}\n" localhost:8000/login   # expect 200
docker compose logs web --tail 5           # expect "[kependudukan] registered: schema ok, admin seeded"
```

### Kalau butuh mulai bersih

```bash
docker compose down -v    # -v hapus volume kependudukan-data (termasuk backups!)
docker compose up -d --build
```

`-v` destruktif — hapus db live dan semua backup. Hanya lakukan kalau memang
mau re-seed dari `data/` di repo.

## Data & backup

- `data/` di container adalah satu named volume (`kependudukan-data`).
  Isinya di-seed dari `data-seed` (copy beku dari repo) saat start pertama,
  lalu hidup terus — upgrade image tidak menghapus data.
- Backup `.sql` otomatis setiap 48 jam ke `data/backups/`, 10 file terbaru
  disimpan. Manual: tombol **Backup database** di halaman Arsip.
- Lihat backup: `docker compose exec web ls /app/data/backups`.

## Struktur

- `src/lib/` — db (SQLite), excel (master + logbook), docx (surat), auth,
  backup, pipeline submission.
- `src/app/` — halaman App Router (Beranda, Kependudukan, Arsip, Data
  Penduduk, login).
- `SURAT KETERANGAN 2027/` — pohon data asli (referensi dev); app Docker
  hanya membaca/menulis `data/`.
- `SURAT KETERANGAN 2027/KEPENDUDUKAN/KEPENDUDUKAN/` — app Python lama,
  tetap ada sebagai referensi; tidak dipakai saat jalan via Docker.

## Development tanpa Docker

```bash
npm install
npm run dev
```

Butuh `data/desa_masaran.db` + file xlsx di `data/` (sudah ada di repo).