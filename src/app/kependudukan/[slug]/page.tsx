import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import * as db from "@/lib/db";
import { KATEGORI_LABEL, KATEGORI_SLUG, enc, today, runPipeline } from "@/lib/pipeline";
import { fetchBar, riwayatSection } from "@/lib/partials";
import { Flash } from "../../layout";
import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");

function missingDocsFor(kategori: string): Set<string> {
  const rows = db.listSubmissions(kategori, 50);
  const missing = new Set<string>();
  for (const r of rows) {
    const f = r["doc_filename"] as string | null;
    if (f && !fs.existsSync(path.join(GENERATED_DIR, f))) missing.add(f);
  }
  return missing;
}

export default async function FormPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ nik?: string; q?: string; msg?: string; ok?: string; warning?: string; doc?: string }>;
}) {
  const user = await requireUser();
  if (!user) return null;
  const { slug } = await params;
  const kategori = KATEGORI_SLUG[slug];
  if (!kategori) redirect("/");
  const label = KATEGORI_LABEL[kategori];

  const sp = await searchParams;
  const nikQ = sp["nik"] ?? "";
  const lookupQ = (sp["q"] ?? "").trim();
  let resident: db.ResidentRow | undefined;
  let prefillQ = "";
  if (nikQ) {
    resident = db.residentByNik(nikQ);
  } else if (lookupQ) {
    resident = db.residentByNik(lookupQ);
    if (!resident) {
      const hits = db.searchResidents(lookupQ, 20);
      resident = hits[0] as db.ResidentRow | undefined;
    }
    prefillQ = resident ? "" : lookupQ;
  }

  const rows = db.listSubmissions(kategori, 50);
  const missingDocs = missingDocsFor(kategori);

  return (
    <>
      <Flash msg={sp["msg"]} ok={sp["ok"]} warning={sp["warning"]} doc={sp["doc"]} />
      <header className="page-head">
        <p className="eyebrow">Kependudukan</p>
        <h1>{label}</h1>
        {kategori === "datang" && (
          <p className="lede">Penduduk baru atau pembaruan data penduduk yang sudah ada.
            Tidak ada dokumen — baris masuk ke logbook DATANG dan master.</p>
        )}
        {kategori === "pindah" && (
          <p className="lede">Formulir F-1.03. Template PDF asli tanpa field —
            dokumen DOCX ini mencerminkan layout formulir.</p>
        )}
        {kategori === "perubahan_data" && (
          <p className="lede">Formulir F-1.06. Perubahan dicatat per field (audit) dan
            ditulis ke master Excel.</p>
        )}
        {kategori === "suk" && (
          <p className="lede">Surat keterangan pengantar dengan kop Desa dan nomor
            surat otomatis.</p>
        )}
      </header>

      {kategori === "suk" && lookupQ && (
        resident ? (
          <div className="lookup" role="status">
            <div className="picked">
              <strong>{resident["nama"] as string}</strong>
              <span>NIK {resident["nik"] as string}</span>
              <a className="btn btn-ghost btn-sm" href="/kependudukan/surat-keterangan-umum">Isi manual / penduduk lain</a>
            </div>
          </div>
        ) : (
          <div className="lookup" role="status">
            <div className="lookup-miss">Penduduk “{lookupQ}” tidak ditemukan di database.</div>
            <a className="btn btn-primary" href={`/kependudukan/datang?q=${enc(lookupQ)}`}>Daftarkan lewat Datang</a>
          </div>
        )
      )}

      {fetchBar(resident)}

      <FormAction slug={slug} kategori={kategori} label={label} />

      {riwayatSection(label, rows as db.ResidentRow[], missingDocs)}
    </>
  );
}

