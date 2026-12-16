// Form serah terima untuk dicetak dan ditandatangani. Halaman 1: Form Serah Terima ke User, halaman 2: Tanda Terima.
// Satu peminjaman: ?id=. Banyak (maks. HANDOVER_PRINT_LIMIT): ?ids=1,2,3 atau ?cat=&tab=&q=&level=&hstatus=&cohort=&part=n.
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/auth';
import { ASSIGN_CATS, CATEGORIES, type Cat } from '@/lib/config';
import { assignmentFilters } from '@/lib/filters';
import { assignmentGet, assignmentsByIds, assignmentsForPrint, handoverDate, type Row } from '@/lib/inventory';
import { asset, readParams, type SearchParams } from '@/lib/page';
import { identity } from '@/lib/settings';
import { int, tanggalId } from '@/lib/util';

const SECTIONS: [string, string, string[], string[] | null][] = [
  ['Kelengkapan', 'Kelengkapan', ['Notebook/Chromebook', 'Adaptor dan Kabel', 'Sleevecase', 'Dus', 'Tas / Case pribadi', 'Lain-lain :'], null],
  ['Kondisi Fisik Casing', 'Kondisi Fisik Casing', [
    'Kondisi Baru', 'Bezel LCD luar baret halus', 'Bezel LCD dalam baret halus', 'Casing luar keyboard baret halus', 'Casing dalam keyboard baret halus',
    'Bezel LCD luar baret kasar', 'Bezel LCD dalam baret kasar', 'Casing luar keyboard baret kasar', 'Casing dalam keyboard baret kasar',
    'Coretan/tinta pada casing luar/dalam', 'Retak/patah pada casing luar/dalam'], null],
  ['Kondisi Fisik Keyboard', 'Kondisi Fisik Keyboard', ['Kondisi Baru', 'Tombol / Tuts keyboard berfungsi normal', 'Tombol / Tuts keyboard tidak berfungsi', 'Tombol / Tuts keyboard lepas'], null],
  ['Kondisi Fisik Layar / LCD', 'Kondisi Fisik Layar / LCD',
    ['Kondisi Baru', 'LCD berfungsi normal', 'LCD tidak menyala', 'LCD pecah / bergaris', 'LCD baret halus'],
    ['Kondisi Baru', 'LCD berfungsi normal', 'LCD tidak menyala', 'LCD pecah / bergaris / baret kasar', 'LCD baret halus']],
  ['Kondisi Adaptor dan Kabel', 'Kondisi Adaptor',
    ['Kondisi Baru', 'Adaptor berfungsi normal', 'Adaptor tidak berfungsi', 'Kabel adaptor terkelupas'],
    ['Kondisi Baru', 'Adaptor berfungsi normal', 'Adaptor tidak berfungsi', 'Kabel adaptor terkelupas / rusak fisik']],
];

function Checks({ items }: { items: string[] }) {
  return <>{items.map((t) => <div className="hv-check" key={t}><span className="hv-box" />{t}</div>)}</>;
}

