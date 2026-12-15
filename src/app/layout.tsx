import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
import * as db from "@/lib/db";
import * as ex from "@/lib/excel";
import { LogoutButton } from "./logout-button";
import "./app.css";

export const metadata: Metadata = {
  title: "Kependudukan — Desa Masaran",
  description:
    "Aplikasi pencatatan data kependudukan Desa Masaran: datang, pindah, perubahan data, dan surat keterangan.",
};

const NAV = [
  { key: "home", href: "/", label: "Beranda" },
  { key: "kependudukan", href: "/kependudukan", label: "Kependudukan" },
  { key: "arsip", href: "/arsip", label: "Arsip" },
  { key: "data", href: "/data-penduduk", label: "Data Penduduk" },
  { key: "pengguna", href: "/pengguna", label: "Pengguna" },
];

const FORM_SLUGS = ["pindah", "perubahan-data", "datang", "surat-keterangan-umum", "surat-keterangan"];

function tabActive(active: string, key: string): boolean {
  return active === key || (key === "kependudukan" && FORM_SLUGS.includes(active));
}

function TabIcon({ kind }: { kind: string }) {
  if (kind === "home") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></svg>
    );
  }
  if (kind === "arsip") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v12h14V8" /><path d="M10 12h4" /></svg>
    );
  }
  if (kind === "kependudukan") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3v4a1 1 0 0 0 1 1h4" /><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" /><path d="M9 13h6" /><path d="M9 17h4" /></svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18 14.5c2.4.8 4 2.9 4 5.5" /></svg>
  );
}

function activeFromPath(pathname: string): string {
  if (pathname === "/") return "home";
  if (pathname.startsWith("/kependudukan")) return "kependudukan";
  if (pathname.startsWith("/arsip")) return "arsip";
  if (pathname.startsWith("/data-penduduk")) return "data";
  if (pathname.startsWith("/pengguna")) return "pengguna";
  return "";
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  if (!user) {
    return (
      <html lang="id">
        <body>{children}</body>
      </html>
    );
  }
  const counts = db.counts();
  const pending = Number(counts["pending_sync"] ?? 0);
  const noMaster = ex.masterMissing();
  const h = await headers();
  const pathname = h.get("x-pathname") ?? "";
  const active = activeFromPath(pathname);
  return (
    <Shell pending={pending} active={active} noMaster={noMaster} isAdmin={user === "admin"}>
      {children}
    </Shell>
  );
}

export function Flash({
  msg,
  ok,
  warning,
  doc,
}: {
  msg?: string;
  ok?: string;
  warning?: string;
  doc?: string;
}) {
  return (
    <>
      {msg && <div className="flash ok" role="status">{msg}</div>}
      {ok && <div className="flash ok" role="status">{ok}</div>}
      {warning && (
        <div className="flash warn" role="status">{warning}
          <form method="post" action="/api/sync/retry" className="inline-form">
            <button className="btn btn-sm" type="submit">Coba sinkron lagi</button>
          </form>
        </div>
      )}
      {doc && (
        <div className="flash doc" role="status">
          Dokumen siap: <a className="doclink" href={`/unduh/${doc}`} download>{doc}</a>
          <a className="btn btn-sm" href={`/unduh/${doc}`} download>Unduh DOCX</a>
        </div>
      )}
    </>
  );
}

function Shell({
  children,
  pending,
  active,
  noMaster,
  isAdmin,
}: {
  children: React.ReactNode;
  pending: number;
  active: string;
  noMaster: boolean;
  isAdmin: boolean;
}) {
  const act = active;
  const nav = NAV.filter(({ key }) => key !== "pengguna" || isAdmin);
  return (
    <html lang="id">
      <head>
        <link
          rel="icon"
          href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%2316324f'/%3E%3Cpath d='M8 22V10h4.5a5 5 0 0 1 0 10H12v2H8zm4-6h.5a1 1 0 0 0 0-2H12v2z' fill='%23f3f4ef'/%3E%3Ccircle cx='22' cy='19' r='3' fill='%232f6b3a'/%3E%3C/svg%3E"
        />
      </head>
      <body>
        <a className="skip" href="#main">Langsung ke konten</a>
        <div className="shell">
          <aside className="sidebar" aria-label="Navigasi utama">
            <div className="brand">
              <div className="brand-mark" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="34" height="34"><rect width="32" height="32" rx="6" fill="#f3f4ef" /><path d="M8 22V10h4.5a5 5 0 0 1 0 10H12v2H8zm4-6h.5a1 1 0 0 0 0-2H12v2z" fill="#16324f" /><circle cx="22" cy="19" r="3" fill="#2f6b3a" /></svg>
              </div>
              <div className="brand-text">
                <strong>Desa Masaran</strong>
                <span>Kec. Masaran · Kab. Sragen</span>
              </div>
            </div>
            <nav id="main-nav">
              {nav.map(({ key, href, label }) => (
                <Link
                  key={key}
                  href={href}
                  className={`nav-link${act === key ? " active" : ""}`}
                  aria-current={act === key ? "page" : undefined}
                >
                  {label}
                </Link>
              ))}
            </nav>
            <div className="sidebar-foot">
              {noMaster ? (
                <div className="sync-state pending">
                  <span className="dot" aria-hidden="true" />
                  Master belum diimpor
                </div>
              ) : pending ? (
                <div className="sync-state pending">
                  <span className="dot" aria-hidden="true" />
                  {pending} antrean Excel
                </div>
              ) : (
                <div className="sync-state ok"><span className="dot" aria-hidden="true" /> Excel tersinkron</div>
              )}
              <LogoutButton />
              <p className="colophon">Internal · @desa_masaran_sragen</p>
            </div>
          </aside>
          <main id="main" className="content">
            {children}
          </main>
          <nav className="tabbar" aria-label="Navigasi utama">
            {nav.map(({ key, href, label }) => (
              <Link
                key={key}
                href={href}
                className={`tab-item${tabActive(act, key) ? " active" : ""}`}
                aria-current={tabActive(act, key) ? "page" : undefined}
              >
                <span className="tab-icon" aria-hidden="true">
                  <TabIcon kind={key} />
                </span>
                <span className="tab-label">{label}</span>
              </Link>
            ))}
          </nav>
          <script src="/app.js" defer />
        </div>
      </body>
    </html>
  );
}