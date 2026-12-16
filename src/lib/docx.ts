import JSZip from "jszip";
import fs from "node:fs";
import path from "node:path";
import * as db from "./db.ts";

const TEMPLATE_DIR = path.join(process.cwd(), "data", "templates");
const GENERATED_DIR = path.join(process.cwd(), "data", "generated");

const MONTHS_ID = ["", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

type Row = Record<string, unknown>;

function r(row: Row | undefined, field: string, def = "-"): string {
  if (!row) return def;
  const v = row[field];
  return v == null || v === "" ? def : String(v);
}

function tanggalId(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_ID[m]} ${y}`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ---------------------------------------------------------------- fill

export async function fill(templateName: string, mapping: Row, outName: string): Promise<string> {
  const src = path.join(TEMPLATE_DIR, templateName);
  const buf = fs.readFileSync(src);
  const zip = await JSZip.loadAsync(buf);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error(`template ${templateName} has no word/document.xml`);
  let xml = await file.async("string");
  xml = xml.replace(/\{\{(\w+)\}\}/g, (m, key: string) => {
    const value = mapping[key];
    if (value == null) return m;
    const escaped = escapeXml(String(value));
    // newline -> <w:br/> (python-docx emitted exactly this encoding)
    return escaped.split("\n").join("</w:t><w:br/><w:t>");
  });
  zip.file("word/document.xml", xml);
  const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const outPath = path.join(GENERATED_DIR, outName);
  fs.writeFileSync(outPath, out);
  return outName;
}

// ---------------------------------------------------------------- skum

export function skumMapping(subRow: Row, resident?: Row): { ordinal: number; nomor: string; mapping: Row } {
  const payload = JSON.parse(subRow["payload_json"] as string) as Row;
  const tgl = (subRow["tanggal"] as string).slice(0, 10);
  const year = Number(tgl.slice(0, 4));
  const month = tgl.slice(5, 7);
  const ordinal = (db.db().prepare(
    "SELECT COUNT(*) AS n FROM submissions WHERE kategori='suk' " +
    "AND substr(tanggal,1,4)=? AND id<=?"
  ).get(String(year), Number(subRow["id"])) as { n: number }).n;
  const manualNomor = (payload["nomor"] as string) || "";
  const nomor = manualNomor || `500.6.51/${ordinal}/${month}.${year}`;
  const rt = (payload["rt"] as string) || r(resident, "rt", "");
  const rw = (payload["rw"] as string) || r(resident, "rw", "");
  const dk = r(resident, "alamat_rt");
  const mapping: Row = {
    nomor,
    nama: (payload["nama"] as string) || r(resident, "nama"),
    ttl: `${r(resident, "tempat_lahir")}, ${(r(resident, "tanggal_lahir") || "-").toUpperCase()}`,
    kewarganegaraan: "WNI / " + r(resident, "agama"),
    pekerjaan: r(resident, "pekerjaan"),
    tempat_tinggal: `Dk. ${dk}\nRT/RW ${rt}/${rw}\nDs. MASARAN  Kec. MASARAN\n` +
      `Kabupaten : Sragen  Provinsi Jawa Tengah`,
    ktp_kk: `KTP No. ${(payload["nik"] as string) || r(resident, "nik")}\n` +
      `KK   No. ${r(resident, "no_kk")}`,
    status_kawin: r(resident, "status_kawin"),
    keperluan: (payload["keperluan"] as string) || "",
    berlaku: (payload["berlaku_mulai"] as string) || "",
    keterangan_lain: (payload["keterangan_lain"] as string) || "-",
    tempat_tanggal: "MASARAN",
    tanggal: tanggalId(tgl),
  };
  return { ordinal, nomor, mapping };
}

export async function renderSkum(subRow: Row, resident?: Row): Promise<{ fname: string; out: string }> {
  const { ordinal, mapping } = skumMapping(subRow, resident);
  const tgl = (subRow["tanggal"] as string).slice(0, 10);
  const year = Number(tgl.slice(0, 4));
  db.nextSuratSeq(year);
  const fname = `surat-keterangan-umum-${ordinal}-${tgl}.docx`;
  const out = await fill("suk_umum.docx", mapping, fname);
  return { fname, out };
}

export async function renderPindah(subRow: Row, resident?: Row): Promise<{ fname: string; out: string }> {
  const payload = JSON.parse(subRow["payload_json"] as string) as Row;
  const tgl = (subRow["tanggal"] as string).slice(0, 10);
  const mapping: Row = {
    no_kk: (payload["no_kk"] as string) || r(resident, "no_kk"),
    nama: (payload["nama"] as string) || r(resident, "nama"),
    nik: (payload["nik"] as string) || r(resident, "nik"),
    jenis_permohonan: (payload["jenis_permohonan"] as string) || "",
    alamat_asal: (payload["alamat_asal"] as string) || "",
    klasifikasi: (payload["klasifikasi"] as string) || "",
    alamat_pindah: (payload["alamat_pindah"] as string) || "",
    alasan: (payload["alasan"] as string) || "",
    jenis_kepindahan: (payload["jenis_kepindahan"] as string) || "",
    status_anggota: (payload["status_anggota"] as string) || "",
    tanggal: (payload["tanggal_pindah"] as string) || tanggalId(tgl),
    tanggal_pindah: tanggalId(tgl),
  };
  const daftar = (payload["daftar_anggota"] as Row[]) || [];
  for (let i = 1; i <= 3; i++) {
    const anggota = daftar[i - 1] || {};
    mapping[`anggota_nik_${i}`] = (anggota["nik"] as string) || "";
    mapping[`anggota_nama_${i}`] = (anggota["nama"] as string) || "";
    mapping[`anggota_shdk_${i}`] = (anggota["shdk"] as string) || "";
  }
  const fname = `perpindahan-${(payload["nik"] as string) || r(resident, "nik")}-${tgl}.docx`;
  const out = await fill("f103_pindah.docx", mapping, fname);
  return { fname, out };
}

export async function renderPerubahan(subRow: Row, resident?: Row): Promise<{ fname: string; out: string }> {
  const payload = JSON.parse(subRow["payload_json"] as string) as Row;
  const tgl = (subRow["tanggal"] as string).slice(0, 10);
  const mapping: Row = {
    nama: (payload["nama"] as string) || r(resident, "nama"),
    nik: (payload["nik"] as string) || r(resident, "nik"),
    no_kk: (payload["no_kk"] as string) || r(resident, "no_kk"),
    alamat: (payload["alamat"] as string) || "",
    pendidikan_semula: (payload["pendidikan_semula"] as string) || "",
    pendidikan_menjadi: (payload["pendidikan_menjadi"] as string) || "",
    pekerjaan_semula: (payload["pekerjaan_semula"] as string) || "",
    pekerjaan_menjadi: (payload["pekerjaan_menjadi"] as string) || "",
    agama_semula: (payload["agama_semula"] as string) || "",
    agama_menjadi: (payload["agama_menjadi"] as string) || "",
    perubahan_lainnya: (payload["perubahan_lainnya"] as string) || "",
    keterangan: (payload["keterangan"] as string) || "-",
    dasar_perubahan: (payload["dasar_perubahan"] as string) || "-",
    tanggal: tanggalId(tgl),
  };
  const fname = `perubahan-data-${(payload["nik"] as string) || r(resident, "nik")}-${tgl}.docx`;
  const out = await fill("f106_perubahan.docx", mapping, fname);
  return { fname, out };
}