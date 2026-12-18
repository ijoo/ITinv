// Pengaturan > Trash: data yang dihapus (bisa dipulihkan selama TRASH_DAYS hari) dan riwayat pemulihannya.
// Pulihkan: semua admin. Hapus permanen dan Kosongkan Trash: khusus login PIN.
import { requireStaff } from '@/lib/auth';
import { AdminPage, Csrf, Pager } from '@/components/ui';
import { HOLDERS, PER_PAGE } from '@/lib/config';
import { itemStatusLabel } from '@/lib/inventory';
import { pageNumber, qs, readParams, type SearchParams } from '@/lib/page';
import { TRASH_DAYS, TRASH_KINDS, trashBatches, trashCount, trashFilter, trashKindLabel, trashList, trashPurge, type TrashRow } from '@/lib/trash';

/** Kolom yang ditampilkan di rincian (urut), dengan label. Kolom lain (id, tautan internal) disembunyikan. */
const FIELDS: [string, string][] = [
  ['name', 'Nama'], ['nip', 'NIP'], ['nis', 'NIS'], ['email', 'Email'], ['cohort', 'Angkatan'], ['grade', 'Kelas'], ['status', 'Status'],
  ['label', 'Label'], ['serial', 'Serial number'], ['brand', 'Brand'], ['model', 'Merk / Type'], ['processor', 'Processor'],
  ['ram_gb', 'RAM (GB)'], ['storage_gb', 'Storage (GB)'], ['year', 'Tahun'], ['room', 'Ruangan'],
  ['fpp_no', 'No FPP'], ['request_date', 'Tanggal FPP'], ['item_label', 'Barang'], ['item_desc', 'Keterangan barang'], ['description', 'Keterangan'],
  ['finished_at', 'Selesai'], ['assigned_at', 'Tanggal serah'], ['returned_at', 'Tanggal kembali'], ['condition_out', 'Kondisi saat serah'],
  ['condition_in', 'Kondisi saat kembali'], ['deleted_name', 'Nama pemegang'], ['sort', 'Urutan'], ['note', 'Catatan'], ['created_at', 'Dibuat'],
];

/** Nilai kolom untuk dibaca: status jadi label, waktu ISO jadi "YYYY-MM-DD HH:MM:SS". */
function fieldText(row: TrashRow, k: string): string {
  const v = String(row.data[k]);
  if (k === 'status') {
    if (row.kind === 'item') return itemStatusLabel(v, row.category);
    if (row.kind === 'teacher' || row.kind === 'student') return HOLDERS[row.kind].status[v]?.[0] ?? v;
  }
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? v.replace('T', ' ') : v;
}

function Details({ row }: { row: TrashRow }) {
  const shown = FIELDS.filter(([k]) => row.data[k] !== null && row.data[k] !== undefined && row.data[k] !== '');
  if (!shown.length) return <span>{row.label}</span>;
  return (
    <details>
      <summary>{row.label}</summary>
      <dl className="inv-dl small mt-2 mb-1">
        {shown.map(([k, label]) => [<dt key={k + 't'}>{label}</dt>, <dd key={k + 'd'}>{fieldText(row, k)}</dd>])}
      </dl>
    </details>
  );
}

