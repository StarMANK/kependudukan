import { NextRequest, NextResponse } from "next/server";
import * as db from "@/lib/db";
import { cleanId } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q") ?? "";
  const rows = db.searchResidents(q, 20);
  const out = rows.map((r) => ({
    nik: cleanId(r["nik"]),
    nama: cleanId(r["nama"]),
    no_kk: cleanId((r["no_kk"] as string) || ""),
    rt: r["rt"],
    rw: r["rw"],
    alamat_rt: r["alamat_rt"],
    tempat_lahir: r["tempat_lahir"],
    tanggal_lahir: r["tanggal_lahir"],
    jenis_kelamin: r["jenis_kelamin"],
    agama: r["agama"],
    pekerjaan: r["pekerjaan"],
    status_kawin: r["status_kawin"],
    pendidikan: r["pendidikan"],
    status: r["status"],
  }));
  return NextResponse.json(out);
}