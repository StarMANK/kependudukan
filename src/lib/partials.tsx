import * as db from "./db.ts";

export const dynamic = "force-dynamic";

type RiwayatRow = {
  id: number;
  tanggal: string | null;
  nomor: number | null;
  nik: string | null;
  doc_filename: string | null;
  payload: Record<string, unknown>;
};

export function fetchBar(resident?: db.ResidentRow) {
  return (
    <>
      <section className="fetch" aria-label="Cari penduduk">
        <div className="fetch-bar">
          <label className="fetch-label" htmlFor="q-resident">Cari penduduk</label>
          <div className="fetch-input">
            <input
              id="q-resident"
              type="search"
              placeholder="Ketik NIK atau nama…"
              autoComplete="off"
              role="combobox"
              aria-expanded="false"
              aria-controls="resident-list"
            />
            <ul id="resident-list" className="resident-list" role="listbox" hidden />
          </div>
          <button type="button" id="manual-toggle" className="btn btn-ghost" aria-pressed="false">
            Isi manual / penduduk baru
          </button>
        </div>
        <p className="fetch-hint">Pilih hasil untuk mengisi formulir otomatis, atau isi
          manual untuk penduduk baru.</p>
      </section>
      {resident && (
        <div className="picked" role="status">
          <strong>{resident["nama"] as string}</strong>
          <span>
            NIK {resident["nik"] as string}
            {resident["no_kk"] ? ` · KK ${resident["no_kk"] as string}` : ""}
          </span>
        </div>
      )}
    </>
  );
}

export function riwayatSection(
  label: string,
  rows: db.ResidentRow[],
  missingDocs: Set<string>
) {
  if (!rows.length) return null;
  const riwayat: RiwayatRow[] = rows.map((r) => ({
    id: Number(r["id"]),
    tanggal: (r["tanggal"] as string | null) ?? null,
    nomor: (r["nomor"] as number | null) ?? null,
    nik: (r["nik"] as string | null) ?? null,
    doc_filename: (r["doc_filename"] as string | null) ?? null,
    payload: JSON.parse(r["payload_json"] as string) as Record<string, unknown>,
  }));
  return (
    <section className="riwayat" aria-labelledby="riwayat-title">
      <h2 id="riwayat-title">Riwayat — {label}</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>No</th><th>Tanggal</th><th>NIK</th><th>Dokumen</th></tr></thead>
          <tbody>
            {riwayat.map((r) => (
              <tr key={r.id}>
                <td className="card-head" data-label="Nama">{(r.payload["nama"] as string) || r.nik}</td>
                <td data-label="Meta" className="cell-meta">No. {r.nomor} · {r.tanggal} · NIK {r.nik}</td>
                <td data-label="Dokumen">
                  {r.doc_filename ? (
                    missingDocs.has(r.doc_filename) ? (
                      <span className="muted" title="File dokumen sudah terhapus dari folder generated">Arsip — file hilang</span>
                    ) : (
                      <a href={`/unduh/${r.doc_filename}`} download>Unduh DOCX</a>
                    )
                  ) : <span className="muted">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}