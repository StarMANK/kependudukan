import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";
import * as db from "./db.ts";

const DATA_DIR = path.join(process.cwd(), "data");

export const MASTER_PATH = path.join(DATA_DIR, "DATA PENDUDUK DESA MASARAN.xlsx");
const MASTER_SHEET = "DATA BASE PUSKESMAS";
const POSYANDU_SHEETS = ["sm 1", "SM 2", "sm 3", "SM 5", "SM 6", "SM 7", "SM 8",
  "SM 9", "SM 10", "SM 11"];

const LOGBOOKS: Record<string, string> = {
  datang: path.join(DATA_DIR, "logbooks", "DAFTAR PENDUDUK DATANG.xlsx"),
  pindah: path.join(DATA_DIR, "logbooks", "DAFTAR PENDUDUK PINDAH.xlsx"),
  suk: path.join(DATA_DIR, "logbooks", "SURAT KETERANGAN UMUM.xlsx"),
};

// Logbook title + header layout, matching the original office files.
const LOGBOOK_HEADER_ROW = 5;
const LOGBOOK_TITLES: Record<string, [string, string, string]> = {
  datang: ["DAFTAR PENDUDUK DATANG", "DESA MASARAN", "TAHUN 2027"],
  pindah: ["DAFTAR PENDUDUK PINDAH", "DESA MASARAN", "TAHUN 2027"],
  suk: ["DAFTAR REKAP SURAT KETERANGAN UMUM", "DESA MASARAN", "TAHUN 2027"],
};
const LOGBOOK_HEADERS: Record<string, string[]> = {
  // Column order matches the row payloads the pipeline appends (main.py parity):
  // datang/pindah = [tanggal, no_kk, nik, alamat], suk = [tanggal, nik, nama, rt/rw, keperluan].
  datang: ["NO", "TANGGAL", "NOMOR KK", "NIK", "ALAMAT"],
  pindah: ["NO", "TANGGAL", "NOMOR KK", "NIK", "ALAMAT PINDAH"],
  suk: ["NO", "TANGGAL", "NIK", "NAMA", "RT/RW", "KEPERLUAN"],
};

const HEADER_ROW = 5;

// True when the master xlsx has not been imported yet (fresh install).
export function masterMissing(): boolean {
  return !fs.existsSync(MASTER_PATH);
}

const MASTER_COLS = [
  "timestamp", "posyandu", "alamat_rt", "no_kk", "nama", "nik", "jenis_kelamin",
  "tempat_lahir", "tanggal_lahir", "alamat_kk", "kategori_umur", "agama",
  "pendidikan", "kb", "bpjs",
];

// DB field per master column; timestamp is regenerated at export (None).
const DB_TO_MASTER: Record<string, string | null> = {
  timestamp: null,
  posyandu: "posyandu",
  alamat_rt: "alamat_rt",
  no_kk: "no_kk",
  nama: "nama",
  nik: "nik",
  jenis_kelamin: "jenis_kelamin",
  tempat_lahir: "tempat_lahir",
  tanggal_lahir: "tanggal_lahir",
  alamat_kk: "alamat_kk",
  kategori_umur: "kategori_umur",
  agama: "agama",
  pendidikan: "pendidikan",
  kb: "kb",
  bpjs: "bpjs",
};

const SPARE_FIELDS = new Set(["status"]);

type CellTuple = [string, string, unknown];

// ---------------------------------------------------------------- mutex

// exceljs readFile/writeFile are async; serialise every read-modify-write so
// concurrent requests cannot interleave (single process, chain suffices).
let ioChain: Promise<unknown> = Promise.resolve();

function serialise<T>(fn: () => Promise<T>): Promise<T> {
  const next = ioChain.then(fn, fn);
  ioChain = next.catch(() => undefined);
  return next;
}

// ---------------------------------------------------------------- helpers

