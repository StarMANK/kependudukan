import { NextRequest, NextResponse } from "next/server";
import * as ex from "@/lib/excel";
import { enc, origin } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let result: { done: number; failed: number; errors: string[] };
  try {
    result = await ex.retrySync();
  } catch (err) {
    result = { done: 0, failed: 0, errors: [`${(err as Error).name}: ${(err as Error).message.slice(0, 80)}`] };
  }
  const parts: string[] = [];
  if (result.done) parts.push(`${result.done} perubahan tersinkron ke Excel.`);
  if (result.failed) parts.push(`${result.failed} masih terkunci — coba lagi nanti.`);
  for (const err of result.errors.slice(0, 3)) parts.push(err);
  if (!parts.length) parts.push("Tidak ada antrean sync.");
  return NextResponse.redirect(
    new URL(`/data-penduduk?msg=${enc(parts.join(" "))}`, origin(req)),
    303
  );
}