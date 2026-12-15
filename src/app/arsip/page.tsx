import Link from "next/link";
import { requireUser } from "@/lib/auth";
import * as db from "@/lib/db";
import { enc } from "@/lib/pipeline";
import { Flash } from "../layout";
import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");

export default async function ArsipPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; sort?: string; msg?: string; ok?: string; warning?: string; doc?: string }>;
}) {
  const user = await requireUser();
  if (!user) return null;
  const sp = await searchParams;
  const q = sp["q"] ?? "";
  let sort = sp["sort"] ?? "tanggal";
  if (!["tanggal", "nama"].includes(sort)) sort = "tanggal";

  const rows = db.listSukArchive(q, sort, 200);
  const missingDocs = new Set<string>();
  type ArsipRow = Record<string, unknown> & { payload: Record<string, unknown>; rt_display: string };
  const out: ArsipRow[] = rows.map((r) => {
    const payload = JSON.parse(r["payload_json"] as string) as Record<string, unknown>;
    let rt = (r["rt"] as string | null) || (payload["rt"] as string | undefined);
    const rw = payload["rw"] as string | undefined;
    if (rt && rw) rt = `${rt}/${rw}`;
    const doc = r["doc_filename"] as string | null;
    if (doc && !fs.existsSync(path.join(GENERATED_DIR, doc))) missingDocs.add(doc);
    return { ...r, payload, rt_display: rt || "—" } as ArsipRow;
  });

  return (
    <>
      <Flash msg={sp["msg"]} ok={sp["ok"]} warning={sp["warning"]} doc={sp["doc"]} />
      <header className="page-head">
        <p className="eyebrow">Master</p>
        <h1>Arsip Surat Keterangan</h1>
        <p className="lede">{out.length} surat keterangan tersimpan — dicetak dari SQLite, tidak butuh file DOCX.</p>
      </header>

      <div className="toolbar">
        <form method="get" className="search-form" role="search">
          <label htmlFor="q" className="visually-hidden">Cari surat</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Cari nama, keperluan, atau NIK…" />
          <button className="btn" type="submit">Cari</button>
        </form>
        <div className="toolbar-actions">
          <div className="sort-links">
            <Link className={`btn btn-sm${sort === "tanggal" ? " btn-primary" : ""}`} href={`/arsip?sort=tanggal${q ? `&q=${enc(q)}` : ""}`}>Urut tanggal</Link>
            <Link className={`btn btn-sm${sort === "nama" ? " btn-primary" : ""}`} href={`/arsip?sort=nama${q ? `&q=${enc(q)}` : ""}`}>Urut nama</Link>
          </div>
          <form method="post" action="/arsip/backups" className="inline-form">
            <button className="btn" type="submit">Backup database</button>
          </form>
        </div>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>No.</th><th>Tanggal</th><th>Nama</th><th>RT</th><th>Keperluan</th><th>Dokumen</th></tr>
          </thead>
          <tbody>
            {out.length ? out.map((r) => (
              <tr key={r["id"] as number}>
                <td className="mono cell-no" data-label="No.">{r["nomor"] as number}</td>
                <td data-label="Tanggal">{r["tanggal"] as string}</td>
                <td className="card-head" data-label="Nama">
                  {(r["payload"] as Record<string, unknown>)["nama"] as string || (r["resident_nama"] as string) || "—"}
                </td>
                <td className="cell-rt" data-label="RT">{r["rt_display"] as string}</td>
                <td data-label="Keperluan">
                  {(r["payload"] as Record<string, unknown>)["keperluan"] as string || "—"}
                </td>
                <td data-label="Dokumen">
                  {r["doc_filename"] && !missingDocs.has(r["doc_filename"] as string) ? (
                    <Link className="btn btn-sm" href={`/unduh/${r["doc_filename"]}`} download>Unduh</Link>
                  ) : (
                    <span className="muted">File hilang</span>
                  )}
                  <Link className="btn btn-sm" href={`/arsip/cetak/${r["id"]}`}>Cetak</Link>
                </td>
              </tr>
            )) : (
              <tr><td colSpan={6} className="muted">Belum ada surat keterangan tersimpan.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}