// Pengaturan > Hapus Massal (khusus PIN). Riwayat impor + Batalkan impor, dan hapus banyak data dengan filter.
// Alur: pratinjau (GET, transaksi dibatalkan) → konfirmasi ketik HAPUS + jumlah sama dengan pratinjau (POST /do)
// → salinan database otomatis (pg_dump) → hapus. Data yang punya riwayat dilewati.
import { redirect } from 'next/navigation';
import { requireStaff } from '@/lib/auth';
import { bulkDelete, bulkFilter, bulkStatusOptions, importBatchGet, importBatchesRecent, importUndo, type BulkResult } from '@/lib/bulk';
import { importTypes } from '@/lib/csv';
import { cohortsAll, levelsAll, type Row } from '@/lib/inventory';
import { qs, readParams, type SearchParams } from '@/lib/page';
import { fmtDate, int } from '@/lib/util';
import { AdminPage, Csrf } from '@/components/ui';

export default async function BulkDeletePage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireStaff('/admin/bulk-delete');
  const p = await readParams(searchParams);
  const types = importTypes();
  const target = p.target && types[p.target] ? p.target : 'students';
  const f = bulkFilter(p);
  f.batch = ''; // batch hanya lewat Batalkan impor
  let undoBatch: Row | null = null;
  let preview: BulkResult | null = null;
  if (p.undo !== undefined) {
    undoBatch = await importBatchGet(int(p.undo));
    if (!undoBatch) redirect('/admin/bulk-delete');
    preview = await importUndo(undoBatch.id, false);
  } else if (p.preview) {
    preview = await bulkDelete([target], f, false);
  }
  const [batches, levels, cohorts] = await Promise.all([importBatchesRecent(), levelsAll(), cohortsAll()]);
  const statusOptions = bulkStatusOptions(target);
  const groups = [...new Set(Object.values(types).map((x) => x.group))];
  const when = (ts: string) => fmtDate(String(ts).slice(0, 10)) + ' ' + String(ts).slice(11, 16);
  const action = '/do/admin/bulk-delete' + (undoBatch ? '' : qs({ target, ...f }));

  return (
    <AdminPage title="Hapus Massal" active="/admin/bulk-delete" session={session}>
      <div className="alert alert-warning d-flex gap-2">
        <i className="ri-error-warning-line fs-5" />
        <div>Data yang dihapus masuk <a href="/admin/trash">Trash</a> dan bisa dipulihkan sekaligus selama 30 hari. Setiap kali menghapus, salinan database juga dibuat otomatis (10 terakhir disimpan), ditambah backup harian. Data yang punya riwayat (peminjaman, serah terima, FPP) tidak dihapus dan dilaporkan sebagai <em>dilewati</em>.</div>
      </div>

      {preview ? (
        <div className="card mb-3 border-danger">
          <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span><i className="ri-eye-line me-1" />Pratinjau: {undoBatch ? `Batalkan impor ${types[undoBatch.type]?.title ?? undoBatch.type}${undoBatch.file_name ? ` (${undoBatch.file_name})` : ''}` : types[target].title}</span>
            <span><span className="badge text-bg-danger">Dihapus {preview.deleted}</span> <span className="badge text-bg-light border">Dilewati {preview.skipped}</span></span>
          </div>
          <div className="card-body">
            {undoBatch ? (
              <>
                <p className="small">
                  Impor {when(undoBatch.created_at)} oleh {undoBatch.created_by}: {undoBatch.rows_new} baru, {undoBatch.rows_update} diperbarui.
                  {' '}Yang dihapus hanya data yang <strong>dibuat</strong> impor ini (termasuk guru/siswa/barang yang ikut dibuat impor serah terima). Data lama yang <strong>diubah</strong> impor tidak dikembalikan; untuk itu pakai backup database.
                </p>
                {undoBatch.undone_at !== null ? <div className="alert alert-secondary py-2">Impor ini sudah dibatalkan ({undoBatch.undo_note}).</div> : null}
              </>
            ) : null}
            {!preview.deleted && !preview.skipped ? <p className="text-secondary mb-0">Tidak ada data yang cocok.</p> : null}
            {Object.entries(preview.targets).map(([tk, r]) => (
              <div className="mb-3" key={tk}>
                <h3 className="h6 mb-1">{types[tk].title}: {r.deleted} dihapus{r.skipped ? `, ${r.skipped} dilewati` : ''}</h3>
                {r.sample.length ? (
                  <ul className="small mb-1">
                    {r.sample.map((label, i) => <li key={i}>{label}</li>)}
                    {r.deleted > r.sample.length ? <li className="text-secondary">… dan {r.deleted - r.sample.length} lainnya</li> : null}
                  </ul>
                ) : null}
                {r.skips.length ? (
                  <>
                    <div className="small text-secondary">Dilewati:</div>
                    <ul className="small text-secondary mb-0">
                      {r.skips.map(([label, why], i) => <li key={i}>{label}: {why}</li>)}
                      {r.skipped > r.skips.length ? <li>… dan {r.skipped - r.skips.length} lainnya</li> : null}
                    </ul>
                  </>
                ) : null}
              </div>
            ))}
            {preview.deleted && !(undoBatch && undoBatch.undone_at !== null) ? (
              <form className="row g-2 align-items-end" method="post" action={action} data-confirm-delete={`${preview.deleted} data akan dihapus (masuk Trash, bisa dipulihkan 30 hari).`}>
                <Csrf session={session} />
                <input type="hidden" name="expect" value={preview.deleted} />
                {undoBatch ? (
                  <><input type="hidden" name="action" value="undo" /><input type="hidden" name="batch_id" value={undoBatch.id} /></>
                ) : <input type="hidden" name="action" value="filter" />}
                <div className="col-sm-4 col-lg-3">
                  <label className="form-label" htmlFor="bd-confirm">Ketik <strong>HAPUS</strong> untuk konfirmasi</label>
                  <input className="form-control" id="bd-confirm" name="confirm" autoComplete="off" required pattern="HAPUS" />
                </div>
                <div className="col-auto"><button className="btn btn-danger" type="submit"><i className="ri-delete-bin-2-line me-1" />Hapus {preview.deleted} data</button></div>
                <div className="col-auto"><a className="btn btn-light" href="/admin/bulk-delete">Batal</a></div>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="card mb-3">
        <div className="card-header"><i className="ri-filter-3-line me-1" />Hapus dengan filter</div>
        <div className="card-body">
          <form className="row g-2" method="get" data-bulk-filter="">
            <input type="hidden" name="preview" value="1" />
            <div className="col-md-4">
              <label className="form-label" htmlFor="bd-target">Jenis data</label>
              <select className="form-select" id="bd-target" name="target" data-bulk-target="" defaultValue={target}>
                {groups.map((group) => (
                  <optgroup label={group} key={group}>
                    {Object.entries(types).filter(([, x]) => x.group === group).map(([k, x]) => <option key={k} value={k}>{x.title}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="col-6 col-md-2"><label className="form-label" htmlFor="bd-from">Diinput dari</label><input className="form-control" id="bd-from" name="from" type="date" defaultValue={f.from} /></div>
            <div className="col-6 col-md-2"><label className="form-label" htmlFor="bd-to">sampai</label><input className="form-control" id="bd-to" name="to" type="date" defaultValue={f.to} /></div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="bd-source">Sumber</label>
              <select className="form-select" id="bd-source" name="source" defaultValue={f.source}>
                <option value="">Semua</option>
                <option value="import">Dari impor CSV</option>
                <option value="manual">Input manual</option>
              </select>
            </div>
            {Object.keys(statusOptions).length ? (
              <div className="col-6 col-md-3">
                <label className="form-label" htmlFor="bd-status">Status</label>
                <select className="form-select" id="bd-status" name="status" defaultValue={f.status}>
                  <option value="">Semua</option>
                  {Object.entries(statusOptions).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
              </div>
            ) : null}
            {target === 'students' ? (
              <div className="col-6 col-md-3">
                <label className="form-label" htmlFor="bd-cohort">Angkatan</label>
                <select className="form-select" id="bd-cohort" name="cohort" defaultValue={String(f.cohort)}>
                  <option value="">Semua</option>
                  {cohorts.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            ) : target === 'teachers' ? (
              <div className="col-6 col-md-3">
                <label className="form-label" htmlFor="bd-level">Jenjang</label>
                <select className="form-select" id="bd-level" name="level" defaultValue={String(f.level)}>
                  <option value="">Semua</option>
                  {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            ) : null}
            <div className="col-md-6"><label className="form-label" htmlFor="bd-q">Cari</label><input className="form-control" id="bd-q" name="q" type="search" defaultValue={f.q} placeholder="Nama, NIP/NIS, label, serial, brand" /></div>
            <div className="col-12 d-flex flex-wrap gap-2 align-items-center">
              <button className="btn btn-primary" type="submit"><i className="ri-eye-line me-1" />Pratinjau</button>
              <span className="small text-secondary">Belum ada yang dihapus sampai Anda mengonfirmasi di hasil pratinjau. Tanpa filter = semua data jenis itu.</span>
            </div>
          </form>
        </div>
      </div>

      <div className="card">
        <div className="card-header"><i className="ri-history-line me-1" />Riwayat impor</div>
        <div className="card-body">
          <p className="small text-secondary"><strong>Batalkan impor</strong> menghapus data yang dibuat impor itu; data yang punya riwayat dilewati.</p>
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead><tr><th>Waktu</th><th>Jenis</th><th>File</th><th>Hasil</th><th>Status</th><th className="text-end">Aksi</th></tr></thead>
              <tbody>
                {!batches.length ? <tr><td colSpan={6} className="text-center text-secondary py-4">Belum ada impor.</td></tr> : null}
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="text-nowrap">{when(b.created_at)}<div className="small text-secondary">{b.created_by}</div></td>
                    <td>{types[b.type]?.title ?? b.type}</td>
                    <td className="small">{b.file_name}</td>
                    <td className="small text-nowrap">{b.rows_new} baru, {b.rows_update} diperbarui<div className="text-secondary">{b.remaining} data masih ada</div></td>
                    <td>{b.undone_at !== null ? <><span className="badge text-bg-secondary">Dibatalkan</span><div className="small text-secondary">{b.undo_note}</div></> : <span className="badge text-bg-success">Aktif</span>}</td>
                    <td className="text-end">
                      {b.undone_at === null && Number(b.remaining) > 0 ? <a className="btn btn-light btn-sm text-nowrap" href={'?undo=' + b.id}><i className="ri-arrow-go-back-line me-1" />Batalkan impor</a> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
