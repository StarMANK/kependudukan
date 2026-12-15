import { NextRequest, NextResponse } from "next/server";
import * as ex from "@/lib/excel";
import { enc, origin } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let msg: string;
  try {
    msg = await ex.exportMaster();
  } catch {
    msg = "Gagal export — file master masih terbuka di Excel.";
  }
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(msg)}`, origin(req)),
    303
  );
}