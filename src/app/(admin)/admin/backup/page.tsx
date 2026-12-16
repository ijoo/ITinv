// Pengaturan > Backup & Restore (khusus PIN). Buat / unduh backup database, dan pulihkan dari file .dump
// (unggah dari komputer atau pilih backup yang ada di server). Dipakai juga untuk pindah / install ulang VPS.
import { requireStaff } from '@/lib/auth';
import { AdminPage, Csrf } from '@/components/ui';
import { BACKUP_KINDS, RESTORE_MAX_BYTES, formatBytes, listBackups } from '@/lib/backup';

const fmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: process.env.TZ || 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export default async function BackupPage() {
  const session = await requireStaff('/admin/backup');
  const files = listBackups();
  const daily = files.find((f) => f.kind === '' && !f.name.includes('-manual'));
  return (
    <AdminPage title="Backup & Restore" active="/admin/backup" session={session}>
      <div className="row g-3">
        <div className="col-lg-6">
          <div className="card h-100">
            <div className="card-header fw-semibold"><i className="ri-database-2-line me-1" />Backup database</div>
            <div className="card-body">
              <p className="mb-2">Backup berisi <strong>seluruh data</strong>: guru, siswa, barang, serah terima, perbaikan, dan semua pengaturan (termasuk PIN admin dan login Google).</p>
              <p className="small text-secondary mb-3">
                Backup otomatis dibuat setiap hari pukul 23.00 dan disimpan 30 hari.
                {daily ? <> Terakhir: <strong>{fmt.format(daily.time)}</strong>.</> : <> Belum ada backup harian.</>}
                {' '}Unduh dan simpan salinannya di luar server (Google Drive / laptop), supaya data aman bila VPS rusak atau diinstal ulang.
              </p>
              <form method="post" action="/do/admin/backup">
                <Csrf session={session} />
                <input type="hidden" name="action" value="create" />
                <button className="btn btn-primary" type="submit"><i className="ri-save-3-line me-1" />Buat backup sekarang</button>
              </form>
            </div>
          </div>
        </div>

        <div className="col-lg-6">
          <div className="card h-100 border-danger-subtle">
            <div className="card-header fw-semibold"><i className="ri-history-line me-1" />Restore (pulihkan)</div>
            <div className="card-body">
              <form method="post" action="/do/admin/backup" encType="multipart/form-data" autoComplete="off">
                <Csrf session={session} />
                <input type="hidden" name="action" value="restore" />
                <div className="mb-2">
                  <label className="form-label" htmlFor="bk-file">File backup dari komputer (.dump)</label>
                  <input className="form-control" id="bk-file" name="file" type="file" accept=".dump,application/octet-stream" />
                  <div className="form-text">Maksimal {formatBytes(RESTORE_MAX_BYTES)}. Atau pilih backup yang ada di server:</div>
                </div>
                <div className="mb-3">
                  <select className="form-select" name="backup" aria-label="Backup di server" defaultValue="">
                    <option value="">— pilih backup di server —</option>
                    {files.map((f) => (
                      <option key={f.path} value={f.path}>{fmt.format(f.time)} · {BACKUP_KINDS[f.kind]} · {formatBytes(f.size)}</option>
                    ))}
                  </select>
                </div>
                <div className="alert alert-warning small py-2">
                  <strong>Semua data sekarang diganti</strong> isi backup. Kondisi sekarang otomatis dibackup dulu (jenis &quot;Sebelum restore&quot;),
                  jadi restore bisa dibatalkan dengan memulihkan backup itu. Bila gagal di tengah, database tidak berubah.
                </div>
                <div className="row g-2 align-items-end">
                  <div className="col-sm-6">
                    <label className="form-label" htmlFor="bk-confirm">Ketik <strong>PULIHKAN</strong> untuk konfirmasi</label>
                    <input className="form-control" id="bk-confirm" name="confirm" required pattern="PULIHKAN" />
                  </div>
                  <div className="col-auto"><button className="btn btn-danger" type="submit"><i className="ri-history-line me-1" />Pulihkan</button></div>
                </div>
              </form>
            </div>
          </div>
        </div>

        <div className="col-12">
          <div className="card">
            <div className="card-header fw-semibold">Backup di server <span className="text-secondary fw-normal">({files.length})</span></div>
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead><tr><th>Waktu</th><th>Jenis</th><th>File</th><th className="text-end">Ukuran</th><th className="text-end">Aksi</th></tr></thead>
                <tbody>
                  {files.length ? files.map((f) => (
                    <tr key={f.path}>
                      <td className="text-nowrap">{fmt.format(f.time)}</td>
                      <td>{f.name.includes('-manual') ? 'Manual' : BACKUP_KINDS[f.kind]}</td>
                      <td className="small font-monospace text-secondary">{f.name}</td>
                      <td className="text-end text-nowrap">{formatBytes(f.size)}</td>
                      <td className="text-end">
                        <a className="btn btn-light btn-sm" href={'/backup/download?file=' + encodeURIComponent(f.path)}><i className="ri-download-2-line me-1" />Unduh</a>
                      </td>
                    </tr>
                  )) : <tr><td colSpan={5} className="text-center text-secondary py-4">Belum ada backup. Klik &quot;Buat backup sekarang&quot;.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="col-12">
          <div className="card">
            <div className="card-header fw-semibold"><i className="ri-server-line me-1" />Pindah server / install ulang VPS</div>
            <div className="card-body small">
              <ol className="mb-0 ps-3">
                <li>Di sini: klik <strong>Buat backup sekarang</strong>, lalu <strong>Unduh</strong> file .dump-nya.</li>
                <li>Salin file itu ke VPS baru (mis. <code>scp itinv-....dump root@IP-VPS:/root/</code>).</li>
                <li>Di VPS baru jalankan installer dengan opsi restore:<br />
                  <code>sudo bash install.sh --domain {'<domain>'} --email {'<email>'} --restore /root/itinv-....dump</code></li>
                <li>Selesai: tidak perlu setup awal lagi. Login dengan PIN admin yang lama; semua data dan pengaturan kembali.</li>
              </ol>
              <div className="text-secondary mt-2">Atau install biasa, selesaikan setup, lalu pulihkan file itu dari halaman ini. Di server: <code>sudo itinv-restore FILE</code>.</div>
            </div>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