function FormAction({
  slug,
  kategori,
  label,
}: {
  slug: string;
  kategori: string;
  label: string;
}) {
  async function submit(formData: FormData) {
    "use server";
    const user = await requireUser();
    if (!user) redirect("/login");
    const data: Record<string, string> = {};
    for (const [k, v] of formData.entries()) {
      if (typeof v === "string") data[k] = v.trim();
    }
    const action = data["action"] ?? "save";
    const nik = data["nik"] ?? "";
    let tanggal = data["tanggal"] || today();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) tanggal = today();

    const resident = nik ? db.residentByNik(nik) : undefined;
    let result;
    try {
      result = await runPipeline(kategori, data, tanggal, resident, action === "print", user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      redirect(
        `/kependudukan/${slug}?ok=${enc("Gagal memproses formulir.")}&warning=${enc(`${(err as Error).name}: ${msg.slice(0, 120)}`)}`
      );
    }
    const pending = db.pendingCount();
    if (kategori === "suk" && result.print_doc) {
      redirect(`/arsip/cetak/${result.sub_id}`);
    }
    const params = new URLSearchParams();
    params.set("ok", result.message);
    params.set("pending", String(pending));
    if (result.doc) params.set("doc", result.doc);
    if (result.warning) params.set("warning", result.warning);
    redirect(`/kependudukan/${slug}?${params.toString()}`);
  }

  return (
    <form action={submit} method="post" className="form-card" id="main-form">
      {kategori === "datang" && <DatangFields />}
      {kategori === "pindah" && <PindahFields />}
      {kategori === "perubahan_data" && <PerubahanFields />}
      {kategori === "suk" && <SukFields />}
      <div className="form-actions">
        {kategori === "suk" ? (
          <>
            <button className="btn" type="submit" name="action" value="save">Simpan</button>
            <button className="btn btn-primary" type="submit" name="action" value="print">Simpan &amp; Cetak</button>
          </>
        ) : (
          <button className="btn btn-primary" type="submit">Simpan {label}</button>
        )}
        <span className="form-note">Tersimpan di SQLite → sinkron Excel → dokumen.</span>
      </div>
    </form>
  );
}

function DatangFields() {
  return (
    <fieldset>
      <legend>Identitas penduduk</legend>
      <div className="grid2">
        <label>NIK <span className="req">*</span>
          <input name="nik" id="f-nik" required pattern="\d{15,16}" maxLength={16}
            inputMode="numeric" placeholder="16 digit NIK" defaultValue="" />
        </label>
        <label>No. KK
          <input name="no_kk" inputMode="numeric" defaultValue="" />
        </label>
        <label>Nama lengkap <span className="req">*</span>
          <input name="nama" required defaultValue="" />
        </label>
        <label>Jenis kelamin
          <select name="jenis_kelamin" defaultValue="">
            <option value="">— pilih —</option>
            <option>LAKI-LAKI</option>
            <option>PEREMPUAN</option>
          </select>
        </label>
        <label>Tempat lahir
          <input name="tempat_lahir" defaultValue="" />
        </label>
        <label>Tanggal lahir
          <input type="date" name="tanggal_lahir" defaultValue="" />
        </label>
        <label>Posyandu
          <input name="posyandu" placeholder="mis. SM 1" defaultValue="" />
        </label>
        <label>Kategori umur
          <input name="kategori_umur" placeholder="mis. 0-5 TAHUN" defaultValue="" />
        </label>
      </div>
      <label>Alamat (RT / dusun)
        <input name="alamat" defaultValue="" />
      </label>
    </fieldset>
  );
}

function PindahFields() {
  return (
    <>
      <fieldset>
        <legend>Identitas pemohon</legend>
        <div className="grid2">
          <label>No. KK
            <input name="no_kk" defaultValue="" />
          </label>
          <label>Nama lengkap <span className="req">*</span>
            <input name="nama" required defaultValue="" />
          </label>
          <label>NIK <span className="req">*</span>
            <input name="nik" id="f-nik" required inputMode="numeric" maxLength={16} defaultValue="" />
          </label>
          <label>Jenis permohonan
            <select name="jenis_permohonan" defaultValue="">
              <option value="">— pilih —</option>
              <option>Surat Keterangan Pindah</option>
              <option>Surat Keterangan Pindah Luar Negeri (SKPLN)</option>
              <option>Surat Keterangan Tempat Tinggal (SKTT) Bagi Orang Asing Tinggal Terbatas</option>
              <option>Surat Keterangan Kependudukan</option>
            </select>
          </label>
        </div>
        <label>Alamat asal
          <input name="alamat_asal" placeholder="RT/RW, desa, kecamatan, kabupaten, provinsi, kode pos" />
        </label>
        <label>Klasifikasi kepindahan
          <select name="klasifikasi" defaultValue="">
            <option value="">— pilih —</option>
            <option>Dalam satu desa/kelurahan</option>
            <option>Antar desa/kelurahan dalam satu kecamatan</option>
            <option>Antar kecamatan dalam satu kabupaten/kota</option>
            <option>Antar kabupaten/kota dalam satu provinsi</option>
            <option>Antar provinsi</option>
          </select>
        </label>
        <label>Alamat pindah <span className="req">*</span>
          <input name="alamat_pindah" required placeholder="alamat tujuan lengkap" />
        </label>
        <label>Alasan pindah
          <select name="alasan" defaultValue="">
            <option value="">— pilih —</option>
            <option>Pekerjaan</option>
            <option>Keamanan</option>
            <option>Perumahan</option>
            <option>Pendidikan</option>
            <option>Kesehatan</option>
            <option>Keluarga</option>
            <option>Lainnya</option>
          </select>
        </label>
        <label>Jenis kepindahan
          <select name="jenis_kepindahan" defaultValue="">
            <option value="">— pilih —</option>
            <option>Kepala Keluarga</option>
            <option>Kepala Keluarga dan Sebagian Anggota Keluarga</option>
            <option>Kepala Keluarga dan Seluruh Anggota Keluarga</option>
            <option>Anggota Keluarga</option>
          </select>
        </label>
        <label>Status anggota keluarga
          <select name="status_anggota" defaultValue="">
            <option value="">— pilih —</option>
            <option>Numpang KK</option>
            <option>Membuat KK Baru</option>
            <option>Tidak Pindah</option>
          </select>
        </label>
      </fieldset>

      <fieldset>
        <legend>Daftar anggota yang pindah (maks. 3)</legend>
        {[1, 2, 3].map((i) => (
          <div className="grid3" key={i}>
            <label>NIK anggota {i}
              <input name={`anggota_nik_${i}`} inputMode="numeric" maxLength={16} />
            </label>
            <label>Nama anggota {i}
              <input name={`anggota_nama_${i}`} />
            </label>
            <label>SHDK anggota {i}
              <input name={`anggota_shdk_${i}`} placeholder="mis. IST" />
            </label>
          </div>
        ))}
      </fieldset>

      <div className="grid2">
        <label>Rencana pindah tanggal
          <input type="date" name="tanggal_pindah" />
        </label>
        <label>Tanggal pengajuan
          <input type="date" name="tanggal" defaultValue={today()} required />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" name="tandai_pindah" value="1" />
        Tandai status penduduk sebagai <strong>PINDAH</strong> di Data Master
      </label>
    </>
  );
}

