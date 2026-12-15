import { NextResponse } from "next/server";
import { dumpSql } from "@/lib/backup";
import { enc } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const sql = dumpSql();
    const today = new Date().toISOString().slice(0, 10);
    return new NextResponse(sql, {
      status: 200,
      headers: {
        "Content-Type": "text/sql; charset=utf-8",
        "Content-Disposition": `attachment; filename="desa-masaran-backup-${today}.sql"`,
      },
    });
  } catch {
    return NextResponse.redirect(
      new URL(`/arsip?msg=${enc("Gagal membuat backup.")}`, "http://localhost:8000"),
      303
    );
  }
}