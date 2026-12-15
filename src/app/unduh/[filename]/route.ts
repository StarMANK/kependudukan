import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");
const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const { filename } = await params;
  if (filename.includes("\0")) {
    return new NextResponse("Dokumen tidak ditemukan.", { status: 404 });
  }
  const full = path.resolve(GENERATED_DIR, filename);
  const gen = path.resolve(GENERATED_DIR);
  if (path.dirname(full) !== gen || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return new NextResponse("Dokumen tidak ditemukan.", { status: 404 });
  }
  return new NextResponse(fs.readFileSync(full), {
    status: 200,
    headers: {
      "Content-Type": DOCX_TYPE,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}