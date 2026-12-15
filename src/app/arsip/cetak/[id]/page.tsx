import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import * as db from "@/lib/db";
import { skumMapping } from "@/lib/docx";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

export default async function ArsipCetakPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  if (!user) return null;
  const { id } = await params;
  const subId = Number(id);
  const sub = db.getSubmission(subId);
  if (!sub || sub["kategori"] !== "suk") redirect("/arsip");
  const resident = sub["nik"] ? db.residentByNik(sub["nik"] as string) : undefined;
  const { nomor, mapping } = skumMapping(sub, resident);

  return (
    <>
      <div className="print-actions">
        <a className="btn" href="/arsip">← Kembali</a>
        <PrintButton />
        {sub["doc_filename"] ? (
          <a className="btn" href={`/unduh/${sub["doc_filename"] as string}`}>Unduh DOCX</a>
        ) : null}
      </div>

      <div className="print-sheet">
        <div className="sheet-head">
          <p className="h1">PEMERINTAH KABUPATEN SRAGEN</p>
          <p className="h2">KECAMATAN : MASARAN</p>
          <p className="h2">DESA/KELURAHAN : MASARAN</p>
        </div>
        <div className="kode-row">
          <div className="k-cell">No. Kode Desa / Kelurahan :
            33143 / 2008</div>
          <div className="n-cell">KETERANGAN
            PENGANTAR
            Nomor : {nomor}</div>
        </div>

        <p className="opening">Yang bertanda tangan dibawah ini, menerangkan bahwa :</p>
        <ol className="fields">
          <li><span className="f-num">1.</span><span className="f-label">Nama</span><span>: {mapping["nama"] as string}</span></li>
          <li><span className="f-num">2.</span><span className="f-label">Tempat &amp; tanggal lahir</span><span>: {mapping["ttl"] as string}</span></li>
          <li><span className="f-num">3.</span><span className="f-label">Kewarganegaraan &amp; Agama</span><span>: {mapping["kewarganegaraan"] as string}</span></li>
          <li><span className="f-num">4.</span><span className="f-label">Pekerjaan</span><span>: {mapping["pekerjaan"] as string}</span></li>
          <li><span className="f-num">5.</span><span className="f-label">Tempat tinggal</span><span>: {(mapping["tempat_tinggal"] as string).split("\n").map((line, i) => <span key={i}>{line}{i < 3 && <br />}</span>)}</span></li>
          <li><span className="f-num">6.</span><span className="f-label">Surat bukti diri</span><span>: {(mapping["ktp_kk"] as string).split("\n").map((line, i) => <span key={i}>{line}{i < 1 && <br />}</span>)}</span></li>
          <li><span className="f-num">7.</span><span className="f-label">Status perkawinan</span><span>: {mapping["status_kawin"] as string}</span></li>
          <li><span className="f-num">8.</span><span className="f-label">Keperluan</span><span>: {mapping["keperluan"] as string}</span></li>
          <li><span className="f-num">9.</span><span className="f-label">Berlaku mulai</span><span>: {(mapping["berlaku"] as string) || "—"}</span></li>
          <li><span className="f-num">10.</span><span className="f-label">Keterangan lain-lain*)</span><span>: {mapping["keterangan_lain"] as string}</span></li>
        </ol>

        <p className="closing">Demikian untuk menjadikan maklum bagi yang berkepentingan.</p>

        <div className="sign-block">
          <div className="sign-col">
            <div>Nomor   : -</div>
            <div>Tanggal : -</div>
            <div className="sig-line">{mapping["nama"] as string}</div>
            <div>Tanda tangan pemegang</div>
          </div>
          <div className="sign-col">
            <div>{mapping["tempat_tanggal"] as string}, {mapping["tanggal"] as string}</div>
            <div>Kepala Desa MASARAN</div>
            <div className="sig-line">YULIANTO PUJI RAHARJO</div>
          </div>
        </div>

        <p className="foot-note">Catatan : *) Apabila ruangan ini tidak mencukupi, harap ditulis sebaliknya, dan dibubuhi stempel Desa/Kelurahan.</p>
      </div>
    </>
  );
}