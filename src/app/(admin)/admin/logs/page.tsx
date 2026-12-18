// Pengaturan > Log (khusus PIN): error, peringatan, dan kejadian penting, supaya penyebab masalah bisa dilihat
// tanpa membuka server. Disimpan 180 hari.
import { requireStaff } from '@/lib/auth';
import { AdminPage, Csrf, Pager } from '@/components/ui';
import { PER_PAGE } from '@/lib/config';
import { LOG_KEEP_DAYS, LOG_LEVELS, LOG_SOURCES, logFilter, logList, logProblems } from '@/lib/log';
import { pageNumber, qs, readParams, type SearchParams } from '@/lib/page';

export default async function LogsPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireStaff('/admin/logs');
  const p = await readParams(searchParams);
  const f = logFilter(p);
  const page = pageNumber(p);
  const [[rows, total], problems, unread] = await Promise.all([logList(f, page, PER_PAGE), logProblems(7), logProblems(7, true)]);
  const query = { level: f.level, source: f.source, q: f.q, days: f.days || '' };
  const filtered = !!(f.level || f.source || f.q || f.days);
  return (
    <AdminPage title="Log" active="/admin/logs" session={session}>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <p className="text-secondary mb-0 me-auto">
          Catatan error, peringatan, dan kejadian penting (backup, Google Drive, restore, impor, hapus massal, login, update). Disimpan {LOG_KEEP_DAYS} hari.
        </p>
        <a className={'btn btn-sm ' + (problems.error ? 'btn-danger' : 'btn-light')} href={'/admin/logs' + qs({ level: 'error', days: 7 })}>
          <i className="ri-error-warning-line me-1" />{problems.error} error
        </a>
        <a className={'btn btn-sm ' + (problems.warning ? 'btn-warning' : 'btn-light')} href={'/admin/logs' + qs({ level: 'warning', days: 7 })}>
          <i className="ri-alert-line me-1" />{problems.warning} peringatan
        </a>
        <span className="small text-secondary">7 hari terakhir</span>
        {unread.error || unread.warning ? (
          <form method="post" action="/do/admin/logs">
            <Csrf session={session} />
            <input type="hidden" name="action" value="seen" />
            <button className="btn btn-sm btn-outline-primary" type="submit" title="Peringatan error di Dashboard disembunyikan sampai ada error baru">
              <i className="ri-check-double-line me-1" />Tandai sudah dibaca ({unread.error + unread.warning})
            </button>
          </form>
        ) : <span className="small text-success"><i className="ri-check-double-line me-1" />Semua sudah dibaca</span>}
        <form method="post" action="/do/admin/logs" data-confirm="Semua catatan log dihapus permanen. Lanjutkan?">
          <Csrf session={session} />
          <input type="hidden" name="action" value="clear" />
          <button className="btn btn-sm btn-outline-danger" type="submit"><i className="ri-delete-bin-line me-1" />Kosongkan log</button>
        </form>
      </div>

      <div className="card">
        <div className="card-body">
          <form className="row g-2 mb-3" method="get">
            <div className="col-md-4"><input className="form-control" name="q" defaultValue={f.q} placeholder="Cari pesan, detail, pengguna, IP" aria-label="Cari" /></div>
            <div className="col-6 col-md-2">
              <select className="form-select" name="level" defaultValue={f.level} aria-label="Level">
                <option value="">Semua level</option>
                <option value="problem">Error + peringatan</option>
                {Object.entries(LOG_LEVELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div className="col-6 col-md-2">
              <select className="form-select" name="source" defaultValue={f.source} aria-label="Sumber">
                <option value="">Semua sumber</option>
                {Object.entries(LOG_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="col-6 col-md-2">
              <select className="form-select" name="days" defaultValue={String(f.days || '')} aria-label="Waktu">
                <option value="">Semua waktu</option>
                <option value="1">24 jam terakhir</option>
                <option value="7">7 hari terakhir</option>
                <option value="30">30 hari terakhir</option>
              </select>
            </div>
            <div className="col-6 col-md-2 d-flex gap-2">
              <button className="btn btn-primary flex-grow-1" type="submit"><i className="ri-search-line me-1" />Cari</button>
              {filtered ? <a className="btn btn-light" href="/admin/logs" aria-label="Reset filter"><i className="ri-close-line" /></a> : null}
            </div>
          </form>

          <div className="d-flex justify-content-between align-items-center mb-2">
            <span className="small text-secondary">{total.toLocaleString('id-ID')} catatan</span>
            <a className="btn btn-light btn-sm" href={'/logs/export' + qs(query)}><i className="ri-download-2-line me-1" />Unduh CSV</a>
          </div>
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead><tr><th style={{ width: 150 }}>Waktu</th><th style={{ width: 110 }}>Level</th><th style={{ width: 120 }}>Sumber</th><th>Pesan</th><th style={{ width: 160 }}>Oleh</th></tr></thead>
              <tbody>
                {rows.length ? rows.map((r) => (
                  <tr key={r.id} className={r.level === 'error' ? 'table-danger' : r.level === 'warning' ? 'table-warning' : ''}>
                    <td className="text-nowrap small">{r.at}</td>
                    <td><span className={'badge ' + LOG_LEVELS[r.level].badge}>{LOG_LEVELS[r.level].label}</span></td>
                    <td className="small"><a className="text-reset" href={'/admin/logs' + qs({ ...query, source: r.source, page: '' })}>{LOG_SOURCES[r.source] ?? r.source}</a></td>
                    <td className="small text-break">
                      {r.detail ? (
                        <details>
                          <summary>{r.message}</summary>
                          <pre className="small bg-body-tertiary border rounded p-2 mt-1 mb-0" style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto' }}>{r.detail}</pre>
                        </details>
                      ) : r.message}
                    </td>
                    <td className="small text-secondary">{r.actor || '—'}{r.ip ? <div className="font-monospace">{r.ip}</div> : null}</td>
                  </tr>
                )) : <tr><td colSpan={5} className="text-center text-secondary py-4">{filtered ? 'Tidak ada catatan yang cocok.' : 'Belum ada catatan.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager total={total} page={page} query={query} />
        </div>
      </div>
    </AdminPage>
  );
}
