import * as db from "./db.ts";
import * as ex from "./excel.ts";
import * as dx from "./docx.ts";

export const KATEGORI_LABEL: Record<string, string> = {
  datang: "Datang",
  pindah: "Pindah",
  perubahan_data: "Perubahan Data",
  suk: "Surat Keterangan Umum",
};

export const KATEGORI_SLUG: Record<string, string> = {
  datang: "datang",
  pindah: "pindah",
  "perubahan-data": "perubahan_data",
  "surat-keterangan-umum": "suk",
  "surat-keterangan": "suk",
};

const RT_RE = /RT\s*\.?\s*(\d+)/i;

export function enc(v: unknown): string {
  return encodeURIComponent(String(v));
}

// Redirect base for route handlers: prefer the proxy-forwarded host
// (cloudflared sets x-forwarded-host/proto), fall back to the request's
// own host header, then to localhost. req.url alone can resolve to the
// container's internal bind address (0.0.0.0:8000).
export function origin(req: { headers: Headers; url: string; nextUrl?: { host?: string } }): string {
  const fwdHost = req.headers.get("x-forwarded-host");
  const fwdProto = req.headers.get("x-forwarded-proto");
  if (fwdHost) return `${fwdProto ?? "https"}://${fwdHost}`;
  const host = req.headers.get("host") ?? req.nextUrl?.host;
  if (host && !/^0\.0\.0\.0$/.test(host.split(":")[0])) {
    return `${req.url.startsWith("https") ? "https" : "http"}://${host}`;
  }
  // HOSTNAME=0.0.0.0 (container bind address) leaks into req.url; fall
  // back to the public URL if one is configured, else localhost.
  const base = process.env.BASE_URL;
  if (base) return base.replace(/\/$/, "");
  return "http://localhost:8000";
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isoOrNone(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

export function defaultRt(resident: db.ResidentRow | undefined): string {
  if (!resident || resident["rt"]) return (resident?.["rt"] as string) || "";
  const m = RT_RE.exec((resident["alamat_rt"] as string) || "");
  return m ? m[1] : "";
}

export function cleanId(value: unknown): string {
  return ex.cleanId(value);
}

type docxRow = Record<string, unknown>;

type PipelineResult = {
  message: string;
  warning?: string | null;
  doc?: string;
  sub_id?: number;
  print_doc?: string | null;
};

// ---------------------------------------------------------------- pipeline

async function submitDatang(data: Record<string, string>, tanggal: string, resident: db.ResidentRow | undefined, username: string): Promise<PipelineResult> {
  if (!data["nik"]) return { message: "NIK wajib diisi untuk data datang." };
  const payload: Record<string, unknown> = {
    no_kk: data["no_kk"] ?? "", nama: data["nama"] ?? "",
    nik: data["nik"], alamat: data["alamat"] ?? "",
    jenis_kelamin: data["jenis_kelamin"] ?? "",
    tempat_lahir: data["tempat_lahir"] ?? "",
    tanggal_lahir: isoOrNone(data["tanggal_lahir"] ?? ""),
    posyandu: data["posyandu"] ?? "",
    kategori_umur: data["kategori_umur"] ?? "",
  };
  let message = "Data datang tersimpan.";
  if (resident) {
    const upd: Record<string, unknown> = {};
    for (const [k, v] of [
      ["no_kk", payload["no_kk"]], ["nama", payload["nama"]],
      ["alamat_rt", payload["alamat"]], ["jenis_kelamin", payload["jenis_kelamin"]],
      ["tempat_lahir", payload["tempat_lahir"]], ["tanggal_lahir", payload["tanggal_lahir"]],
    ] as [string, unknown][]) {
      if (v) upd[k] = v;
    }
    db.updateResident(resident["nik"] as string, upd);
    message = `NIK sudah ada — data ${resident["nama"]} diperbarui (bukan penduduk baru).`;
    const subId = db.insertSubmission("datang", tanggal, payload["nik"] as string, payload);
    const ok = await ex.tryWrite("master", "upsert_resident", { nik: payload["nik"], data: upd });
    db.addAudit(payload["nik"] as string, "datang-update", "", "update", subId);
    db.addActivity(username, "datang-submit", `Datang — ${payload["nama"]} (NIK ${payload["nik"]})`);
    if (!ok) return { message, warning: "Excel sedang terkunci — masuk antrean sync." };
    return { message };
  }

  const inserted = db.insertResident({ ...payload, status: "AKTIF" }) !== null;
  if (!inserted) {
    const upd: Record<string, unknown> = {};
    for (const [k, v] of [
      ["no_kk", payload["no_kk"]], ["nama", payload["nama"]],
      ["alamat_rt", payload["alamat"]], ["jenis_kelamin", payload["jenis_kelamin"]],
      ["tempat_lahir", payload["tempat_lahir"]], ["tanggal_lahir", payload["tanggal_lahir"]],
    ] as [string, unknown][]) {
      if (v) upd[k] = v;
    }
    db.updateResident(data["nik"], upd);
    message = "NIK sudah ada — data diperbarui (bukan penduduk baru).";
    const subId = db.insertSubmission("datang", tanggal, payload["nik"] as string, payload);
    const ok = await ex.tryWrite("master", "upsert_resident", { nik: payload["nik"], data: upd });
    db.addAudit(payload["nik"] as string, "datang-update", "", "update", subId);
    db.addActivity(username, "datang-submit", `Datang — ${payload["nama"]} (NIK ${payload["nik"]})`);
    if (!ok) return { message, warning: "Excel sedang terkunci — masuk antrean sync." };
    return { message };
  }
  const subId = db.insertSubmission("datang", tanggal, payload["nik"] as string, payload);
  const ok1 = await ex.tryWrite("master", "upsert_resident", { nik: payload["nik"], data: payload });
  const ok2 = await ex.tryWrite("datang", "append", {
    row: [tanggal, payload["no_kk"], payload["nik"], payload["alamat"]],
  });
  db.addActivity(username, "datang-submit", `Datang — ${payload["nama"]} (NIK ${payload["nik"]})`);
  const warning = !(ok1 && ok2) ? "Excel sedang terkunci — masuk antrean sync." : null;
  return { message, warning };
}

async function submitPindah(data: Record<string, string>, tanggal: string, resident: db.ResidentRow | undefined, username: string): Promise<PipelineResult> {
  if (!data["nik"]) return { message: "NIK wajib diisi untuk data pindah." };
  let res: db.ResidentRow | undefined = resident;
  if (!res) {
    const newRes: Record<string, unknown> = {
      nik: data["nik"], nama: data["nama"] ?? "",
      no_kk: data["no_kk"] ?? "", source_sheet: "FORM",
    };
    db.insertResident(newRes);
    await ex.tryWrite("master", "upsert_resident", { nik: data["nik"], data: newRes });
    res = db.residentByNik(data["nik"]);
  }
  const daftar: Record<string, string>[] = [];
  for (const i of [1, 2, 3]) {
    const n = data[`anggota_nik_${i}`];
    const m = data[`anggota_nama_${i}`];
    const s = data[`anggota_shdk_${i}`];
    if (n || m) daftar.push({ nik: n ?? "", nama: m ?? "", shdk: s ?? "" });
  }
  const payload: Record<string, unknown> = {
    no_kk: data["no_kk"] ?? "", nama: data["nama"] ?? "", nik: data["nik"],
    jenis_permohonan: data["jenis_permohonan"] ?? "",
    alamat_asal: data["alamat_asal"] ?? "",
    klasifikasi: data["klasifikasi"] ?? "",
    alamat_pindah: data["alamat_pindah"] ?? "",
    alasan: data["alasan"] ?? "",
    jenis_kepindahan: data["jenis_kepindahan"] ?? "",
    status_anggota: data["status_anggota"] ?? "",
    daftar_anggota: daftar,
    tanggal_pindah: data["tanggal_pindah"] ?? "",
    tandai_pindah: Boolean(data["tandai_pindah"]),
  };
  const subId = db.insertSubmission("pindah", tanggal, payload["nik"] as string, payload);
  db.addActivity(username, "pindah-submit", `Pindah — ${payload["nama"]} (NIK ${payload["nik"]})`);
  const message = "Data pindah tersimpan.";
  let warning: string | null = null;
  const ok2 = await ex.tryWrite("pindah", "append", {
    row: [tanggal, payload["no_kk"], payload["nik"], payload["alamat_pindah"]],
  });
  if (payload["tandai_pindah"] && res) {
    if (res["status"] !== "PINDAH") {
      db.updateResident(res["nik"] as string, { status: "PINDAH" });
      const ok1 = await ex.tryWrite("master", "update_master_cell", {
        nik: res["nik"], field: "status", value: "PINDAH",
      });
      db.addAudit(res["nik"] as string, "status", res["status"], "PINDAH", subId);
      if (!(ok1 && ok2)) warning = "Excel sedang terkunci — masuk antrean sync.";
    } else if (!ok2) {
      warning = "Excel sedang terkunci — masuk antrean sync.";
    }
  } else if (!ok2) {
    warning = "Excel sedang terkunci — masuk antrean sync.";
  }
  const sub = db.getSubmission(subId);
  const { fname } = await dx.renderPindah(sub!, res ?? undefined);
  db.setSubmissionDoc(subId, fname);
  return { message, warning, doc: fname };
}

async function submitPerubahan(data: Record<string, string>, tanggal: string, resident: db.ResidentRow | undefined, username: string): Promise<PipelineResult> {
  if (!data["nik"]) return { message: "NIK wajib diisi untuk perubahan data." };
  const fields: [string, string][] = [
    ["pendidikan", data["pendidikan_menjadi"] ?? ""],
    ["pekerjaan", data["pekerjaan_menjadi"] ?? ""],
    ["agama", data["agama_menjadi"] ?? ""],
    ["rt", data["rt"] ?? ""],
    ["rw", data["rw"] ?? ""],
    ["no_kk", data["no_kk"] ?? ""],
    ["alamat_rt", data["alamat"] ?? ""],
  ];
  const payload: Record<string, unknown> = {
    nik: data["nik"], nama: data["nama"] ?? "",
    pendidikan_semula: data["pendidikan_semula"] ?? "",
    pendidikan_menjadi: data["pendidikan_menjadi"] ?? "",
    pekerjaan_semula: data["pekerjaan_semula"] ?? "",
    pekerjaan_menjadi: data["pekerjaan_menjadi"] ?? "",
    agama_semula: data["agama_semula"] ?? "",
    agama_menjadi: data["agama_menjadi"] ?? "",
    rt: data["rt"] ?? "", rw: data["rw"] ?? "",
    no_kk: data["no_kk"] ?? "", alamat: data["alamat"] ?? "",
    keterangan: data["keterangan"] ?? "",
    dasar_perubahan: data["dasar_perubahan"] ?? "",
  };
  const subId = db.insertSubmission("perubahan_data", tanggal, data["nik"], payload);
  const changed: string[] = [];
  const cells: [string, string, unknown][] = [];
  if (resident) {
    for (const [field, newVal] of fields) {
      const old = resident[field];
      if (newVal && newVal !== old) {
        db.updateResident(resident["nik"] as string, { [field]: newVal });
        db.addAudit(resident["nik"] as string, field, old, newVal, subId);
        cells.push([resident["nik"] as string, field, newVal]);
        changed.push(field);
      }
    }
  }
  db.addActivity(
    username, "perubahan-submit",
    `Perubahan data — ${data["nik"]}${changed.length ? ` (${changed.join(", ")})` : ""}`
  );
  let warning: string | null = null;
  if (cells.length) {
    const ok = await ex.tryWriteCells(cells);
    if (!ok) warning = "Excel sedang terkunci — masuk antrean sync.";
  }
  const message = changed.length
    ? "Perubahan data tersimpan: " + changed.join(", ") + "."
    : "Perubahan data tersimpan (tidak ada field yang berubah).";
  const sub = db.getSubmission(subId);
  const { fname } = await dx.renderPerubahan(sub!, resident ?? undefined);
  db.setSubmissionDoc(subId, fname);
  return { message, warning, doc: fname };
}

async function submitSuk(data: Record<string, string>, tanggal: string, resident: db.ResidentRow | undefined, print: boolean, username: string): Promise<PipelineResult> {
  const nik = data["nik"] ?? "";
  if (!nik) return { message: "NIK wajib diisi untuk surat keterangan." };
  let res: db.ResidentRow | undefined = resident;
  if (!res) {
    const newRes: Record<string, unknown> = {
      nik, nama: data["nama"] ?? "",
      rt: data["rt"] ?? "", rw: data["rw"] ?? "",
      no_kk: "", source_sheet: "FORM",
    };
    db.insertResident(newRes);
    await ex.tryWrite("master", "upsert_resident", { nik, data: newRes });
    res = db.residentByNik(nik);
  }
  const payload: Record<string, unknown> = {
    nik, nama: data["nama"] ?? "",
    rt: data["rt"] ?? "", rw: data["rw"] ?? "",
    keperluan: data["keperluan"] ?? "",
    berlaku_mulai: data["berlaku_mulai"] ?? "",
    keterangan_lain: data["keterangan_lain"] ?? "",
    nomor: data["nomor"] ?? "",
  };
  const subId = db.insertSubmission("suk", tanggal, nik, payload);
  db.addActivity(username, "suk-submit", `Surat keterangan — ${payload["nama"]} (NIK ${payload["nik"]})`);
  const message = "Surat Keterangan tersimpan.";
  let warning: string | null = null;
  const ok = await ex.tryWrite("suk", "append", {
    row: [tanggal, payload["nik"], payload["nama"],
      `${(payload["rt"] as string) || "-"}/${(payload["rw"] as string) || "-"}`,
      payload["keperluan"]],
  });
  if (!ok) warning = "Excel sedang terkunci — masuk antrean sync.";
  const sub = db.getSubmission(subId);
  const { fname } = await dx.renderSkum(sub!, res ?? undefined);
  db.setSubmissionDoc(subId, fname);
  return { message, warning, doc: fname, sub_id: subId, print_doc: print ? fname : null };
}

export async function runPipeline(
  kategori: string,
  data: Record<string, string>,
  tanggal: string,
  resident: db.ResidentRow | undefined,
  print: boolean,
  username: string
): Promise<PipelineResult> {
  if (kategori === "datang") return await submitDatang(data, tanggal, resident, username);
  if (kategori === "pindah") return await submitPindah(data, tanggal, resident, username);
  if (kategori === "perubahan_data") return await submitPerubahan(data, tanggal, resident, username);
  return await submitSuk(data, tanggal, resident, print, username);
}