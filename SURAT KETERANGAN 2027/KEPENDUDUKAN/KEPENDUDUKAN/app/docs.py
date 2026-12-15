"""DOCX templates + fill.

Templates are built once with python-docx (build_templates) and committed;
each carries {{placeholder}} tokens. fill() substitutes them run-by-run and
saves to app/generated/.
"""
import json
import re
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt

from . import db

APP_DIR = Path(__file__).resolve().parent
TEMPLATE_DIR = APP_DIR / "templates"
GENERATED_DIR = APP_DIR / "generated"


def _r(row, field, default="-"):
    """Resident field or fallback when the resident is unknown (manual entry)."""
    v = row[field] if row is not None else None
    return v if v not in (None, "") else default


MONTHS_ID = ["", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
             "Juli", "Agustus", "September", "Oktober", "November", "Desember"]


def tanggal_id(d: date) -> str:
    return f"{d.day} {MONTHS_ID[d.month]} {d.year}"


# ------------------------------------------------------------------ build

def _p(doc, text="", align=None, bold=False, size=11, space_after=0):
    par = doc.add_paragraph()
    if align == "center":
        par.alignment = WD_ALIGN_PARAGRAPH.CENTER
    elif align == "right":
        par.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    par.paragraph_format.space_after = Pt(space_after)
    run = par.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    run.font.name = "Times New Roman"
    return par


def _kv(par, label, value):
    r = par.add_run(label)
    r.font.size = Pt(11); r.font.name = "Times New Roman"
    v = par.add_run(value)
    v.font.size = Pt(11); v.font.name = "Times New Roman"
    return par


def _set_cell(cell, text, bold=False, align=None, size=11):
    cell.text = ""
    par = cell.paragraphs[0]
    if align == "center":
        par.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = par.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    run.font.name = "Times New Roman"


def build_sukum():
    doc = Document()
    for s in doc.sections:
        s.top_margin = Pt(36); s.bottom_margin = Pt(36)
    # letterhead (mirror of SUKET.rtf)
    _p(doc, "PEMERINTAH KABUPATEN SRAGEN", align="center", bold=True, size=14)
    _p(doc, "KECAMATAN : MASARAN", align="center", bold=True, size=12)
    _p(doc, "DESA/KELURAHAN : MASARAN", align="center", bold=True, size=12)
    t = doc.add_table(rows=1, cols=2)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_cell(t.cell(0, 0), "No. Kode Desa / Kelurahan :\n\t33143 / 2008")
    _set_cell(t.cell(0, 1), "KETERANGAN\nPENGANTAR\nNomor : {{nomor}}")
    _p(doc, "", space_after=6)
    _p(doc, "Yang bertanda tangan dibawah ini, menerangkan bahwa :", size=11)
    fields = [
        ("1.", "Nama", "{{nama}}"),
        ("2.", "Tempat & tanggal lahir", "{{ttl}}"),
        ("3.", "Kewarganegaraan & Agama", "{{kewarganegaraan}}"),
        ("4.", "Pekerjaan", "{{pekerjaan}}"),
        ("5.", "Tempat tinggal", "{{tempat_tinggal}}"),
        ("6.", "Surat bukti diri", "{{ktp_kk}}"),
        ("7.", "Status perkawinan", "{{status_kawin}}"),
        ("8.", "Keperluan", "{{keperluan}}"),
        ("9.", "Berlaku mulai", "{{berlaku}}"),
        ("10.", "Keterangan lain-lain*)", "{{keterangan_lain}}"),
    ]
    for num, label, value in fields:
        par = _p(doc, "", space_after=2)
        par.add_run(f" {num} ")
        _kv(par, label + " : ", value)
    _p(doc, "", space_after=6)
    _p(doc, "Demikian untuk menjadikan maklum bagi yang berkepentingan.", space_after=10)
    # signatures
    st = doc.add_table(rows=2, cols=2)
    st.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_cell(st.cell(0, 0), "Nomor   : -")
    _set_cell(st.cell(0, 1), "Tanggal : -")
    _set_cell(st.cell(1, 0), "Tanda tangan pemegang\n\n\n{{nama}}")
    _set_cell(st.cell(1, 1),
              "{{tempat_tanggal}}, {{tanggal}}\nKepala Desa MASARAN\n\n\n"
              "YULIANTO PUJI RAHARJO")
    _p(doc, "", space_after=4)
    _p(doc, "Catatan : *) Apabila ruangan ini tidak mencukupi, harap ditulis "
            "sebaliknya, dan dibubuhi stempel Desa/Kelurahan.", size=9)
    doc.save(TEMPLATE_DIR / "suk_umum.docx")


