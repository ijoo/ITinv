// Pengaturan > Impor / Ekspor CSV. Unggah → pratinjau (transaksi dibatalkan) → Simpan.
import { requireStaff } from '@/lib/auth';
import { CATEGORIES } from '@/lib/config';
import { IMPORT_MAX_ROWS, importHelp, importRun, importTypes, type ImportResult, type ParsedCsv } from '@/lib/csv';
import { one } from '@/lib/db';
import { readParams, type SearchParams } from '@/lib/page';
import { InventoryError, num } from '@/lib/util';
import { AdminPage, Csrf } from '@/components/ui';

const ACTIONS: Record<string, [string, string]> = {
  new: ['Baru', 'text-bg-success'], update: ['Diperbarui', 'text-bg-primary'], same: ['Sama', 'text-bg-light border'], error: ['Galat', 'text-bg-danger'],
};

export default async function ImportPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireStaff('/admin/import');
  const p = await readParams(searchParams);
  const types = importTypes();
  let type = p.type && types[p.type] ? p.type : 'laptop';
  let preview: (ImportResult & { name: string; token: string }) | null = null;
  let error: string | null = null;
  if (p.preview) {
    const up = await one<{ type: string; file_name: string; data: ParsedCsv; token: string }>(
      'SELECT token, type, file_name, data FROM import_uploads WHERE token = ? AND session_id = ?', [p.preview, session.id]);
    if (up) {
      type = up.type;
      try {
        preview = { ...(await importRun(up.type, up.data, false)), name: up.file_name, token: up.token };
      } catch (e) {
        if (!(e instanceof InventoryError)) throw e;
        error = e.message;
      }
    }
  }
  const t = types[type];
  const groups = [...new Set(Object.values(types).map((x) => x.group))];
  const shown = preview ? preview.rows.filter((r) => r[1] !== 'same').sort((a, b) => Number(b[1] === 'error') - Number(a[1] === 'error') || a[0] - b[0]) : [];
  const saving = preview ? preview.counts.new + preview.counts.update : 0;

  return (
    <AdminPage title="Impor / Ekspor" active="/admin/import" session={session}>
      {preview ? (
        <div className="card mb-3">
          <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span>Pratinjau impor {t.title}: {preview.name}</span>
            <span className="d-flex flex-wrap gap-1">
              {Object.entries(ACTIONS).map(([k, [label, cls]]) => <span key={k} className={'badge ' + cls}>{label} {preview!.counts[k as keyof ImportResult['counts']]}</span>)}
            </span>
          </div>
          <div className="card-body">
            <p className="mb-3">Belum ada yang disimpan. Periksa hasilnya, lalu pilih <strong>Simpan</strong>.{preview.counts.error ? ' Baris galat akan dilewati; perbaiki di file lalu impor lagi bila perlu.' : ''}</p>
            <div className="table-responsive inv-preview">
              <table className="table table-sm align-middle mb-0">
                <thead><tr><th>Baris</th><th>Hasil</th><th>Data</th><th>Keterangan</th></tr></thead>
                <tbody>
                  {!shown.length ? <tr><td colSpan={4} className="text-center text-secondary py-3">Semua baris sudah sama dengan database.</td></tr> : null}
                  {shown.slice(0, 1000).map(([line, act, label, message]) => (
                    <tr key={line}>
                      <td>{line}</td>
                      <td><span className={'badge ' + ACTIONS[act][1]}>{ACTIONS[act][0]}</span></td>
                      <td>{label}</td>
                      <td className="small">{message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {shown.length > 1000 ? <p className="small text-secondary mt-2 mb-0">Menampilkan 1.000 dari {num(shown.length)} baris (galat di atas).</p> : null}
            {preview.counts.same ? <p className="small text-secondary mt-2 mb-0">{preview.counts.same} baris sama dengan database tidak ditampilkan.</p> : null}
            <div className="d-flex flex-wrap gap-2 mt-3">
              <form method="post" action="/do/admin/import">
                <Csrf session={session} />
                <input type="hidden" name="token" value={preview.token} />
                <button className="btn btn-primary me-2" type="submit" name="action" value="commit" disabled={!saving}><i className="ri-save-line me-1" />Simpan {saving} baris</button>
                <button className="btn btn-light" type="submit" name="action" value="cancel">Batal</button>
              </form>
            </div>
          </div>
        </div>
      ) : null}
      {error ? <div className="alert alert-danger">{error}</div> : null}
      <div className="row g-3">
        <div className="col-lg-7">
          <div className="card h-100">
            <div className="card-header"><i className="ri-file-upload-line me-1" />Impor CSV</div>
            <div className="card-body">
              <div className="inv-import-types mb-3">
                {groups.map((group) => (
                  <div className="inv-import-group" key={group}>
                    <span className="inv-import-label">{group}</span>
                    <ul className="nav nav-pills">
                      {Object.entries(types).filter(([, x]) => x.group === group).map(([k, x]) => (
                        <li className="nav-item" key={k}>
                          <a className={'nav-link' + (k === type ? ' active' : '')} href={'?type=' + k} aria-current={k === type ? 'page' : undefined}>
                            {x.group === x.title || group === 'Periferal' || group === 'Pengguna' ? x.title : x.title.replace(group, '').trim()}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="small mb-2">Kolom: {t.cols.map((col) => <code className="me-1" key={col}>{col}</code>)}</p>
              <p className="small text-secondary">{importHelp(t)}</p>
              <form method="post" action="/do/admin/import" encType="multipart/form-data">
                <Csrf session={session} />
                <input type="hidden" name="type" value={type} />
                <input type="hidden" name="action" value="upload" />
                <label className="form-label" htmlFor="imp-file">File CSV (maks. 2 MB, {num(IMPORT_MAX_ROWS)} baris)</label>
                <div className="d-flex flex-wrap gap-2">
                  <input className="form-control inv-file" id="imp-file" name="file" type="file" accept=".csv,text/csv" required />
                  <button className="btn btn-primary" type="submit"><i className="ri-eye-line me-1" />Pratinjau</button>
                </div>
              </form>
              <p className="small text-secondary mt-3 mb-0">
                <a href={'/export/template?type=' + type}><i className="ri-download-line me-1" />Unduh templat {t.title}</a>.
                {' '}Dari Excel: File &gt; Save As &gt; <em>CSV UTF-8 (Comma delimited)</em>. Kolom NIP, NIS, dan Serial Number sebaiknya berformat Text agar angka panjang tidak berubah.
              </p>
            </div>
          </div>
        </div>
        <div className="col-lg-5">
          <div className="card h-100">
            <div className="card-header"><i className="ri-file-download-line me-1" />Ekspor CSV</div>
            <div className="card-body">
              <p className="small text-secondary">Bisa dibuka di Excel atau Google Sheets. File ekspor juga bisa diimpor ulang setelah diedit.</p>
              <div className="d-grid gap-2">
                {Object.entries(types).map(([k, x]) => {
                  const icon = x.kind === 'person' ? (x.ptype === 'student' ? 'ri-graduation-cap-line' : 'ri-user-line')
                    : x.kind === 'models' ? 'ri-stack-line' : x.kind === 'assignments' ? 'ri-history-line' : CATEGORIES[x.cat!].icon;
                  const label = x.kind === 'assignments' ? 'Riwayat ' + x.title
                    : x.kind === 'items' && CATEGORIES[x.cat!].kind === 'assign' ? x.title + ' + pemegang sekarang' : x.title;
                  return <a key={k} className="btn btn-light text-start" href={'/export/data?type=' + k}><i className={icon + ' me-2'} />{label}</a>;
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
