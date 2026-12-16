import Link from "next/link";
import { requireUser, requireAdmin } from "@/lib/auth";
import * as db from "@/lib/db";
import * as ex from "@/lib/excel";
import { enc, cleanId } from "@/lib/pipeline";
import { Flash } from "../layout";
import { ConfirmForm } from "./confirm-form";

export const dynamic = "force-dynamic";

export default async function DataPendudukPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; per_page?: string; vw?: string; msg?: string; ok?: string; warning?: string; doc?: string }>;
}) {
  const user = await requireUser();
  if (!user) return null;
  const adminUser = await requireAdmin();
  const sp = await searchParams;
  const q = sp["q"] ?? "";
  let page = Number(sp["page"] ?? 1);
  let perPage = Number(sp["per_page"] ?? 0);
  const vw = Number(sp["vw"] ?? 0);
  if (![0, 20, 50, 100].includes(perPage)) perPage = 0;
  if (perPage === 0) perPage = vw > 0 && vw <= 600 ? 20 : 50;

  const { rows, total } = db.listResidents(q, 1, perPage);
  const pages = Math.max(1, Math.ceil(total / perPage));
  page = Math.min(Math.max(1, page), pages);
  const list = db.listResidents(q, page, perPage);
  const lastImport = db.getSetting("last_import") ?? "—";
  const pending = db.pendingCount();
  const noMaster = ex.masterMissing();

  return (
    <>
      <Flash msg={sp["msg"]} ok={sp["ok"]} warning={sp["warning"]} doc={sp["doc"]} />
      <header className="page-head">
        <p className="eyebrow">Master</p>
        <h1>Data Penduduk</h1>
        <p className="lede">{total} penduduk terdaftar. Klik baris untuk mengedit.</p>
        <p className="lede-note">Re-import terakhir: {lastImport}.</p>
      </header>

      {noMaster && (
        <div className="banner-pending" role="status">
          <strong>Master Excel belum ada.</strong>{" "}
          Upload file <code>DATA PENDUDUK DESA MASARAN.xlsx</code> lewat tombol{" "}
          <strong>Import file</strong> di bawah (atau backup <code>.sql</code>), lalu datanya dimuat.
        </div>
      )}

      {pending > 0 && (
        <div className="banner-pending" role="status">
          <strong>{pending} perubahan menunggu sinkron ke Excel.</strong>
          <form method="post" action="/api/sync/retry" className="inline-form">
            <button className="btn btn-sm btn-primary" type="submit">Coba sinkron lagi</button>
          </form>
        </div>
      )}

      <div className="toolbar">
        <form method="get" className="search-form" role="search">
          <label htmlFor="q" className="visually-hidden">Cari NIK atau nama</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Cari NIK atau nama…" />
          <button className="btn" type="submit">Cari</button>
        </form>
        <div className="toolbar-actions">
          <ConfirmForm
            action="/data-penduduk/reimport"
            message="Re-import menghapus semua data residents dari SQLite dan memuat ulang dari Excel master. Lanjutkan?"
          >
            <button className="btn" type="submit">Re-import master</button>
          </ConfirmForm>
          <form method="post" action="/data-penduduk/export" className="inline-form">
            <button className="btn" type="submit">Export master Excel</button>
          </form>
          {adminUser && (
            <ConfirmForm
              action="/data-penduduk/import"
              message="Import file mengganti semua data saat ini dengan isi file (Excel master atau backup database). Lanjutkan?"
            >
              <label className="btn file-btn">
                Import file
                <input type="file" name="backup" accept=".xlsx,.sql" required />
              </label>
            </ConfirmForm>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>NIK</th><th>Nama</th><th>KK · RT · Status</th><th></th></tr>
          </thead>
          <tbody>
            {list.rows.length ? list.rows.map((r) => (
              <tr key={r["nik"] as string}>
                <td className="card-head" data-label="Nama">{cleanId(r["nama"])}</td>
                <td data-label="NIK" className="mono">{cleanId(r["nik"])}</td>
                <td data-label="Meta" className="cell-meta">
                  No. KK {cleanId(r["no_kk"]) || "—"} · RT {String(r["alamat_rt"] || "—")}
                  <span className="cell-badge">
                    {r["status"] === "PINDAH"
                      ? <span className="badge badge-warn">PINDAH</span>
                      : <span className="badge badge-ok">AKTIF</span>}
                  </span>
                </td>
                <td data-label="Aksi"><Link className="btn btn-sm" href={`/data-penduduk/${r["nik"]}`}>Edit</Link></td>
              </tr>
            )) : (
              <tr><td colSpan={4} className="muted">Belum ada data — jalankan Re-import master.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav className="pager" aria-label="Halaman">
          {page > 1 && (
            <Link className="btn btn-sm" href={`/data-penduduk?q=${enc(q)}&page=${page - 1}${vw && perPage === 20 ? `&vw=${vw}` : ""}`}>← Sebelumnya</Link>
          )}
          <span className="pager-info">Halaman {page} dari {pages}</span>
          {page < pages && (
            <Link className="btn btn-sm" href={`/data-penduduk?q=${enc(q)}&page=${page + 1}${vw && perPage === 20 ? `&vw=${vw}` : ""}`}>Berikutnya →</Link>
          )}
        </nav>
      )}
    </>
  );
}