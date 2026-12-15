import { NextResponse } from "next/server";
import * as ex from "@/lib/excel";
import { enc } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST() {
  const summary = await ex.importMaster(true);
  const msg = `Re-import selesai: ${summary["imported"]} penduduk dimuat, ` +
    `${summary["duplicated"]} duplikat dilewati, ${summary["skipped"]} baris kosong.`;
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(msg)}`, "http://localhost:8000"),
    303
  );
}