export function cleanId(value: unknown): string {
  if (value == null) return "";
  let s = String(value).trim();
  while (s && ["'", "`", "*", ":"].includes(s[0])) s = s.slice(1).trimStart();
  while (s && ["'", "`", "*", ":"].includes(s[s.length - 1])) s = s.slice(0, -1).trimEnd();
  return s;
}

function cleanText(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

function normDate(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof value === "number" && value > 0) {
    const ms = EXCEL_EPOCH_MS + Math.round(value) * 86400000;
    const dt = new Date(ms);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = String(value).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return s;
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return "";
}

// Normalize exceljs cell values: prefer formula cached result, else .text.
function cellValue(cell: ExcelJS.Cell | undefined): unknown {
  if (!cell) return null;
  const v = cell.value as unknown;
  if (v == null) return null;
  if (v instanceof Date) return v;
  // openpyxl returns integer-valued numeric cells as int; exceljs returns
  // float. Python repr uses exponential when the decimal exponent >= 16
  // (v >= 1e16), plain digits otherwise — match that so NIK dedup works.
  if (typeof v === "number") {
    return v >= 1e16 ? v.toExponential() : String(v);
  }
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  const o = v as Record<string, unknown>;
  if ("formula" in o && "result" in o) return o.result ?? null;
  if ("richText" in o) {
    const rt = o.richText as { text: string }[];
    return rt.map((t) => t.text).join("");
  }
  if ("text" in o) return o.text ?? null;
  if ("error" in o) return null;
  return null;
}

// Write a value so Excel keeps NIK/KK as text.
function cellOut(value: unknown): unknown {
  if (value == null || value === "") return null;
  return value;
}

function setText(cell: ExcelJS.Cell, value: unknown): void {
  if (typeof value === "string" && /^\d{15,}$/.test(value)) {
    cell.numFmt = "@";
  }
  cell.value = cellOut(value) as ExcelJS.CellValue;
}

function backupFile(p: string): void {
  if (fs.existsSync(p)) {
    const bak = p + ".bak";
    fs.copyFileSync(p, bak);
    try {
      fs.chmodSync(bak, fs.statSync(p).mode | 0o200);
    } catch { /* best effort */ }
  }
}

async function saveWb(wb: ExcelJS.Workbook, p: string): Promise<void> {
  backupFile(p);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  await wb.xlsx.writeFile(p);
}

async function loadWb(p: string): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(p);
  return wb;
}

// Build a fresh workbook with the standard logbook layout (title rows 1-3,
// header row 5) when the file does not exist yet.
async function createLogbook(target: string): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  const [title, desa, tahun] = LOGBOOK_TITLES[target];
  ws.getCell(1, 1).value = title;
  ws.getCell(2, 1).value = desa;
  ws.getCell(3, 1).value = tahun;
  const headers = LOGBOOK_HEADERS[target];
  headers.forEach((h, i) => {
    const cell = ws.getCell(LOGBOOK_HEADER_ROW, i + 1);
    cell.value = h;
    cell.font = { bold: true };
  });
  return wb;
}

function isLockedErr(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code === "EPERM" || code === "EACCES" || code === "EBUSY";
}

// ---------------------------------------------------------------- import

