# Desa Masaran — Kependudukan

Aplikasi pencatatan data kependudukan Desa Masaran (datang, pindah, perubahan
data, surat keterangan umum) dengan SQLite sebagai sumber kebenaran dan file
Excel master yang selalu tersinkron.

## Menjalankan

```bash
docker compose up -d --build
```

Lalu buka `http://localhost:8000`. Login pertama: `admin` / `desa`
(atau `ADMIN_PASSWORD` yang kamu set).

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