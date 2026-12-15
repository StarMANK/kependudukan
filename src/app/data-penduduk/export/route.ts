import { NextResponse } from "next/server";
import * as ex from "@/lib/excel";
import { enc } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST() {
  let msg: string;
  try {
    msg = await ex.exportMaster();
  } catch {
    msg = "Gagal export — file master masih terbuka di Excel.";
  }
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(msg)}`, "http://localhost:8000"),
    303
  );
}