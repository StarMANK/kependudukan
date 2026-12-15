export function LogoutButton() {
  return (
    <form method="post" action="/api/login" className="inline-form">
      <input type="hidden" name="_method" value="delete" />
      <button className="btn btn-sm btn-ghost" type="submit">Keluar</button>
    </form>
  );
}