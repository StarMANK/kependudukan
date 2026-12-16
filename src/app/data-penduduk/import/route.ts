import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import * as db from "@/lib/db";
import * as ex from "@/lib/excel";
import { requireAdmin } from "@/lib/auth";
import { restoreSql } from "@/lib/backup";
import { enc, origin } from "@/lib/pipeline";

const MASTER_PATH = ex.MASTER_PATH;

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) {
    return NextResponse.redirect(
      new URL(`/data-penduduk?warning=${enc("Import hanya untuk admin.")}`, origin(req)),
      303
    );
  }
  const form = await req.formData();
  const file = form.get("backup");
  if (!(file instanceof File) || !file.name) {
    return NextResponse.redirect(
      new URL(`/data-penduduk?warning=${enc("Pilih file untuk diimport.")}`, origin(req)),
      303
    );
  }
  if (file.name.toLowerCase().endsWith(".sql")) {
    return importSql(user, file, req);
  }
  if (file.name.toLowerCase().endsWith(".xlsx")) {
    return importExcel(user, file, req);
  }
  return NextResponse.redirect(
    new URL(`/data-penduduk?warning=${enc("Pilih file .xlsx atau .sql.")}`, origin(req)),
    303
  );
}

async function importSql(
  user: string,
  file: File,
  req: NextRequest
): Promise<NextResponse> {
  const sql = await file.text();
  if (!sql.trim()) {
    return NextResponse.redirect(
      new URL(`/data-penduduk?warning=${enc("File backup kosong.")}`, origin(req)),
      303
    );
  }
  let counts: Record<string, number>;
  try {
    counts = restoreSql(sql);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.redirect(
      new URL(`/data-penduduk?warning=${enc(`Gagal import: ${msg.slice(0, 120)}`)}`, origin(req)),
      303
    );
  }
  db.addActivity(user, "import-db", `Import database — ${counts["residents"] ?? 0} penduduk`);
  const msg =
    `Import selesai: ${counts["residents"] ?? 0} penduduk, ` +
    `${counts["submissions"] ?? 0} submission, ${counts["activity"] ?? 0} aktivitas tercatat.`;
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(msg)}`, origin(req)),
    303
  );
}

// Upload the office master file: it becomes data/DATA PENDUDUK DESA MASARAN.xlsx
// (old file kept as .bak) and then feeds the normal re-import.
async function importExcel(
  user: string,
  file: File,
  req: NextRequest
): Promise<NextResponse> {
  const buf = Buffer.from(await file.arrayBuffer());
  let summary: Record<string, unknown>;
  try {
    if (fs.existsSync(MASTER_PATH)) {
      fs.copyFileSync(MASTER_PATH, MASTER_PATH + ".bak");
    }
    fs.writeFileSync(MASTER_PATH, buf);
    summary = await ex.importMaster(true, buf.buffer as ArrayBuffer);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.redirect(
      new URL(`/data-penduduk?warning=${enc(`Gagal import: ${msg.slice(0, 120)}`)}`, origin(req)),
      303
    );
  }
  db.addActivity(
    user,
    "reimport",
    `Import Excel — ${summary["imported"]} penduduk, ${summary["duplicated"]} duplikat dilewati`
  );
  const msg =
    `Import Excel selesai: ${summary["imported"]} penduduk dimuat, ` +
    `${summary["duplicated"]} duplikat dilewati, ${summary["skipped"]} baris kosong.`;
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(msg)}`, origin(req)),
    303
  );
}