def build_f103():
    doc = Document()
    for s in doc.sections:
        s.top_margin = Pt(40); s.bottom_margin = Pt(40)
    _p(doc, "FORMULIR PENDAFTARAN PERPINDAHAN PENDUDUK  F-1.03",
       align="center", bold=True, size=12)
    _p(doc, "Perhatian: Harap diisi dengan huruf cetak dan menggunakan tinta hitam.",
       align="center", size=9)
    _p(doc, "", space_after=4)
    numbered = [
        ("1.", "No KK", "{{no_kk}}"),
        ("2.", "Nama Lengkap Pemohon", "{{nama}}"),
        ("3.", "NIK", "{{nik}}"),
        ("4.", "Jenis Permohonan", "{{jenis_permohonan}}"),
        ("5.", "Alamat Asal", "{{alamat_asal}}"),
        ("6.", "Klasifikasi Kepindahan", "{{klasifikasi}}"),
        ("7.", "Alamat Pindah", "{{alamat_pindah}}"),
        ("8.", "Alasan Pindah", "{{alasan}}"),
        ("9.", "Jenis Kepindahan", "{{jenis_kepindahan}}"),
        ("10.", "Anggota Keluarga", "{{status_anggota}}"),
    ]
    for num, label, value in numbered:
        par = _p(doc, "", space_after=2)
        par.add_run(f" {num} ")
        _kv(par, label + " : ", value)
    _p(doc, " 11. Anggota Keluarga yang Pindah :", space_after=2)
    t = doc.add_table(rows=4, cols=4)
    t.style = "Table Grid"
    for ci, h in enumerate(["NO", "NIK", "NAMA LENGKAP", "SHDK"]):
        _set_cell(t.cell(0, ci), h, bold=True, align="center")
    for r in range(1, 4):
        _set_cell(t.cell(r, 0), str(r))
        _set_cell(t.cell(r, 1), "{{anggota_nik_%d}}" % r)
        _set_cell(t.cell(r, 2), "{{anggota_nama_%d}}" % r)
        _set_cell(t.cell(r, 3), "{{anggota_shdk_%d}}" % r)
    _p(doc, "", space_after=4)
    _p(doc, "12. Rencana Pindah Tanggal : {{tanggal}}", space_after=10)
    st = doc.add_table(rows=2, cols=2)
    st.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_cell(st.cell(0, 0), "Sragen, {{tanggal_pindah}}")
    _set_cell(st.cell(0, 1), "Mengetahui,\nPemohon,\n\n\n\n{{nama}}")
    _set_cell(st.cell(1, 0), "")
    _set_cell(st.cell(1, 1), "Kepala Dinas Kependudukan dan Pencatatan Sipil\n"
                             "Kabupaten Sragen\n\n\n\n_____________________\nNIP.")
    doc.save(TEMPLATE_DIR / "f103_pindah.docx")


