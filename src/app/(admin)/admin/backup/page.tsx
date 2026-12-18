// Pengaturan > Backup & Restore (khusus PIN). Buat / unduh backup database, dan pulihkan dari file .dump
// (unggah dari komputer atau pilih backup yang ada di server). Dipakai juga untuk pindah / install ulang VPS.
import { appUrl, googleConfig, googleRedirectUri, requireStaff } from '@/lib/auth';
import { AdminPage, Csrf } from '@/components/ui';
import { BACKUP_KINDS, RESTORE_MAX_BYTES, formatBytes, listBackups } from '@/lib/backup';
import { DRIVE_SCHEDULES, WEEKDAYS, driveFiles, driveFolderUrl, driveState, scheduleText, type DriveFile } from '@/lib/drive';

const fmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: process.env.TZ || 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export default async function BackupPage() {
  const session = await requireStaff('/admin/backup');
  const files = listBackups();
  const daily = files.find((f) => f.kind === '' && !f.name.includes('-manual'));
  const [drive, gcfg] = await Promise.all([driveState(), googleConfig()]);
  const googleSet = !!(gcfg.client_id && gcfg.client_secret);
  const https = appUrl().startsWith('https://') || appUrl().startsWith('http://localhost');
  let remote: DriveFile[] = [];
  let remoteError = '';
  if (drive.connected && drive.folderId) {
    try { remote = await driveFiles(10); } catch (e) { remoteError = e instanceof Error ? e.message : String(e); }
  }
  return (
    <AdminPage title="Backup & Restore" active="/admin/backup" session={session}>
      <div className="row g-3">
        <div className="col-lg-6">
          <div className="card h-100">
            <div className="card-header fw-semibold"><i className="ri-database-2-line me-1" />Backup database</div>
            <div className="card-body">
              <p className="mb-2">Backup berisi <strong>seluruh data</strong>: guru, siswa, barang, serah terima, perbaikan, dan semua pengaturan (termasuk PIN admin dan login Google).</p>
              <p className="small text-secondary mb-3">
                Backup otomatis dibuat setiap hari pukul 23.00 di server ini dan disimpan 30 hari (hasilnya tercatat di <a href="/admin/logs?source=backup">Log</a>).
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
                  <label className="form-label" htmlFor="bk-file">File backup dari komputer (.dump, atau app.sqlite versi lama)</label>
                  <input className="form-control" id="bk-file" name="file" type="file" accept=".dump,.sqlite,.sqlite3,.db,application/octet-stream,application/vnd.sqlite3,application/x-sqlite3" />
                  <div className="form-text">
                    Maksimal {formatBytes(RESTORE_MAX_BYTES)}. <strong>app.sqlite</strong> dari aplikasi versi PHP lama (folder <code>storage/</code>)
                    otomatis dikonversi: guru, siswa, jenjang, master, barang, serah terima, FPP, dan admin; PIN admin tetap yang sekarang.
                    Atau pilih backup yang ada di server:
                  </div>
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
            <div className="card-header fw-semibold d-flex align-items-center">
              <span><i className="ri-google-drive-line me-1" />Backup ke Google Drive</span>
              {drive.connected ? <span className="badge text-bg-success ms-2">Terhubung</span> : <span className="badge text-bg-secondary ms-2">Belum terhubung</span>}
            </div>
            <div className="card-body">
              {!drive.connected ? (
                <>
                  <p className="mb-2">Salinan backup dikirim ke Google Drive sekolah, <strong>mingguan</strong> atau <strong>bulanan</strong> (atau kapan saja dengan tombol), supaya data tetap aman walau VPS rusak. Backup harian tetap disimpan di server.</p>
                  {!googleSet ? (
                    <div className="alert alert-warning small mb-2">Isi <strong>Client ID</strong> dan <strong>Client Secret</strong> dulu di <a href="/admin/google">Pengaturan &gt; Login Google</a> (OAuth client yang sama dipakai untuk Drive).</div>
                  ) : null}
                  {!https ? (
                    <div className="alert alert-warning small mb-2">Google hanya menerima alamat <strong>https://</strong>. Pasang domain + SSL dulu: <code>sudo itinv-domain nama.domain.sch.id</code>.</div>
                  ) : null}
                  <ol className="small text-secondary ps-3 mb-3">
                    <li>Di Google Cloud Console (project yang sama dengan Login Google): <strong>APIs &amp; Services &gt; Library</strong>, aktifkan <strong>Google Drive API</strong>.</li>
                    <li>OAuth consent screen &gt; Data access / Scopes: tambahkan <code>.../auth/drive.file</code> (aplikasi hanya bisa melihat file yang ia buat sendiri).</li>
                    <li>Redirect URI sama dengan login Google: <code>{googleRedirectUri()}</code></li>
                    <li>Klik tombol di bawah dan pilih akun Google yang Drive-nya dipakai untuk menyimpan backup.</li>
                  </ol>
                  <a className={'btn btn-primary' + (googleSet && https ? '' : ' disabled')} href="/auth/drive"><i className="ri-google-drive-line me-1" />Hubungkan Google Drive</a>
                </>
              ) : (
                <div className="row g-4">
                  <div className="col-lg-5">
                    <div className="mb-2">Akun: <strong>{drive.email}</strong></div>
                    {drive.folderId ? <div className="mb-2">Folder: <a href={driveFolderUrl(drive.folderId)} target="_blank" rel="noopener">Buka di Google Drive <i className="ri-external-link-line" /></a></div> : <div className="mb-2 text-secondary small">Folder dibuat saat backup pertama.</div>}
                    <div className="mb-2">Jadwal: <strong>{scheduleText(drive)}</strong> · simpan {drive.keep} terakhir</div>
                    <div className="mb-3 small">
                      Terakhir: {drive.lastAt ? <>{fmt.format(new Date(drive.lastAt))} — {drive.lastStatus === 'ok'
                        ? <span className="text-success"><i className="ri-checkbox-circle-line" /> berhasil ({drive.lastMessage})</span>
                        : <span className="text-danger"><i className="ri-error-warning-line" /> gagal: {drive.lastMessage}</span>}</> : 'belum pernah'}
                      {' '}<a className="text-secondary" href="/admin/logs?source=drive">Log Drive</a>
                    </div>
                    <div className="d-flex flex-wrap gap-2">
                      <form method="post" action="/do/admin/backup">
                        <Csrf session={session} />
                        <input type="hidden" name="action" value="drive_now" />
                        <button className="btn btn-primary" type="submit"><i className="ri-upload-cloud-2-line me-1" />Backup ke Google Drive sekarang</button>
                      </form>
                      <a className="btn btn-light" href="/auth/drive">Hubungkan ulang</a>
                      <form method="post" action="/do/admin/backup" data-confirm-delete="Backup otomatis ke Google Drive berhenti. File yang sudah ada di Drive tidak dihapus.">
                        <Csrf session={session} />
                        <input type="hidden" name="action" value="drive_disconnect" />
                        <button className="btn btn-light text-danger" type="submit">Putuskan</button>
                      </form>
                    </div>
                  </div>
                  <div className="col-lg-7">
                    <form method="post" action="/do/admin/backup" className="row g-2 align-items-end mb-3">
                      <Csrf session={session} />
                      <input type="hidden" name="action" value="drive_schedule" />
                      <div className="col-sm-4">
                        <label className="form-label small" htmlFor="dr-schedule">Jadwal otomatis</label>
                        <select className="form-select" id="dr-schedule" name="schedule" defaultValue={drive.schedule}>
                          {Object.entries(DRIVE_SCHEDULES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      </div>
                      <div className="col-sm-3">
                        <label className="form-label small" htmlFor="dr-weekday">Hari (mingguan)</label>
                        <select className="form-select" id="dr-weekday" name="weekday" defaultValue={String(drive.weekday)}>
                          {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                        </select>
                      </div>
                      <div className="col-sm-2">
                        <label className="form-label small" htmlFor="dr-monthday">Tgl (bulanan)</label>
                        <select className="form-select" id="dr-monthday" name="monthday" defaultValue={String(drive.monthday)}>
                          {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                        </select>
                      </div>
                      <div className="col-sm-2">
                        <label className="form-label small" htmlFor="dr-keep">Simpan</label>
                        <input className="form-control" id="dr-keep" name="keep" type="number" min={1} max={100} defaultValue={drive.keep} />
                      </div>
                      <div className="col-sm-1"><button className="btn btn-outline-primary w-100" type="submit" aria-label="Simpan jadwal"><i className="ri-check-line" /></button></div>
                      <div className="col-12 form-text mt-1">Dijalankan bersama backup harian malam (±23.00). &quot;Simpan&quot; = jumlah backup terakhir yang disimpan di Drive; yang lebih lama dihapus otomatis.</div>
                    </form>
                    <div className="small fw-semibold mb-1">Backup di Google Drive</div>
                    {remoteError ? <div className="alert alert-danger small py-2 mb-0">{remoteError}</div> : remote.length ? (
                      <ul className="list-unstyled small mb-0">
                        {remote.map((f) => (
                          <li key={f.id} className="d-flex justify-content-between border-bottom py-1">
                            <span className="font-monospace text-secondary">{f.name}</span>
                            <span className="text-nowrap ms-2">{fmt.format(new Date(f.createdTime))} · {formatBytes(f.size)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : <div className="small text-secondary">Belum ada.</div>}
                    <div className="form-text">Untuk memulihkan dari Drive: unduh file-nya dari Google Drive, lalu unggah di kotak Restore di atas.</div>
                  </div>
                </div>
              )}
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