export async function importMaster(
  wipe = false,
  // exceljs declares its own structural `Buffer extends ArrayBuffer`;
  // node's Buffer satisfies it, and this avoids the @types/node clash.
  buf?: ArrayBuffer
): Promise<Record<string, unknown>> {
  if (!buf && masterMissing()) {
    throw new Error(
      "File Excel master belum ada. Salin 'DATA PENDUDUK DESA MASARAN.xlsx' ke folder data/ lalu klik Re-import master."
    );
  }
  return serialise(async () => {
    const wb = new ExcelJS.Workbook();
    if (buf) {
      await wb.xlsx.load(buf);
    } else {
      await wb.xlsx.readFile(MASTER_PATH);
    }
    if (wipe) db.db().exec("DELETE FROM residents");

    let imported = 0;
    let duplicated = 0;
    let skipped = 0;
    const seen = new Set<string>();
    const sheets = [MASTER_SHEET, ...POSYANDU_SHEETS.filter((s) => wb.getWorksheet(s))];

    for (const sheetName of sheets) {
      const ws = wb.getWorksheet(sheetName)!;
      // SM 10 data rows omit the POSYANDU column; detect from first data row.
      let off = 0;
      if (sheetName !== MASTER_SHEET) {
        const first = ws.getRow(2);
        const c1 = String(cellValue(first.getCell(1)) || "").toUpperCase();
        const c2 = String(cellValue(first.getCell(2)) || "").toUpperCase();
        if (!c1.includes("SM") && !c2.includes("SM")) off = -1;
      }
      ws.eachRow({ includeEmpty: true }, (row, r) => {
        if (r < 2) return;
        const vals: unknown[] = [];
        for (let c = 1; c <= 16; c++) vals.push(cellValue(row.getCell(c)));
        const nik = cleanId(vals[5 + off]);
        const nama = cleanId(vals[4 + off]);
        if (!nik && !nama) { skipped++; return; }
        if (!nik) { skipped++; return; }
        if (seen.has(nik)) { duplicated++; return; }
        seen.add(nik);
        const posyandu = off === 0 ? cleanText(vals[1]) : sheetName.toUpperCase();
        const data: Record<string, unknown> = {
          nik,
          no_kk: cleanId(vals[3 + off]),
          nama,
          jenis_kelamin: cleanText(vals[6 + off]),
          tempat_lahir: cleanText(vals[7 + off]),
          tanggal_lahir: normDate(vals[8 + off]),
          posyandu,
          alamat_rt: cleanText(vals[2 + off]),
          alamat_kk: cleanText(vals[9 + off]),
          kategori_umur: cleanText(vals[10 + off]),
          agama: cleanText(vals[11 + off]),
          pendidikan: cleanText(vals[12 + off]),
          kb: cleanText(vals[13 + off]),
          bpjs: cleanText(vals[14 + off]),
          source_sheet: sheetName,
        };
        // status lives in the master's spare column 16; read it back so
        // re-import doesn't reset PINDAH.
        if (off === 0 && vals.length > 15) {
          const status = cleanText(vals[15]);
          if (status) data["status"] = status;
        }
        db.insertResident(data);
        imported++;
      });
    }

    db.setSetting("last_import", db.now());
    return { imported, duplicated, skipped, wiped: wipe };
  });
}

// ---------------------------------------------------------------- export

