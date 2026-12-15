import { redirect } from "next/navigation";
import { requireAdmin, makePasswordHash } from "@/lib/auth";
import * as db from "@/lib/db";
import { enc } from "@/lib/pipeline";
import { Flash } from "../layout";
import { ConfirmForm } from "../data-penduduk/confirm-form";

export const dynamic = "force-dynamic";

export default async function PenggunaPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; warning?: string }>;
}) {
  const user = await requireAdmin();
  const sp = await searchParams;
  if (!user) {
    return <div className="flash warn" role="status">Halaman pengguna hanya untuk admin.</div>;
  }
  const users = db.listUsers();
  const activity = db.listActivity(100);

  return (
    <>
      <Flash ok={sp["ok"]} warning={sp["warning"]} />
      <header className="page-head">
        <p className="eyebrow">Administrasi</p>
        <h1>Pengguna</h1>
        <p className="lede">
          {users.length} akun terdaftar — tambah, ubah sandi, atau hapus di bawah.
        </p>
      </header>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Username</th><th>Peran</th><th>Dibuat</th><th>Aksi</th></tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const id = u["id"] as number;
              const username = u["username"] as string;
              const role = u["role"] as string;
              return (
                <tr key={id}>
                  <td className="card-head" data-label="Username">{username}</td>
                  <td data-label="Peran">
                    {role === "admin"
                      ? <span className="badge badge-ok">Admin</span>
                      : <span className="badge">Petugas</span>}
                  </td>
                  <td data-label="Dibuat">{u["created_at"] as string}</td>
                  <td data-label="Aksi">
                    <form action={changePassword} className="inline-form">
                      <input type="hidden" name="id" value={id} />
                      <label className="visually-hidden" htmlFor={`pw-${id}`}>
                        Sandi baru untuk {username}
                      </label>
                      <input
                        id={`pw-${id}`}
                        name="password"
                        type="text"
                        autoComplete="new-password"
                        placeholder="Sandi baru"
                        required
                      />
                      <button className="btn btn-sm" type="submit">Ubah sandi</button>
                    </form>
                    <form action={changeRole} className="inline-form">
                      <input type="hidden" name="id" value={id} />
                      <label className="visually-hidden" htmlFor={`role-${id}`}>
                        Peran untuk {username}
                      </label>
                      <select id={`role-${id}`} name="role" defaultValue={role}>
                        <option value="staff">Petugas</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button className="btn btn-sm" type="submit">Simpan peran</button>
                    </form>
                    <ConfirmForm
                      action={deleteUser}
                      message={`Hapus pengguna ${username}?`}
                    >
                      <input type="hidden" name="id" value={id} />
                      <button className="btn btn-sm btn-ghost" type="submit">Hapus</button>
                    </ConfirmForm>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="riwayat" aria-labelledby="tambah-title">
        <h2 id="tambah-title">Tambah pengguna</h2>
        <form action={addUser} method="post" className="form-card">
          <div className="grid2">
            <label>Username <span className="req">*</span>
              <input name="username" required placeholder="mis. petugas1" />
            </label>
            <label>Kata sandi <span className="req">*</span>
              <input name="password" type="text" required autoComplete="new-password" placeholder="Sandi masuk" />
            </label>
            <label>Peran
              <select name="role" defaultValue="staff">
                <option value="staff">Petugas</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit">Tambah pengguna</button>
          </div>
        </form>
      </section>

      <section className="riwayat" aria-labelledby="aktivitas-title">
        <h2 id="aktivitas-title">Aktivitas terbaru</h2>
        <div className="table-wrap table-wrap-fixed">
          <table className="table">
            <thead>
              <tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Detail</th></tr>
            </thead>
            <tbody>
              {activity.length ? activity.map((a) => (
                <tr key={a["id"] as number}>
                  <td className="mono" data-label="Waktu">{a["created_at"] as string}</td>
                  <td data-label="Pengguna">{a["username"] as string}</td>
                  <td className="mono" data-label="Aksi">{a["action"] as string}</td>
                  <td data-label="Detail">{a["detail"] as string}</td>
                </tr>
              )) : (
                <tr><td colSpan={4} className="muted">Belum ada aktivitas tercatat.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

async function addUser(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) redirect("/login");
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "staff") === "admin" ? "admin" : "staff";
  if (!username || username.includes(" ")) {
    redirect("/pengguna?warning=" + enc("Nama pengguna tidak boleh kosong atau berisi spasi."));
  }
  if (!password) {
    redirect("/pengguna?warning=" + enc("Kata sandi tidak boleh kosong."));
  }
  if (db.userByUsername(username)) {
    redirect("/pengguna?warning=" + enc("Nama pengguna sudah dipakai."));
  }
  db.insertUser(username, makePasswordHash(password), role);
  db.addActivity(admin, "tambah-pengguna", `Tambah pengguna — ${username} (${role === "admin" ? "Admin" : "Petugas"})`);
  redirect("/pengguna?ok=" + enc("Pengguna ditambahkan."));
}

async function changePassword(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) redirect("/login");
  const id = Number(formData.get("id"));
  const password = String(formData.get("password") ?? "");
  if (!password) {
    redirect("/pengguna?warning=" + enc("Kata sandi tidak boleh kosong."));
  }
  const target = db.listUsers().find((u) => (u["id"] as number) === id);
  if (!target) redirect("/pengguna?warning=" + enc("Pengguna tidak ditemukan."));
  db.updateUserPassword(id, makePasswordHash(password));
  db.addActivity(admin, "ubah-sandi", `Ubah sandi — ${target["username"] as string}`);
  redirect("/pengguna?ok=" + enc("Kata sandi diperbarui."));
}

async function changeRole(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) redirect("/login");
  const id = Number(formData.get("id"));
  const role = String(formData.get("role") ?? "staff") === "admin" ? "admin" : "staff";
  const target = db.listUsers().find((u) => (u["id"] as number) === id);
  if (!target) redirect("/pengguna?warning=" + enc("Pengguna tidak ditemukan."));
  if ((target["username"] as string) === admin) {
    redirect("/pengguna?warning=" + enc("Tidak bisa mengubah peran akun sendiri."));
  }
  db.updateUserRole(id, role);
  db.addActivity(admin, "ubah-peran", `Ubah peran — ${target["username"] as string} (${role === "admin" ? "Admin" : "Petugas"})`);
  redirect("/pengguna?ok=" + enc("Peran diperbarui."));
}

async function deleteUser(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) redirect("/login");
  const id = Number(formData.get("id"));
  const target = db.listUsers().find((u) => (u["id"] as number) === id);
  if (!target) redirect("/pengguna?warning=" + enc("Pengguna tidak ditemukan."));
  if ((target["username"] as string) === admin) {
    redirect("/pengguna?warning=" + enc("Tidak bisa menghapus akun sendiri."));
  }
  db.deleteUser(id);
  db.addActivity(admin, "hapus-pengguna", `Hapus pengguna — ${target["username"] as string}`);
  redirect("/pengguna?ok=" + enc("Pengguna dihapus."));
}