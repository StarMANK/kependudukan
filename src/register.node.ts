import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");
const SEED_DIR = path.join(process.cwd(), "data-seed");
const BACKUP_INTERVAL_MS = 48 * 3600 * 1000;

function seedData(): void {
  if (fs.existsSync(path.join(DATA_DIR, "desa_masaran.db"))) return;
  if (!fs.existsSync(SEED_DIR)) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const copy = (from: string, to: string) => {
    const stat = fs.statSync(from);
    if (stat.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      for (const name of fs.readdirSync(from)) copy(path.join(from, name), path.join(to, name));
    } else if (!fs.existsSync(to)) {
      fs.copyFileSync(from, to);
    }
  };
  copy(SEED_DIR, DATA_DIR);
}

export async function registerNode(): Promise<void> {
  seedData();
  const db = require("./lib/db");
  const { seedAdmin } = require("./lib/auth");
  const { runBackup } = require("./lib/backup");
  db.db(); // opens connection + runs SCHEMA
  seedAdmin();
  setTimeout(() => {
    try {
      runBackup();
    } catch (err) {
      console.error("[backup] initial run failed:", err);
    }
  }, 10_000);
  setInterval(() => {
    try {
      runBackup();
    } catch (err) {
      console.error("[backup] scheduled run failed:", err);
    }
  }, BACKUP_INTERVAL_MS);
  console.log("[kependudukan] registered: schema ok, admin seeded, backup every 48h");
}