def build_f106():
    doc = Document()
    for s in doc.sections:
        s.top_margin = Pt(40); s.bottom_margin = Pt(40)
    _p(doc, "F-1.06", align="right", bold=True, size=11)
    _p(doc, "SURAT PERNYATAAN PERUBAHAN ELEMEN DATA KEPENDUDUKAN",
       align="center", bold=True, size=12)
    _p(doc, "", space_after=4)
    _p(doc, "Yang bertanda tangan di bawah ini:", space_after=4)
    ident = doc.add_table(rows=4, cols=2)
    ident.style = "Table Grid"
    _set_cell(ident.cell(0, 0), "Nama lengkap")
    _set_cell(ident.cell(0, 1), "{{nama}}")
    _set_cell(ident.cell(1, 0), "NIK")
    _set_cell(ident.cell(1, 1), "{{nik}}")
    _set_cell(ident.cell(2, 0), "Nomor KK")
    _set_cell(ident.cell(2, 1), "{{no_kk}}")
    _set_cell(ident.cell(3, 0), "Alamat rumah dengan rincian KK sebagai berikut")
    _set_cell(ident.cell(3, 1), "{{alamat}}")
    rt = doc.add_table(rows=2, cols=4)
    rt.style = "Table Grid"
    for ci, h in enumerate(["No", "Nama", "NIK", "SHDK / Keterangan"]):
        _set_cell(rt.cell(0, ci), h, bold=True, align="center")
    _set_cell(rt.cell(1, 0), "1")
    _set_cell(rt.cell(1, 1), "{{nama}}")
    _set_cell(rt.cell(1, 2), "{{nik}}")
    _set_cell(rt.cell(1, 3), "-")
    _p(doc, "", space_after=4)
    _p(doc, "menyatakan bahwa data elemen data kependudukan saya dan anggota "
            "keluarga saya telah berubah dengan rincian:", space_after=6)
    _p(doc, "A. Pendidikan dan Pekerjaan:", bold=True, space_after=2)
    a = doc.add_table(rows=2, cols=7)
    a.style = "Table Grid"
    heads = ["No", "Pendidikan Terakhir (Semula)", "Pendidikan Terakhir (Menjadi)",
             "Pekerjaan (Semula)", "Pekerjaan (Menjadi)", "Keterangan",
             "Dasar Perubahan"]
    for ci, h in enumerate(heads):
        _set_cell(a.cell(0, ci), h, bold=True, align="center", size=9)
    _set_cell(a.cell(1, 0), "1", align="center")
    _set_cell(a.cell(1, 1), "{{pendidikan_semula}}")
    _set_cell(a.cell(1, 2), "{{pendidikan_menjadi}}")
    _set_cell(a.cell(1, 3), "{{pekerjaan_semula}}")
    _set_cell(a.cell(1, 4), "{{pekerjaan_menjadi}}")
    _set_cell(a.cell(1, 5), "{{keterangan}}")
    _set_cell(a.cell(1, 6), "{{dasar_perubahan}}")
    _p(doc, "", space_after=4)
    _p(doc, "B. Agama dan Perubahan Lainnya:", bold=True, space_after=2)
    b = doc.add_table(rows=2, cols=7)
    b.style = "Table Grid"
    for ci, h in enumerate(heads[:1] + ["Agama (Semula)", "Agama (Menjadi)",
                                        "Lainnya (Semula)", "Lainnya (Menjadi)",
                                        "Keterangan", "Dasar Perubahan"]):
        _set_cell(b.cell(0, ci), h, bold=True, align="center", size=9)
    _set_cell(b.cell(1, 0), "1", align="center")
    _set_cell(b.cell(1, 1), "{{agama_semula}}")
    _set_cell(b.cell(1, 2), "{{agama_menjadi}}")
    _set_cell(b.cell(1, 3), "-")
    _set_cell(b.cell(1, 4), "{{perubahan_lainnya}}")
    _set_cell(b.cell(1, 5), "{{keterangan}}")
    _set_cell(b.cell(1, 6), "{{dasar_perubahan}}")
    _p(doc, "", space_after=4)
    _p(doc, "Terlampir disampaikan fotokopi berkas-berkas yang terkait dengan "
            "perubahan elemen data tersebut.", space_after=8)
    _p(doc, "Demikian Surat Pernyataan ini saya buat dengan sebenarnya, apabila "
            "dalam keterangan yang saya berikan terdapat hal-hal yang tidak "
            "berdasarkan keadaan yang sebenarnya, saya bersedia dikenakan sanksi "
            "sesuai dengan ketentuan peraturan perundang-undangan yang berlaku.",
       space_after=10)
    st = doc.add_table(rows=1, cols=1)
    st.alignment = WD_TABLE_ALIGNMENT.RIGHT
    _set_cell(st.cell(0, 0), "Sragen, {{tanggal}}\nYang membuat pernyataan,\n"
                             "Materai Rp. 10.000,00\n\n\n\n{{nama}}")
    doc.save(TEMPLATE_DIR / "f106_perubahan.docx")