export default async function HandoverPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff('/admin/handover');
  const p = await readParams(searchParams);
  let list: Row[] = [];
  let part = 0;
  let parts = 0;
  if (p.id !== undefined) {
    const a = await assignmentGet(int(p.id));
    list = a ? [a] : [];
  } else if (p.ids !== undefined) {
    list = await assignmentsByIds(p.ids.split(','));
  } else if (ASSIGN_CATS.includes(p.cat as Cat)) {
    part = Math.max(1, int(p.part) || 1);
    [list, parts] = await assignmentsForPrint(p.cat!, assignmentFilters(p.cat as Cat, p), part);
  }
  list = list.filter((r) => CATEGORIES[r.category as Cat]?.kind === 'assign');
  if (!list.length) notFound();
  const id = await identity();
  const back = CATEGORIES[list[0].category as Cat].assign_url;
  const dates = await Promise.all(list.map((a) => handoverDate(a.assigned_at)));
  const title = list.length === 1 ? 'Form Serah Terima ' + list[0].label : `Form Serah Terima (${list.length} form${parts > 1 ? `, bagian ${part} dari ${parts}` : ''})`;

  return (
    <>
      <title>{title}</title>
      <div className="hv-toolbar">
        <a className="btn btn-light btn-sm" href={back}><i className="ri-arrow-left-line me-1" />Kembali</a>
        <label className="hv-officer" htmlFor="hv-officer">Nama petugas IT
          <input className="form-control form-control-sm" id="hv-officer" maxLength={60} autoComplete="off" placeholder="mis. Rendy" />
        </label>
        <span className="hv-hint">
          {list.length > 1 ? <><strong>{list.length} form</strong> ({list.length * 2} halaman A4){parts > 1 ? `, bagian ${part} dari ${parts}` : ''}</> : '2 halaman A4'}
          : Form Serah Terima + Tanda Terima. <a href="/admin/form-settings">Atur tanggal</a>
        </span>
        <button className="btn btn-primary btn-sm" type="button" data-print=""><i className="ri-printer-line me-1" />Cetak / Simpan PDF</button>
      </div>
      {list.map((a, n) => {
        const isTeacher = CATEGORIES[a.category as Cat].holder === 'teacher';
        const formDate = dates[n];
        const name = a.holder_name;
        const type = `${a.brand ?? ''} ${a.model ?? ''}`.trim();
        const noteOut = [a.condition_out, a.note].filter(Boolean).join(' · ');
        return (
          <div key={a.id}>
            <section className="hv-page"><div className="hv-inner">
              <img className="hv-logo" src={asset('images/logo-color.png')} alt="Logo" />
              <h1 className="hv-title">Form Serah Terima ke User</h1>
              <table className="hv-info"><tbody>
                <tr><td>Nama</td><td>:</td><td className="hv-line">{name}</td></tr>
                <tr><td>Type Notebook/Chromebook</td><td>:</td><td className="hv-line">{type}</td></tr>
                <tr><td>Serial Number</td><td>:</td><td className="hv-line">{a.serial ?? ''}</td></tr>
                <tr><td>Label</td><td>:</td><td className="hv-line">{a.label}</td></tr>
              </tbody></table>
              <div className="hv-dates">
                <div><strong>Hari / Tanggal :</strong> <strong className="ms-3">{tanggalId(formDate)}</strong></div>
                <div><strong>Hari / Tanggal :</strong> <strong className="ms-3">{tanggalId(a.returned_at)}</strong></div>
              </div>
              <table className="hv-grid">
                <colgroup><col className="hv-c1" /><col className="hv-c2" /><col className="hv-c1" /><col className="hv-c2" /></colgroup>
                <thead><tr><th colSpan={2}>Kondisi saat diserahkan oleh IT</th><th colSpan={2}>Kondisi saat diserahkan kembali ke IT</th></tr></thead>
                <tbody>
                  {SECTIONS.map(([left, right, items, itemsRight]) => (
                    <tr key={left}>
                      <td className="hv-group">{left}</td><td><Checks items={items} /></td>
                      <td className="hv-group">{right}</td><td><Checks items={itemsRight ?? items} /></td>
                    </tr>
                  ))}
                  <tr className="hv-notes">
                    <td colSpan={2}>Catatan lain :<div className="hv-note">{noteOut}</div></td>
                    <td colSpan={2}>Catatan lain :<div className="hv-note">{a.condition_in ?? ''}</div></td>
                  </tr>
                </tbody>
              </table>
              <table className="hv-sign"><tbody>
                <tr><td>Diserahkan Oleh :<br />(TTD dan Nama)</td><td>Diterima Oleh :<br />(TTD dan Nama)</td><td>Diserahkan Oleh :<br />(TTD dan Nama)</td><td>Diterima Oleh :<br />(TTD dan Nama)</td></tr>
                <tr className="hv-names"><td data-officer="" /><td>{name}</td><td>{name}</td><td {...(a.returned_at ? { 'data-officer': '' } : {})} /></tr>
              </tbody></table>
            </div></section>

            <section className="hv-page"><div className="hv-inner">
              <img className="hv-logo" src={asset('images/logo-color.png')} alt="Logo" />
              <h1 className="hv-title hv-title-2">TANDA TERIMA</h1>
              <p className="hv-subtitle">CHROMEBOOK (CB) / NOTEBOOK (NB)</p>
              <table className="hv-info hv-info-2"><tbody>
                <tr><td>Lokasi</td><td>:</td><td>{id.location}</td></tr>
                <tr><td>Nama User</td><td>:</td><td>{name}</td></tr>
                {isTeacher ? <tr><td>Kelas / Jenjang</td><td>:</td><td>{a.level ?? ''}</td></tr> : (
                  <><tr><td>Kelas</td><td>:</td><td>{a.grade || ''}</td></tr><tr><td>Angkatan</td><td>:</td><td>{a.cohort ?? ''}</td></tr></>
                )}
                <tr><td>Merek CB/NB</td><td>:</td><td>{a.brand}</td></tr>
                <tr><td>Tipe CB/NB</td><td>:</td><td>{a.model}</td></tr>
                <tr><td>Serial No. CB/NB</td><td>:</td><td>{a.serial ?? ''}</td></tr>
                <tr><td /><td /><td><div className="hv-agree"><span className="hv-box is-checked" /><span>Unit CB/NB dan kelengkapannya diterima dalam kondisi baru / baik</span></div></td></tr>
              </tbody></table>
              <p className="hv-date-2">Tanggal: {tanggalId(formDate, false)}</p>
              <table className="hv-sign hv-sign-2"><tbody>
                <tr><td>Diserahkan Oleh:</td><td>Diterima Oleh:</td></tr>
                <tr className="hv-names"><td>(<span data-officer="" />)</td><td>({name})</td></tr>
              </tbody></table>
            </div></section>
          </div>
        );
      })}
    </>
  );
}