function PerubahanFields() {
  return (
    <>
      <fieldset>
        <legend>Identitas</legend>
        <div className="grid2">
          <label>No. KK
            <input name="no_kk" defaultValue="" />
          </label>
          <label>Nama <span className="req">*</span>
            <input name="nama" required defaultValue="" />
          </label>
          <label>NIK <span className="req">*</span>
            <input name="nik" id="f-nik" required inputMode="numeric" maxLength={16} defaultValue="" />
          </label>
          <label>Alamat
            <input name="alamat" defaultValue="" />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>A. Pendidikan &amp; Pekerjaan</legend>
        <div className="grid2">
          <label>Pendidikan — semula
            <input name="pendidikan_semula" defaultValue="" />
          </label>
          <label>Pendidikan — menjadi
            <input name="pendidikan_menjadi" />
          </label>
          <label>Pekerjaan — semula
            <input name="pekerjaan_semula" defaultValue="" />
          </label>
          <label>Pekerjaan — menjadi
            <input name="pekerjaan_menjadi" />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>B. Agama &amp; Lainnya</legend>
        <div className="grid2">
          <label>Agama — semula
            <input name="agama_semula" defaultValue="" />
          </label>
          <label>Agama — menjadi
            <input name="agama_menjadi" />
          </label>
          <label>RT
            <input name="rt" defaultValue="" />
          </label>
          <label>RW
            <input name="rw" defaultValue="" />
          </label>
        </div>
        <label>Keterangan / perubahan lain-lain
          <input name="keterangan" />
        </label>
        <label>Dasar perubahan
          <input name="dasar_perubahan" placeholder="mis. KTP baru, surat keterangan" />
        </label>
      </fieldset>

      <label className="field">Tanggal
        <input type="date" name="tanggal" defaultValue={today()} required />
      </label>
    </>
  );
}

function SukFields() {
  return (
    <>
      <fieldset>
        <legend>Identitas pemohon</legend>
        <div className="grid2">
          <label>Nama <span className="req">*</span>
            <input name="nama" required defaultValue="" />
          </label>
          <label>NIK <span className="req">*</span>
            <input name="nik" id="f-nik" required inputMode="numeric" maxLength={16} defaultValue="" />
          </label>
          <label>RT
            <input name="rt" defaultValue="" />
          </label>
          <label>RW
            <input name="rw" defaultValue="" />
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Isi surat</legend>
        <div className="grid2">
          <label>Nomor surat
            <input name="nomor" defaultValue="" placeholder="mis. 500.6.51/1/12.2026" />
          </label>
          <label>Keperluan
            <input name="keperluan" defaultValue="" placeholder="mis. Keterangan, Adat Istiadat" />
          </label>
          <label>Berlaku mulai
            <input name="berlaku_mulai" defaultValue="" placeholder="mis. 11 Desember s/d selesai" />
          </label>
        </div>
        <label>Keterangan lain-lain*)
          <input name="keterangan_lain" defaultValue="" placeholder="opsional" />
        </label>
      </fieldset>
    </>
  );
}