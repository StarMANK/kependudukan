import Link from "next/link";
import { requireUser } from "@/lib/auth";
import * as db from "@/lib/db";
import { enc } from "@/lib/pipeline";
import { Flash } from "../layout";

export const dynamic = "force-dynamic";

export default async function KependudukanPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; msg?: string; ok?: string; warning?: string; doc?: string }>;
}) {
  const user = await requireUser();
  if (!user) return null;
  const sp = await searchParams;
  const { q = "" } = sp;
  let resident: db.ResidentRow | undefined;
  if (q) {
    resident = db.residentByNik(q);
    if (!resident) {
      const hits = db.searchResidents(q, 1);
      resident = hits[0] as db.ResidentRow | undefined;
    }
  }
  return (
    <>
      <Flash msg={sp["msg"]} ok={sp["ok"]} warning={sp["warning"]} doc={sp["doc"]} />
      <header className="page-head">
        <p className="eyebrow">Kependudukan</p>
        <h1>Aksi Kependudukan</h1>
        <p className="lede">Cari penduduk, lalu pilih aksi — surat keterangan, pindah, atau perubahan data.</p>
      </header>

      <div className="toolbar">
        <form method="get" className="search-form fetch-form" role="search" id="hub-search">
          <label htmlFor="q" className="visually-hidden">Cari penduduk</label>
          <div className="fetch-input">
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Cari NIK atau nama…"
              autoComplete="off"
              role="combobox"
              aria-expanded="false"
              aria-controls="resident-list"
            />
            <ul id="resident-list" className="resident-list" role="listbox" hidden />
          </div>
          <button className="btn" type="submit">Cari</button>
        </form>
      </div>

      {resident ? (
        <>
          <div className="picked" role="status">
            <strong>{resident["nama"] as string}</strong>
            <span>
              NIK {resident["nik"] as string}
              {resident["no_kk"] ? ` · KK ${resident["no_kk"] as string}` : ""}
            </span>
          </div>
          <form method="get" className="hub-prefill" aria-label="Isi otomatis dari database">
            <input type="hidden" name="nik" value={resident["nik"] as string} />
            <div className="grid2">
              <label>Nama
                <input name="nama" defaultValue={resident["nama"] as string} />
              </label>
              <label>NIK
                <input name="nik_view" defaultValue={resident["nik"] as string} readOnly />
              </label>
              <label>RT
                <input name="rt" defaultValue={(resident["rt"] as string) || ""} />
              </label>
              <label>RW
                <input name="rw" defaultValue={(resident["rw"] as string) || ""} />
              </label>
            </div>
            <p className="fetch-hint">Data di atas berasal dari database. Buka formulir aksi untuk melanjutkannya — isian ini ikut terbawa.</p>
          </form>
          <div className="hub-actions">
            <Link className="quick-card" href={`/kependudukan/surat-keterangan-umum?nik=${enc(resident["nik"])}`}>
              <strong>Buat Surat Keterangan</strong>
              <span>Letterhead+kop Desa, nomor surat otomatis, DOCX siap unduh.</span>
            </Link>
            <Link className="quick-card" href={`/kependudukan/pindah?nik=${enc(resident["nik"])}`}>
              <strong>Pindah (F-1.03)</strong>
              <span>Formulir pindah + penanda status di master.</span>
            </Link>
            <Link className="quick-card" href={`/kependudukan/perubahan-data?nik=${enc(resident["nik"])}`}>
              <strong>Perubahan Data (F-1.06)</strong>
              <span>Pendidikan, pekerjaan, agama, RT/RW — tercatat di audit.</span>
            </Link>
          </div>
        </>
      ) : q ? (
        <p className="lookup-miss" role="status">Penduduk “{q}” tidak ditemukan. Coba NIK atau nama lengkap.</p>
      ) : null}

      {!resident && (
        <section aria-labelledby="hub-datang-title">
          <h2 id="hub-datang-title">Penduduk Baru</h2>
          <div className="quick-grid">
            <Link className="quick-card" href={`/kependudukan/datang${q ? `?q=${enc(q)}` : ""}`}>
              <strong>Penduduk Datang</strong>
              <span>Penduduk baru atau pembaruan data — masuk logbook DATANG.</span>
            </Link>
          </div>
        </section>
      )}
    </>
  );
}