function stampNow(): string {
  const d = new Date();
  const hh = String(d.getHours() % 12 || 12).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const ap = d.getHours() < 12 ? "AM" : "PM";
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${dd} ${hh}:${mm}:${ss} ${ap}`;
}

// Create a fresh master workbook with the standard sheet + header row when
// the file does not exist yet (first export after a fresh install).
function createMaster(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(MASTER_SHEET);
  MASTER_COLS.forEach((h, i) => {
    const cell = ws.getCell(1, i + 1);
    cell.value = h.toUpperCase();
    cell.font = { bold: true };
  });
  // Spare column 16 holds status (PINDAH) — not a MASTER_COLS entry.
  const spare = ws.getCell(1, 16);
  spare.value = "STATUS";
  spare.font = { bold: true };
  return wb;
}

export async function exportMaster(): Promise<string> {
  return serialise(async () => {
    const wb = fs.existsSync(MASTER_PATH) ? await loadWb(MASTER_PATH) : createMaster();
    const ws = wb.getWorksheet(MASTER_SHEET)!;
    if (ws.rowCount > 1) ws.spliceRows(2, ws.rowCount - 1);
    const rows = db.db().prepare("SELECT * FROM residents ORDER BY id").all() as Record<string, unknown>[];
    const stamp = stampNow();
    let r = 1;
    for (const row of rows) {
      r += 1;
      for (let ci = 0; ci < MASTER_COLS.length; ci++) {
        const key = MASTER_COLS[ci];
        const field = DB_TO_MASTER[key];
        const value = field == null ? stamp : row[field];
        setText(ws.getCell(r, ci + 1), value);
      }
      const status = row["status"];
      if (status && status !== "AKTIF") setText(ws.getCell(r, 16), status);
    }
    await saveWb(wb, MASTER_PATH);
    return `${rows.length} baris diekspor ke ${path.basename(MASTER_PATH)}`;
  });
}

// ---------------------------------------------------------------- logbooks

function findFirstEmptyRow(ws: ExcelJS.Worksheet): number {
  let last = HEADER_ROW;
  for (let r = HEADER_ROW + 1; r <= ws.rowCount; r++) {
    let nonEmpty = false;
    for (let c = 1; c <= 6; c++) {
      const v = cellValue(ws.getCell(r, c));
      if (v !== null && v !== "") { nonEmpty = true; break; }
    }
    if (nonEmpty) last = r;
  }
  return last + 1;
}

function lastNumber(ws: ExcelJS.Worksheet): number {
  let last = 0;
  for (let r = HEADER_ROW + 1; r <= ws.rowCount; r++) {
    const v = cellValue(ws.getCell(r, 1));
    if (typeof v === "number") last = Math.trunc(v);
  }
  return last;
}

export async function appendLogbook(target: string, rowValues: unknown[]): Promise<void> {
  return serialise(async () => {
    const p = LOGBOOKS[target];
    // Fresh install: create the logbook with the standard layout on first use.
    const wb = fs.existsSync(p) ? await loadWb(p) : await createLogbook(target);
    const ws = wb.worksheets[0];
    const r = findFirstEmptyRow(ws);
    const no = lastNumber(ws) + 1;
    ws.getCell(r, 1).value = no;
    for (let ci = 0; ci < rowValues.length; ci++) {
      ws.getCell(r, ci + 2).value = rowValues[ci] as ExcelJS.CellValue;
    }
    await saveWb(wb, p);
  });
}

// ---------------------------------------------------------------- master cells

export async function updateMasterCells(cells: CellTuple[]): Promise<void> {
  const filtered = cells.filter(([, f]) => MASTER_COLS.includes(f) || SPARE_FIELDS.has(f)) as CellTuple[];
  if (!filtered.length) return;
  if (masterMissing()) return; // nothing to update before the first import
  return serialise(async () => {
    const wb = await loadWb(MASTER_PATH);
    const ws = wb.getWorksheet(MASTER_SHEET)!;
    const cols: Record<string, number> = {};
    for (const [, f] of filtered) {
      cols[f] = MASTER_COLS.includes(f) ? MASTER_COLS.indexOf(f) + 1 : 16;
    }
    const rowOf = new Map<string, number>();
    for (let r = 2; r <= ws.rowCount; r++) {
      const nik = cleanId(cellValue(ws.getCell(r, 6)));
      if (nik && !rowOf.has(nik)) rowOf.set(nik, r);
    }
    for (const [nik, field, value] of filtered) {
      const r = rowOf.get(nik);
      if (r) setText(ws.getCell(r, cols[field]), value);
    }
    await saveWb(wb, MASTER_PATH);
  });
}

function applyCellsToDb(cells: CellTuple[]): void {
  const fields = new Set<string>(db.RESIDENT_FIELDS);
  for (const [nik, field, value] of cells) {
    if (!fields.has(field)) continue;
    if (!db.residentByNik(nik)) continue;
    db.updateResident(nik, { [field]: value });
  }
}

// ---------------------------------------------------------------- queue ops

async function runOp(target: string, op: string, payload: Record<string, unknown>): Promise<void> {
  if (target === "master") {
    if (masterMissing()) return; // nothing to write before the first import
    if (op === "upsert_resident") {
      const nik = payload["nik"] as string;
      const data = payload["data"] as Record<string, unknown>;
      await serialise(async () => {
        const wb = await loadWb(MASTER_PATH);
        const ws = wb.getWorksheet(MASTER_SHEET)!;
        let found = false;
        for (let r = 2; r <= ws.rowCount; r++) {
          if (cleanId(cellValue(ws.getCell(r, 6))) === nik) {
            found = true;
            for (let ci = 0; ci < MASTER_COLS.length; ci++) {
              const f = DB_TO_MASTER[MASTER_COLS[ci]];
              if (f && f in data) setText(ws.getCell(r, ci + 1), data[f]);
            }
            break;
          }
        }
        if (!found) {
          const r = ws.rowCount + 1;
          ws.getCell(r, 1).value = stampNow();
          for (let ci = 0; ci < MASTER_COLS.length; ci++) {
            const f = DB_TO_MASTER[MASTER_COLS[ci]];
            if (f) setText(ws.getCell(r, ci + 1), data[f] ?? null);
          }
        }
        await saveWb(wb, MASTER_PATH);
      });
    } else if (op === "update_master_cell") {
      await updateMasterCells([[payload["nik"] as string, payload["field"] as string, payload["value"]]]);
    } else {
      throw new Error(`unknown master op ${op}`);
    }
  } else if (target in LOGBOOKS) {
    await appendLogbook(target, payload["row"] as unknown[]);
  } else {
    throw new Error(`unknown target ${target}`);
  }
}

export async function tryWrite(target: string, op: string, payload: Record<string, unknown>): Promise<boolean> {
  try {
    await runOp(target, op, payload);
    return true;
  } catch (err) {
    if (isLockedErr(err)) {
      db.enqueue(target, op, payload);
      return false;
    }
    // parity with Python: any write error enqueues
    db.enqueue(target, op, payload);
    return false;
  }
}

export async function tryWriteCells(cells: CellTuple[]): Promise<boolean> {
  try {
    await updateMasterCells(cells);
    return true;
  } catch {
    for (const [nik, field, value] of cells) {
      db.enqueue("master", "update_master_cell", { nik, field, value });
    }
    return false;
  }
}

export async function retrySync(): Promise<{ done: number; failed: number; errors: string[] }> {
  let failed = 0;
  const errors: string[] = [];
  const queue = db.claimQueue();
  let i = 0;
  let doneCount = 0;
  while (i < queue.length) {
    const q = queue[i];
    const payload = JSON.parse(q["payload_json"] as string) as Record<string, unknown>;
    // merge a run of master update_master_cell ops into one save
    if (q["target"] === "master" && q["op"] === "update_master_cell") {
      const cells: CellTuple[] = [[payload["nik"] as string, payload["field"] as string, payload["value"]]];
      const ids: number[] = [Number(q["id"])];
      let j = i + 1;
      while (j < queue.length && queue[j]["target"] === "master" && queue[j]["op"] === "update_master_cell") {
        const pj = JSON.parse(queue[j]["payload_json"] as string) as Record<string, unknown>;
        cells.push([pj["nik"] as string, pj["field"] as string, pj["value"]]);
        ids.push(Number(queue[j]["id"]));
        j += 1;
      }
      // collapse duplicate (nik, field): the LAST queued value wins
      const dedup = new Map<string, CellTuple>();
      for (const [nik, field, value] of cells) dedup.set(`${nik}\u0000${field}`, [nik, field, value]);
      const merged = [...dedup.values()];
      try {
        await updateMasterCells(merged);
        applyCellsToDb(merged);
        for (const qid of ids) db.markQueueDone(qid);
        doneCount += ids.length;
      } catch {
        for (const qid of ids) db.markQueueError(qid, "file masih terbuka di Excel");
        failed += ids.length;
        errors.push(`master x${ids.length}: file terkunci`);
      }
      i = j;
      continue;
    }
    try {
      await runOp(q["target"] as string, q["op"] as string, payload);
      db.markQueueDone(Number(q["id"]));
      doneCount += 1;
    } catch {
      db.markQueueError(Number(q["id"]), "file masih terbuka di Excel");
      failed += 1;
      errors.push(`#${q["id"]} ${q["target"]}: file terkunci`);
    }
    i += 1;
  }
  return { done: doneCount, failed, errors };
}