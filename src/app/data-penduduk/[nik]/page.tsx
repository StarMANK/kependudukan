import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import * as db from "@/lib/db";
import { tryWriteCells } from "@/lib/excel";
import { isoOrNone } from "@/lib/pipeline";
import { Flash } from "../../layout";

export const dynamic = "force-dynamic";

const EDITABLE = [
  "no_kk", "nama", "jenis_kelamin", "tempat_lahir", "tanggal_lahir",
  "agama", "pendidikan", "kb", "bpjs", "pekerjaan", "status_kawin",
  "rt", "rw", "status", "alamat_rt",
];

export default async function EditPendudukPage({
  params,
  searchParams,
}: {
  params: Promise<{ nik: string }>;
  searchParams: Promise<{ msg?: string; warning?: string; ok?: string; doc?: string }>;
}) {
  const user = await requireUser();
  if (!user) return null;
  const { nik } = await params;
  const sp = await searchParams;
  const resident = db.residentByNik(nik);
  if (!resident) redirect("/data-penduduk");
  const audit = db.listAuditFor(nik, 50);

  return (
    <>
      <Flash msg={sp["msg"]} ok={sp["ok"]} warning={sp["warning"]} doc={sp["doc"]} />
      <header className="page-head">
        <p className="eyebrow">Data Penduduk</p>
        <h1>Edit penduduk</h1>
        <p className="lede">
          {resident["nama"] as string} · NIK {resident["nik"] as string} ·
          sumber sheet <em>{(resident["source_sheet"] as string) || "—"}</em>
        </p>
      </header>

      <SaveForm nik={nik} resident={resident} />

      {audit.length > 0 && (
        <section className="riwayat" aria-labelledby="audit-title">
          <h2 id="audit-title">Riwayat perubahan field</h2>
          <table className="table">
            <thead><tr><th>Field</th><th>Lama</th><th>Baru</th><th>Waktu</th></tr></thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a["id"] as number}>
                  <td data-label="Field">{a["field"] as string}</td>
                  <td className="muted" data-label="Lama">{(a["old_value"] as string) || "—"}</td>
                  <td data-label="Baru">{(a["new_value"] as string) || "—"}</td>
                  <td className="muted" data-label="Waktu">{a["created_at"] as string}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function SaveForm({ nik, resident }: { nik: string; resident: db.ResidentRow }) {
  async function save(formData: FormData) {
    "use server";
    const user = await requireUser();
    if (!user) redirect("/login");
    const data: Record<string, string> = {};
    for (const [k, v] of formData.entries()) {
      if (typeof v === "string") data[k] = v.trim();
    }
    const res = db.residentByNik(nik);
    if (!res) redirect("/data-penduduk");
    const upd: Record<string, unknown> = {};
    for (const f of EDITABLE) {
      if (f in data) upd[f] = data[f];
    }
    if ("tanggal_lahir" in upd) upd["tanggal_lahir"] = isoOrNone(upd["tanggal_lahir"] as string);
    const changed: string[] = [];
    const cells: [string, string, unknown][] = [];
    for (const [f, v] of Object.entries(upd)) {
      const old = res[f];
      if ((v ?? "") !== (old ?? "")) {
        db.addAudit(nik, f, old, v, 0);
        changed.push(f);
        cells.push([nik, f, v]);
      }
    }
    db.updateResident(nik, upd);
    db.addActivity(user, "edit-resident", `Edit data — ${nik}`);
    let warning: string | null = null;
    if (cells.length) {
      const ok = await tryWriteCells(cells);
      if (!ok && !warning) warning = "Excel sedang terkunci — masuk antrean sync.";
    }
    const msg = changed.length
      ? `Data penduduk disimpan (${changed.length} field berubah).`
      : "Data penduduk disimpan (tidak ada perubahan).";
    const params = new URLSearchParams();
    params.set("msg", msg);
    if (warning) params.set("warning", warning);
    redirect(`/data-penduduk/${nik}?${params.toString()}`);
  }

  const sel = (name: string, value: string | null, options: string[]) => (
    <select name={name} defaultValue={value ?? ""}>
      <option value="">— pilih —</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );

  return (
    <form action={save} method="post" className="form-card">
      <fieldset>
        <legend>Identitas</legend>
        <div className="grid2">
          <label>No. KK
            <input name="no_kk" inputMode="numeric" defaultValue={(resident["no_kk"] as string) ?? ""} />
          </label>
          <label>Nama <span className="req">*</span>
            <input name="nama" required defaultValue={(resident["nama"] as string) ?? ""} />
          </label>
          <label>Jenis kelamin
            {sel("jenis_kelamin", resident["jenis_kelamin"] as string | null, ["LAKI-LAKI", "PEREMPUAN"])}
          </label>
          <label>Tempat lahir
            <input name="tempat_lahir" defaultValue={(resident["tempat_lahir"] as string) ?? ""} />
          </label>
          <label>Tanggal lahir
            <input type="date" name="tanggal_lahir" defaultValue={(resident["tanggal_lahir"] as string) ?? ""} />
          </label>
          <label>Agama
            <input name="agama" defaultValue={(resident["agama"] as string) ?? ""} />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Data tambahan (untuk surat)</legend>
        <div className="grid2">
          <label>Pekerjaan
            <input name="pekerjaan" defaultValue={(resident["pekerjaan"] as string) ?? ""} />
          </label>
          <label>Status kawin
            {sel("status_kawin", resident["status_kawin"] as string | null, ["BELUM KAWIN", "KAWIN", "CERAI HIDUP", "CERAI MATI"])}
          </label>
          <label>RT <input name="rt" defaultValue={(resident["rt"] as string) ?? ""} /></label>
          <label>RW <input name="rw" defaultValue={(resident["rw"] as string) ?? ""} /></label>
          <label>Alamat RT/dusun
            <input name="alamat_rt" defaultValue={(resident["alamat_rt"] as string) ?? ""} />
          </label>
          <label>Pendidikan
            <input name="pendidikan" defaultValue={(resident["pendidikan"] as string) ?? ""} />
          </label>
          <label>KB
            <input name="kb" defaultValue={(resident["kb"] as string) ?? ""} />
          </label>
          <label>BPJS
            <input name="bpjs" defaultValue={(resident["bpjs"] as string) ?? ""} />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Status</legend>
        <label>Status penduduk
          <select name="status" defaultValue={(resident["status"] as string) ?? "AKTIF"}>
            <option value="AKTIF">AKTIF</option>
            <option value="PINDAH">PINDAH</option>
          </select>
        </label>
      </fieldset>

      <div className="form-actions">
        <button className="btn btn-primary" type="submit">Simpan perubahan</button>
        <a className="btn btn-ghost" href="/data-penduduk">Batal</a>
      </div>
    </form>
  );
}