def build_templates() -> None:
    TEMPLATE_DIR.mkdir(parents=True, exist_ok=True)
    build_sukum()
    build_f103()
    build_f106()


def build_all_if_missing() -> None:
    """Build committed templates on first run if absent."""
    TEMPLATE_DIR.mkdir(parents=True, exist_ok=True)
    for name, fn in (("suk_umum.docx", build_sukum),
                     ("f103_pindah.docx", build_f103),
                     ("f106_perubahan.docx", build_f106)):
        if not (TEMPLATE_DIR / name).exists():
            fn()


# ------------------------------------------------------------------ fill

def fill(template_name: str, mapping: dict, out_name: str) -> Path:
    """Substitute {{key}} in template, save to generated/, return path."""
    src = Document(TEMPLATE_DIR / template_name)
    GENERATED_DIR.mkdir(parents=True, exist_ok=True)
    out = GENERATED_DIR / out_name

    def sub(text: str) -> str:
        if "{{" not in text:
            return text
        def repl(m):
            key = m.group(1)
            return str(mapping.get(key, m.group(0)))
        return re.sub(r"\{\{(\w+)\}\}", repl, text)

    def walk_paragraphs(paragraphs):
        for par in paragraphs:
            for run in par.runs:
                if "{{" in run.text:
                    run.text = sub(run.text)

    walk_paragraphs(src.paragraphs)
    for table in src.tables:
        for row in table.rows:
            for cell in row.cells:
                walk_paragraphs(cell.paragraphs)
                for nested in cell.tables:
                    for nrow in nested.rows:
                        for ncell in nrow.cells:
                            walk_paragraphs(ncell.paragraphs)
    src.save(out)
    return out


# ------------------------------------------------------------------ category docs

def skum_mapping(conn, sub_row, resident) -> tuple[int, str, dict]:
    """Pure read: letter ordinal within its year + nomor + mapping.

    ordinal = count of suk submissions in the same year with id <= sub_row's
    id (ids are insertion order; the letter is rendered right after its
    insert commits, so this equals the stored surat_seq:<YYYY> for every
    committed letter). No sequence is consumed — printing an archived letter
    never burns a nomor."""
    payload = json.loads(sub_row["payload_json"])
    tgl = date.fromisoformat(sub_row["tanggal"])
    ordinal = conn.execute(
        "SELECT COUNT(*) FROM submissions WHERE kategori='suk' "
        "AND substr(tanggal,1,4)=? AND id<=?",
        (str(tgl.year), sub_row["id"]),
    ).fetchone()[0]
    nomor = f"500.6.51/{ordinal}/{tgl.month:02d}.{tgl.year}"
    # form values win over the (possibly NULL) resident columns; resident may
    # be None for manual entries of unknown NIK
    rt = payload.get("rt") or _r(resident, "rt", "")
    rw = payload.get("rw") or _r(resident, "rw", "")
    dk = _r(resident, "alamat_rt")
    mapping = {
        "nomor": nomor,
        "nama": payload.get("nama") or _r(resident, "nama"),
        "ttl": f"{_r(resident, 'tempat_lahir')}, "
               f"{(_r(resident, 'tanggal_lahir') or '-').upper()}",
        "kewarganegaraan": "WNI / " + _r(resident, "agama"),
        "pekerjaan": _r(resident, "pekerjaan"),
        "tempat_tinggal": f"Dk. {dk}\nRT/RW {rt}/{rw}\nDs. MASARAN  Kec. MASARAN\n"
                          f"Kabupaten : Sragen  Provinsi Jawa Tengah",
        "ktp_kk": f"KTP No. {payload.get('nik') or _r(resident, 'nik')}\n"
                  f"KK   No. {_r(resident, 'no_kk')}",
        "status_kawin": _r(resident, "status_kawin"),
        "keperluan": payload.get("keperluan", ""),
        "berlaku": payload.get("berlaku_mulai", ""),
        "keterangan_lain": payload.get("keterangan_lain", "") or "-",
        "tempat_tanggal": "MASARAN",
        "tanggal": tanggal_id(tgl),
    }
    return ordinal, nomor, mapping


