import { NextRequest, NextResponse } from "next/server";
import * as db from "@/lib/db";
import * as ex from "@/lib/excel";
import { requireUser } from "@/lib/auth";
import { enc, origin } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const summary = await ex.importMaster(true);
  db.addActivity(user ?? "?", "reimport", `Re-import master — ${summary["imported"]} penduduk`);
  const msg = `Re-import selesai: ${summary["imported"]} penduduk dimuat, ` +
    `${summary["duplicated"]} duplikat dilewati, ${summary["skipped"]} baris kosong.`;
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(msg)}`, origin(req)),
    303
  );
}