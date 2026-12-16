// Formulir Permintaan Perbaikan (FPP) untuk dicetak di kertas A5. ?id=<perbaikan>.
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/auth';
import { REPAIR_GROUPS, type RepairGroup } from '@/lib/config';
import { repairGet } from '@/lib/inventory';
import { asset, readParams, type SearchParams } from '@/lib/page';
import { identity } from '@/lib/settings';
import { dateEn, int } from '@/lib/util';

function Lines({ text }: { text: string }) {
  return <>{text.split('\n').map((line, i) => <span key={i}>{i ? <br /> : null}{line}</span>)}</>;
}

export default async function FppPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff('/admin/fpp');
  const p = await readParams(searchParams);
  const r = await repairGet(int(p.id));
  if (!r) notFound();
  const id = await identity();
  let group: RepairGroup = 'peripheral';
  for (const [k, [, cats]] of Object.entries(REPAIR_GROUPS) as [RepairGroup, [string, string[], string]][]) {
    if (cats.includes(r.category)) group = k;
  }
  return (
    <>
      <title>{'FPP ' + r.fpp_no}</title>
      <div className="hv-toolbar">
        <a className="btn btn-light btn-sm" href={REPAIR_GROUPS[group][2]}><i className="ri-arrow-left-line me-1" />Daftar perbaikan</a>
        <label className="hv-officer" htmlFor="fpp-applicant">Pemohon
          <input className="form-control form-control-sm" id="fpp-applicant" data-keep="fpp-applicant" maxLength={60} autoComplete="off" placeholder="mis. Rendy Mathias" />
        </label>
        <label className="hv-officer" htmlFor="fpp-checker">Diperiksa
          <input className="form-control form-control-sm" id="fpp-checker" data-keep="fpp-checker" maxLength={60} autoComplete="off" placeholder="mis. Lulu Brata" />
        </label>
        <span className="hv-hint">Kertas A5</span>
        <button className="btn btn-primary btn-sm" type="button" data-print=""><i className="ri-printer-line me-1" />Cetak / Simpan PDF</button>
      </div>
      <section className="hv-page hv-a5"><div className="hv-inner">
        <div className="fpp-head">
          <img src={asset('images/logo-color.png')} alt="Logo" />
          <h1>Formulir Permintaan Perbaikan</h1>
        </div>
        <div className="fpp-row"><span className="fpp-label">Lokasi</span><span className="fpp-box">{id.location}</span></div>
        <div className="fpp-kinds">
          <div><span className="hv-box" />Bangunan</div><div><span className="hv-box is-checked" />Non Bangunan</div>
          <div><span className="hv-box" />Garansi</div><div><span className="hv-box" />Tidak Garansi</div>
        </div>
        <div className="fpp-row">
          <span className="fpp-label">Nomor FPP</span><span className="fpp-box text-center">{r.fpp_no}</span>
          <span className="fpp-label fpp-label-2">Bidang / Jenjang</span><span className="fpp-box text-center">{r.level}</span>
        </div>
        <div className="fpp-row"><span className="fpp-label">Tanggal</span><span className="fpp-box text-center">{dateEn(r.request_date)}</span></div>
        <table className="fpp-table">
          <colgroup><col style={{ width: '7%' }} /><col style={{ width: '51%' }} /><col style={{ width: '11%' }} /><col style={{ width: '31%' }} /></colgroup>
          <thead><tr><th>No.</th><th>Nama &amp; Spesifikasi Barang<br />(termasuk Nomor Inventaris / Nomor Seri)</th><th>Jumlah</th><th>Keterangan</th></tr></thead>
          <tbody>
            <tr><td className="text-center">1</td><td><Lines text={String(r.item_desc ?? '').replace(/; /g, ';\n')} /></td><td className="text-center">{r.qty}</td><td><Lines text={String(r.description ?? '')} /></td></tr>
            {[0, 1, 2].map((n) => <tr key={n}><td /><td /><td /><td /></tr>)}
          </tbody>
        </table>
        <table className="fpp-sign"><tbody>
          <tr><th>Pemohon</th><th>Diperiksa</th><th>Disetujui</th></tr>
          <tr><td>( <span data-show="fpp-applicant" /> )</td><td>( <span data-show="fpp-checker" /> )</td><td /></tr>
        </tbody></table>
      </div></section>
    </>
  );
}
