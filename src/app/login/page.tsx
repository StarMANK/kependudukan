import Link from "next/link";

export const dynamic = "force-dynamic";

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  void searchParams;
  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="40" height="40"><rect width="32" height="32" rx="6" fill="#16324f" /><path d="M8 22V10h4.5a5 5 0 0 1 0 10H12v2H8zm4-6h.5a1 1 0 0 0 0-2H12v2z" fill="#f3f4ef" /><circle cx="22" cy="19" r="3" fill="#2f6b3a" /></svg>
        </div>
        <h1>Desa Masaran</h1>
        <p className="login-sub">Kecamatan Masaran · Kabupaten Sragen</p>
        <form method="post" action="/api/login" className="login-form">
          <label>
            Nama pengguna
            <input name="username" required autoComplete="username" />
          </label>
          <label>
            Kata sandi
            <input name="password" type="password" required autoComplete="current-password" />
          </label>
          <button className="btn btn-primary" type="submit">Masuk</button>
        </form>
        <p className="login-hint">
          <Link href="/">Kembali</Link>
        </p>
      </div>
    </div>
  );
}