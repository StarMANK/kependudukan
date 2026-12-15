import crypto from "node:crypto";
import { cookies } from "next/headers";
import * as db from "./db.ts";

const COOKIE = "session";
const TTL_MS = 30 * 24 * 3600 * 1000;

function secret(): string {
  return process.env.SESSION_SECRET ?? "dev-secret";
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

export function makePasswordHash(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  return `scrypt:${salt}:${hashPassword(password, salt)}`;
}

export function seedAdmin(): void {
  const d = db.db();
  const row = d.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number };
  if (row.n > 0) return;
  const password = process.env.ADMIN_PASSWORD ?? "desa";
  const salt = crypto.randomBytes(16).toString("hex");
  d.prepare(
    "INSERT INTO users (username, password_hash, role, created_at) VALUES (?,?,?,?)"
  ).run("admin", `scrypt:${salt}:${hashPassword(password, salt)}`, "admin", db.now());
}

export function verifyUser(username: string, password: string): boolean {
  const row = db.db().prepare("SELECT password_hash FROM users WHERE username=?").get(username) as
    { password_hash: string } | undefined;
  if (!row) return false;
  const [scheme, salt, hash] = row.password_hash.split(":");
  if (scheme !== "scrypt") return false;
  const candidate = hashPassword(password, salt);
  const a = Buffer.from(candidate);
  const b = Buffer.from(hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sign(value: string): string {
  return crypto.createHmac("sha256", secret()).update(value).digest("hex");
}

export function makeSessionCookie(username: string): string {
  const expires = Date.now() + TTL_MS;
  const payload = `${username}|${expires}`;
  return `${COOKIE}=${payload}|${sign(payload)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(TTL_MS / 1000)}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function requireUser(): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  if (!raw) return null;
  const parts = raw.split("|");
  if (parts.length !== 3) return null;
  const [username, expires, sig] = parts;
  if (Number(expires) < Date.now()) return null;
  const payload = `${username}|${expires}`;
  if (sign(payload) !== sig) return null;
  return username;
}

export async function requireAdmin(): Promise<string | null> {
  const u = await requireUser();
  return u === "admin" ? u : null;
}