export default async function TrashPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireStaff('/admin/trash');
  const pin = session.kind === 'pin';
  const p = await readParams(searchParams);
  const f = trashFilter(p);
  const page = pageNumber(p);
  await trashPurge();
  const [[rows, total], batches, pending] = await Promise.all([trashList(f, page, PER_PAGE), trashBatches(), trashCount()]);
  const query = { state: f.state === 'deleted' ? '' : f.state, kind: f.kind, q: f.q };
  const filtered = !!(f.kind || f.q);
  const action = '/do/admin/trash';
  const tab = (state: string, label: string) => (
    <li className="nav-item">
      <a className={'nav-link' + ((f.state === state || (state === '' && f.state === 'deleted')) ? ' active' : '')} href={'/admin/trash' + qs({ ...query, state })}>{label}</a>
    </li>
  );
  return (
    <AdminPage title="Trash" active="/admin/trash" session={session}>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <p className="text-secondary mb-0 me-auto">
          Data yang dihapus bisa dipulihkan selama <strong>{TRASH_DAYS} hari</strong>, lalu dihapus permanen otomatis.
          Kosongkan Trash menghapus semuanya sekarang juga.
        </p>
        {pin ? (
          <form method="post" action={action} data-confirm={'Semua isi Trash (' + pending + ' data terhapus beserta riwayat pemulihan) dihapus permanen dan tidak bisa dipulihkan lagi.'}>
            <Csrf session={session} />
            <input type="hidden" name="action" value="empty" />
            <button className="btn btn-outline-danger btn-sm" type="submit"><i className="ri-delete-bin-line me-1" />Kosongkan Trash</button>
          </form>
        ) : null}
      </div>

      {batches.length && f.state === 'deleted' ? (
        <div className="card mb-3">
          <div className="card-header"><i className="ri-stack-line me-1" />Hapus massal &amp; batal impor</div>
          <ul className="list-group list-group-flush">
            {batches.map((b) => (
              <li className="list-group-item d-flex flex-wrap align-items-center gap-2" key={b.batch}>
                <div className="me-auto">
                  <div className="fw-semibold">{b.batch_label || 'Hapus massal'}</div>
                  <div className="small text-secondary">{b.n} data · {b.deleted_at}{b.deleted_by ? ' · ' + b.deleted_by : ''}</div>
                </div>
                <form method="post" action={action} data-confirm={'Pulihkan ' + b.n + ' data dari "' + (b.batch_label || 'hapus massal') + '"?'}>
                  <Csrf session={session} />
                  <input type="hidden" name="action" value="restore_batch" />
                  <input type="hidden" name="batch" value={b.batch} />
                  <button className="btn btn-primary btn-sm" type="submit"><i className="ri-arrow-go-back-line me-1" />Pulihkan semua ({b.n})</button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="card">
        <div className="card-body">
          <ul className="nav nav-tabs mb-3">
            {tab('', 'Terhapus (' + pending + ')')}
            {tab('restored', 'Sudah dipulihkan')}
            {tab('all', 'Semua riwayat')}
          </ul>
          <form className="row g-2 mb-3" method="get">
            {f.state !== 'deleted' ? <input type="hidden" name="state" value={f.state} /> : null}
            <div className="col-md-5"><input className="form-control" name="q" defaultValue={f.q} placeholder="Cari nama, label, FPP, pengguna" aria-label="Cari" /></div>
            <div className="col-8 col-md-3">
              <select className="form-select" name="kind" defaultValue={f.kind} aria-label="Jenis data">
                <option value="">Semua jenis</option>
                {Object.entries(TRASH_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div className="col-4 col-md-2 d-flex gap-2">
              <button className="btn btn-primary flex-grow-1" type="submit"><i className="ri-search-line me-1" />Cari</button>
              {filtered ? <a className="btn btn-light" href={'/admin/trash' + qs({ state: query.state })} aria-label="Reset filter"><i className="ri-close-line" /></a> : null}
            </div>
          </form>

          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead><tr><th style={{ width: 140 }}>Dihapus</th><th style={{ width: 150 }}>Jenis</th><th>Data</th><th style={{ width: 170 }}>Oleh</th><th style={{ width: 130 }}>Status</th><th className="text-end">Aksi</th></tr></thead>
              <tbody>
                {rows.length ? rows.map((r) => (
                  <tr key={r.id}>
                    <td className="text-nowrap small">{r.deleted_at}</td>
                    <td><span className="badge text-bg-light border">{trashKindLabel(r.kind, r.category)}</span></td>
                    <td className="text-break">
                      <Details row={r} />
                      {r.batch_label ? <div className="small text-secondary"><i className="ri-stack-line me-1" />{r.batch_label}</div> : null}
                    </td>
                    <td className="small text-secondary text-break">{r.deleted_by || '—'}</td>
                    <td className="small">
                      {r.restored_at ? (
                        <><span className="badge text-bg-success">Dipulihkan</span><div className="text-secondary">{r.restored_at}{r.restored_by ? ' · ' + r.restored_by : ''}</div></>
                      ) : (
                        <span className={r.days_left <= 3 ? 'text-danger fw-semibold' : 'text-secondary'}>{r.days_left ? r.days_left + ' hari lagi' : 'hari terakhir'}</span>
                      )}
                    </td>
                    <td className="text-end text-nowrap">
                      {!r.restored_at ? (
                        <>
                          <form className="d-inline" method="post" action={action}>
                            <Csrf session={session} />
                            <input type="hidden" name="action" value="restore" />
                            <input type="hidden" name="id" value={r.id} />
                            <button className="btn btn-primary btn-sm" type="submit"><i className="ri-arrow-go-back-line me-1" />Pulihkan</button>
                          </form>
                          {pin ? (
                            <form className="d-inline ms-1" method="post" action={action} data-confirm-delete={r.label + ' dihapus permanen dan tidak bisa dipulihkan lagi.'}>
                              <Csrf session={session} />
                              <input type="hidden" name="action" value="forget" />
                              <input type="hidden" name="id" value={r.id} />
                              <button className="btn btn-light btn-sm" type="submit" aria-label="Hapus permanen" title="Hapus permanen"><i className="ri-delete-bin-line" /></button>
                            </form>
                          ) : null}
                        </>
                      ) : null}
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={6} className="text-center text-secondary py-4">
                    {filtered ? 'Tidak ada data yang cocok.' : f.state === 'deleted' ? 'Trash kosong.' : 'Belum ada riwayat.'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager total={total} page={page} query={query} />
        </div>
      </div>
    </AdminPage>
  );
}
