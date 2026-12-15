import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import * as db from "@/lib/db";
import * as ex from "@/lib/excel";
import { Flash } from "./layout";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; ok?: string; warning?: string; doc?: string }>;
}) {
  const user = await requireUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const noMaster = ex.masterMissing();
  const counts = db.counts();
  const pending = Number(counts["pending_sync"] ?? 0);
  const subTotal =
    Number(counts["datang"] ?? 0) + Number(counts["pindah"] ?? 0) +
    Number(counts["perubahan_data"] ?? 0) + Number(counts["suk"] ?? 0);
  return (
    <>
      <Flash msg={sp["msg"]} ok={sp["ok"]} warning={sp["warning"]} doc={sp["doc"]} />
      <header className="page-head masthead">
        <p className="eyebrow">Desa Masaran · Kecamatan Masaran · Kabupaten Sragen</p>
        <h1 className="display">Pencatatan Kependudukan</h1>
        <p className="lede">Satu pintu untuk data datang, pindah, perubahan elemen, dan
          surat keterangan — SQLite di depan, Excel master di belakang.</p>
      </header>

      {noMaster && (
        <div className="banner-pending" role="status">
          <strong>Master Excel belum diimpor.</strong>{" "}
          Salin <code>DATA PENDUDUK DESA MASARAN.xlsx</code> ke folder <code>data/</code>,
          lalu buka <Link href="/data-penduduk">Data Penduduk</Link> dan klik
          <strong> Re-import master</strong>. Semua halaman lain menunggu import ini.
        </div>
      )}

      <section className="pipeline" aria-labelledby="pipeline-title">
        <h2 id="pipeline-title">Alur Data</h2>
        <p className="pipeline-note">Setiap submission masuk SQLite lebih dulu, lalu
          disinkronkan ke file Excel. Jika file sedang terbuka di Excel, masuk antrean.</p>
        <ol className="pipeline-steps">
          <li className="pipe-node">
            <span className="pipe-label">Formulir</span>
            <span className="pipe-value" data-count="sub-total">{subTotal}</span>
            <span className="pipe-sub">submission tersimpan</span>
          </li>
          <li className="pipe-arrow" aria-hidden="true">→</li>
          <li className="pipe-node">
            <span className="pipe-label">SQLite</span>
            <span className="pipe-value" data-count="residents">{String(counts["residents"])}</span>
            <span className="pipe-sub">penduduk terdaftar</span>
          </li>
          <li className="pipe-arrow" aria-hidden="true">→</li>
          <li className={`pipe-node${pending ? " is-pending" : ""}`}>
            <span className="pipe-label">Excel</span>
            <span className="pipe-value" data-count="pending">{pending}</span>
            <span className="pipe-sub">{pending ? "menunggu sync" : "tersinkron · .bak aktif"}</span>
          </li>
          <li className="pipe-arrow" aria-hidden="true">→</li>
          <li className="pipe-node">
            <span className="pipe-label">Surat</span>
            <span className="pipe-value" data-count="suk">{String(counts["suk"])}</span>
            <span className="pipe-sub">surat keterangan dibuat</span>
          </li>
        </ol>
      </section>

      <section className="stats" aria-label="Ringkasan">
        <div className="stat"><span className="stat-num">{String(counts["residents"])}</span><span className="stat-label">Penduduk</span></div>
        <div className="stat"><span className="stat-num">{String(counts["status_pindah"])}</span><span className="stat-label">Status Pindah</span></div>
        <div className="stat"><span className="stat-num">{String(counts["datang"])}</span><span className="stat-label">Datang</span></div>
        <div className="stat"><span className="stat-num">{String(counts["perubahan_data"])}</span><span className="stat-label">Perubahan Data</span></div>
        <div className="stat"><span className="stat-num">{String(counts["suk"])}</span><span className="stat-label">Surat Keterangan</span></div>
      </section>

      <section aria-labelledby="quick-title">
        <h2 id="quick-title">Input Harian</h2>
        <div className="quick-grid">
          <Link className="quick-card" href="/kependudukan/datang">
            <strong>Penduduk Datang</strong>
            <span>Penduduk baru atau pembaruan data — masuk logbook DATANG.</span>
          </Link>
          <Link className="quick-card" href="/kependudukan/pindah">
            <strong>Perpindahan (F-1.03)</strong>
            <span>Formulir pindah + penanda status di master.</span>
          </Link>
          <Link className="quick-card" href="/kependudukan/perubahan-data">
            <strong>Perubahan Data (F-1.06)</strong>
            <span>Pendidikan, pekerjaan, agama, RT/RW — tercatat di audit.</span>
          </Link>
          <Link className="quick-card" href="/kependudukan/surat-keterangan-umum">
            <strong>Surat Keterangan Umum</strong>
            <span>Letterhead+kop Desa, nomor surat otomatis, DOCX siap unduh.</span>
          </Link>
          <Link className="quick-card quick-wide" href="/data-penduduk">
            <strong>Data Penduduk</strong>
            <span>Cari, edit, re-import master, export Excel, dan antrean sync.</span>
          </Link>
        </div>
      </section>

      <section className="bio-placeholder" aria-labelledby="bio-title">
        <h2 id="bio-title">Tentang Desa</h2>
        <div className="bio-box">
          <p className="bio-tag">Placeholder — menunggu teks dari kantor desa</p>
          <p>Salam data, <em>@desa_masaran_sragen</em>. Blok ini tempatnya bio desa,
            alamat kantor, dan jam layanan setelah teksnya dikirim. Sementara ini,
            semua angka di halaman ini dihitung langsung dari SQLite.</p>
        </div>
      </section>
    </>
  );
}