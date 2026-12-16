import { NextRequest, NextResponse } from "next/server";
import * as db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { restoreSql } from "@/lib/backup";
import { enc, origin } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) {
    return NextResponse.redirect(
      new URL(`/data-penduduk?warning=${enc("Import database hanya untuk admin.")}`, origin(req)),
      303
    );
  }
  const form = await req.formData();
  const file = form.get("backup");
  if (!(file instanceof File) || !file.name.endsWith(".sql")) {
    return NextResponse.redirect(
      new URL(`/data-penduduk?warning=${enc("Pilih file backup .sql.")}`, origin(req)),
      303
    );
  }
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
  db.addActivity(user ?? "?", "import-db", `Import database — ${counts["residents"] ?? 0} penduduk`);
  const msg =
    `Import selesai: ${counts["residents"] ?? 0} penduduk, ` +
    `${counts["submissions"] ?? 0} submission, ${counts["activity"] ?? 0} aktivitas tercatat.`;
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(msg)}`, origin(req)),
    303
  );
}