def render_skum(conn, sub_row, resident) -> tuple[str, Path]:
    ordinal, nomor, mapping = skum_mapping(conn, sub_row, resident)
    # advance the stored counter so it stays in sync for future letters
    db.next_surat_seq(conn, date.fromisoformat(sub_row["tanggal"]).year)
    fname = f"surat-keterangan-umum-{ordinal}-{sub_row['tanggal']}.docx"
    return fname, fill("suk_umum.docx", mapping, fname)


def render_pindah(conn, sub_row, resident) -> tuple[str, Path]:
    payload = json.loads(sub_row["payload_json"])
    tgl = date.fromisoformat(sub_row["tanggal"])
    mapping = {
        "no_kk": payload.get("no_kk") or _r(resident, "no_kk"),
        "nama": payload.get("nama") or _r(resident, "nama"),
        "nik": payload.get("nik") or _r(resident, "nik"),
        "jenis_permohonan": payload.get("jenis_permohonan", ""),
        "alamat_asal": payload.get("alamat_asal", ""),
        "klasifikasi": payload.get("klasifikasi", ""),
        "alamat_pindah": payload.get("alamat_pindah", ""),
        "alasan": payload.get("alasan", ""),
        "jenis_kepindahan": payload.get("jenis_kepindahan", ""),
        "status_anggota": payload.get("status_anggota", ""),
        "tanggal": payload.get("tanggal_pindah", "") or tanggal_id(tgl),
        "tanggal_pindah": tanggal_id(tgl),
    }
    for i in range(1, 4):
        anggota = (payload.get("daftar_anggota") or [{}] * 3)[i - 1] if i <= len(
            payload.get("daftar_anggota") or []) else {}
        mapping[f"anggota_nik_{i}"] = anggota.get("nik", "")
        mapping[f"anggota_nama_{i}"] = anggota.get("nama", "")
        mapping[f"anggota_shdk_{i}"] = anggota.get("shdk", "")
    fname = f"perpindahan-{payload.get('nik') or _r(resident, 'nik')}-{tgl.isoformat()}.docx"
    return fname, fill("f103_pindah.docx", mapping, fname)


def render_perubahan(conn, sub_row, resident) -> tuple[str, Path]:
    payload = json.loads(sub_row["payload_json"])
    tgl = date.fromisoformat(sub_row["tanggal"])
    mapping = {
        "nama": payload.get("nama") or _r(resident, "nama"),
        "nik": payload.get("nik") or _r(resident, "nik"),
        "no_kk": payload.get("no_kk") or _r(resident, "no_kk"),
        "alamat": payload.get("alamat", ""),
        "pendidikan_semula": payload.get("pendidikan_semula", ""),
        "pendidikan_menjadi": payload.get("pendidikan_menjadi", ""),
        "pekerjaan_semula": payload.get("pekerjaan_semula", ""),
        "pekerjaan_menjadi": payload.get("pekerjaan_menjadi", ""),
        "agama_semula": payload.get("agama_semula", ""),
        "agama_menjadi": payload.get("agama_menjadi", ""),
        "perubahan_lainnya": payload.get("perubahan_lainnya", ""),
        "keterangan": payload.get("keterangan", "") or "-",
        "dasar_perubahan": payload.get("dasar_perubahan", "") or "-",
        "tanggal": tanggal_id(tgl),
    }
    fname = f"perubahan-data-{payload.get('nik') or _r(resident, 'nik')}-{tgl.isoformat()}.docx"
    return fname, fill("f106_perubahan.docx", mapping, fname)