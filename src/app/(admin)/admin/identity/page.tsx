// Pengaturan > Identitas & SSL (khusus PIN): nama aplikasi dan sekolah (judul, sidebar, form cetak), serta alamat
// situs (domain / IP) dengan sertifikat SSL Let's Encrypt dan perpanjangan otomatisnya. Perubahan alamat/SSL
// dijalankan di server oleh itinv-domain (root) lewat itinv-ssl.path; lihat src/lib/ssl.ts.
import { requireStaff } from '@/lib/auth';
import { THEMES, identity, settings, uiTheme } from '@/lib/settings';
import { SSL_ACTION_LABEL, sslInfo, sslJob } from '@/lib/ssl';
import { AdminPage, Csrf } from '@/components/ui';

const fmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: process.env.TZ || 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const isIpv4 = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s);

export default async function IdentityPage() {
  const session = await requireStaff('/admin/identity');
  const [id, info, saved, theme] = await Promise.all([
    identity(), sslInfo(), settings(['ssl_domain', 'ssl_ip', 'ssl_email', 'ssl_primary', 'ssl_enabled']), uiTheme(),
  ]);
  const job = sslJob();
  const busy = job?.state === 'queued' || job?.state === 'running';

  // Isian awal: yang terakhir disimpan dari halaman ini; bila belum ada, dari sertifikat / alamat sekarang.
  const certDomain = info.cert?.names.find((n) => !isIpv4(n)) ?? '';
  const certIp = info.cert?.names.find(isIpv4) ?? '';
  const domain = saved.ssl_domain ?? (certDomain || (isIpv4(info.host) ? '' : info.host));
  const ip = saved.ssl_ip ?? (certIp || (isIpv4(info.host) ? info.host : ''));
  const primary = saved.ssl_primary ?? (isIpv4(info.host) ? 'ip' : 'domain');
  // Cara HTTPS: '1' Let's Encrypt di server ini, 'proxy' lewat reverse proxy lain, '0' tanpa HTTPS.
  const sslMode = info.proxy ? 'proxy' : saved.ssl_enabled && ['1', '0', 'proxy'].includes(saved.ssl_enabled) ? saved.ssl_enabled : '1';

  let certBadge: [string, string] | null = null;
  if (info.cert) {
    const to = Date.parse(info.cert.validTo), from = Date.parse(info.cert.validFrom), left = to - Date.now();
    certBadge = left <= 0 ? ['Kedaluwarsa', 'text-bg-danger'] : left < (to - from) / 6 ? ['Segera habis', 'text-bg-warning'] : ['Aktif', 'text-bg-success'];
  }

  return (
    <AdminPage title="Identitas & SSL" active="/admin/identity" session={session}>
      {busy ? <meta httpEquiv="refresh" content="5" /> : null}
      <div className="row g-3">
        <div className="col-xl-5">
          <div className="card h-100">
            <div className="card-header"><i className="ri-building-line me-1" />Identitas</div>
            <div className="card-body">
              <p className="text-secondary">Tampil di judul halaman, sidebar, halaman login, dan form yang dicetak (serah terima, FPP).</p>
              <form method="post" action="/do/admin/identity" autoComplete="off">
                <Csrf session={session} />
                <div className="mb-3">
                  <label className="form-label" htmlFor="id-app">Nama aplikasi</label>
                  <input className="form-control" id="id-app" name="app_name" maxLength={60} required defaultValue={id.appName} />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="id-school">Nama sekolah</label>
                  <input className="form-control" id="id-school" name="school_name" maxLength={80} required defaultValue={id.school} />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="id-loc">Kota / lokasi</label>
                  <input className="form-control" id="id-loc" name="school_location" maxLength={60} defaultValue={id.location} />
                  <div className="form-text">Dipakai di tanda tangan form, mis. &quot;BSD, 15 November 2026&quot;.</div>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="id-theme">Tema tampilan</label>
                  <select className="form-select" id="id-theme" name="ui_theme" defaultValue={theme}>
                    {Object.entries(THEMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <div className="form-text">Modern: dashboard, halaman login, form, konfirmasi, dan notifikasi bergaya baru. Kompak: Modern dengan jarak lebih rapat, lebih banyak baris muat di layar. Gelap: Modern dengan latar gelap. Otomatis: terang atau gelap mengikuti pengaturan perangkat.</div>
                </div>
                <button className="btn btn-primary" type="submit">Simpan</button>
              </form>
            </div>
          </div>
        </div>

        <div className="col-xl-7" id="ssl">
          <div className="card h-100">
            <div className="card-header"><i className="ri-lock-line me-1" />Alamat &amp; SSL</div>
            <div className="card-body">
              {!info.bridge ? (
                <div className="alert alert-warning small">
                  Pengaturan SSL dari halaman ini belum aktif di server (layanan <code>itinv-ssl.path</code>). Jalankan{' '}
                  <code>sudo itinv-update</code> sekali, atau atur lewat terminal: <code>sudo itinv-domain --help</code>.
                </div>
              ) : null}

              {job ? (
                <div className={'alert small ' + (busy ? 'alert-info' : job.state === 'ok' ? 'alert-success' : 'alert-danger')} role="status">
                  <div className="d-flex align-items-center gap-2">
                    {busy ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : <i className={job.state === 'ok' ? 'ri-checkbox-circle-line' : 'ri-error-warning-line'} />}
                    <strong>{SSL_ACTION_LABEL[job.action] ?? 'Proses'}:</strong> {job.message}
                    {!busy && job.at ? <span className="ms-auto text-nowrap">{fmt.format(new Date(job.at))}</span> : null}
                  </div>
                  {busy ? <div className="mt-1">Halaman memuat ulang sendiri. Bila alamat berubah, aplikasi dimulai ulang beberapa detik.</div> : null}
                  {job.output ? (
                    <details className="mt-2" open={job.state === 'error'}>
                      <summary>Keterangan dari server</summary>
                      <pre className="mb-0 mt-1 small" style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto' }}>{job.output}</pre>
                    </details>
                  ) : null}
                </div>
              ) : null}

              <dl className="row small mb-2">
                <dt className="col-sm-4">Alamat sekarang</dt>
                <dd className="col-sm-8">
                  {info.appUrl ? <a href={info.appUrl}>{info.appUrl}</a> : '-'}{' '}
                  <span className={'badge ' + (info.https ? 'text-bg-success' : 'text-bg-secondary')}>{info.https ? 'HTTPS' : 'HTTP'}</span>
                </dd>
                <dt className="col-sm-4">Sertifikat</dt>
                <dd className="col-sm-8">
                  {info.cert ? (
                    <>
                      {certBadge ? <span className={'badge me-1 ' + certBadge[1]}>{certBadge[0]}</span> : null}
                      {info.cert.names.join(', ')}
                      <div className="text-secondary">
                        {info.cert.issuer} · berlaku s/d {fmt.format(new Date(info.cert.validTo))}
                        {info.proxy ? ' · dipasang di reverse proxy' : ''}
                      </div>
                    </>
                  ) : info.proxy ? (
                    <span className="text-secondary">Dipasang di reverse proxy (aaPanel / Cloudflare), {info.certError || 'tidak terbaca'}</span>
                  ) : info.https ? <span className="text-danger">{info.certError || 'tidak terbaca'}</span> : <span className="text-secondary">Belum memakai HTTPS</span>}
                </dd>
                <dt className="col-sm-4">Perpanjangan otomatis</dt>
                <dd className="col-sm-8">
                  {info.proxy ? <span className="text-secondary">diurus reverse proxy</span> : info.autoRenew === null ? <span className="text-secondary">belum terpasang</span> : (
                    <>
                      <span className={'badge ' + (info.autoRenew ? 'text-bg-success' : 'text-bg-danger')}>{info.autoRenew ? 'Aktif' : 'Mati'}</span>
                      {info.autoRenew && info.nextCheck ? <span className="text-secondary"> · cek berikutnya {fmt.format(info.nextCheck)} (tiap 6 jam)</span> : null}
                    </>
                  )}
                </dd>
              </dl>
              {info.proxy ? (
                <div className="alert alert-info small">
                  <i className="ri-information-line me-1" />HTTPS untuk <strong>{info.host}</strong> diurus reverse proxy, jadi server ini tidak
                  memasang atau memperpanjang sertifikat. Atur sertifikatnya di panel proxy (mis. aaPanel &gt; Website &gt; SSL).
                  Proxy diarahkan ke <code>http://IP-server-ini</code> (port 80).
                </div>
              ) : null}
              {info.bridge && info.autoRenew !== null && !info.proxy ? (
                <div className="d-flex flex-wrap gap-2 mb-3">
                  <form method="post" action="/do/admin/identity"
                    data-confirm={info.autoRenew ? 'Matikan perpanjangan otomatis? Sertifikat untuk IP akan habis dalam ±6 hari bila tidak diperpanjang.' : undefined}>
                    <Csrf session={session} />
                    <input type="hidden" name="section" value="ssl" />
                    <input type="hidden" name="action" value={info.autoRenew ? 'auto_off' : 'auto_on'} />
                    <button className={'btn btn-sm ' + (info.autoRenew ? 'btn-outline-danger' : 'btn-outline-success')} type="submit" disabled={busy}>
                      <i className={(info.autoRenew ? 'ri-pause-circle-line' : 'ri-play-circle-line') + ' me-1'} />
                      {info.autoRenew ? 'Matikan perpanjangan otomatis' : 'Nyalakan perpanjangan otomatis'}
                    </button>
                  </form>
                  {info.cert ? (
                    <form method="post" action="/do/admin/identity">
                      <Csrf session={session} />
                      <input type="hidden" name="section" value="ssl" />
                      <input type="hidden" name="action" value="renew" />
                      <button className="btn btn-sm btn-light" type="submit" disabled={busy}><i className="ri-refresh-line me-1" />Cek &amp; perpanjang sekarang</button>
                    </form>
                  ) : null}
                </div>
              ) : null}
              <p className={'small text-secondary' + (info.proxy ? ' d-none' : '')}>
                Diperpanjang hanya bila sudah waktunya (Let&apos;s Encrypt menentukan jadwalnya). Gagal atau hampir habis dicatat di{' '}
                <a href="/admin/logs?source=ssl">Log</a> dan tampil di Dashboard.
              </p>

              <hr />
              <h3 className="h6">Ubah alamat / SSL</h3>
              <form method="post" action="/do/admin/identity" autoComplete="off"
                data-confirm="Terapkan alamat dan SSL? Aplikasi dimulai ulang beberapa detik; bila alamat berubah, buka alamat baru setelah selesai.">
                <Csrf session={session} />
                <input type="hidden" name="section" value="ssl" />
                <input type="hidden" name="action" value="apply" />
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="ssl-domain">Domain</label>
                    <input className="form-control" id="ssl-domain" name="domain" maxLength={253} placeholder="it.sekolah.sch.id" defaultValue={domain} />
                    <div className="form-text">DNS A record mengarah ke server ini (atau ke reverse proxy bila memakai mode reverse proxy). Kosongkan bila belum ada.</div>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="ssl-ip">Alamat IP</label>
                    <input className="form-control" id="ssl-ip" name="ip" maxLength={15} placeholder="203.0.113.10" defaultValue={ip} inputMode="decimal" />
                    <div className="form-text">Let&apos;s Encrypt hanya untuk IP publik (sertifikat ±6 hari, diperpanjang otomatis). IP LAN boleh untuk reverse proxy / tanpa HTTPS.</div>
                  </div>
                  <div className="col-md-6">
                    <span className="form-label d-block">Alamat utama</span>
                    <div className="form-check form-check-inline">
                      <input className="form-check-input" type="radio" name="primary" id="ssl-p-domain" value="domain" defaultChecked={primary !== 'ip'} />
                      <label className="form-check-label" htmlFor="ssl-p-domain">Domain</label>
                    </div>
                    <div className="form-check form-check-inline">
                      <input className="form-check-input" type="radio" name="primary" id="ssl-p-ip" value="ip" defaultChecked={primary === 'ip'} />
                      <label className="form-check-label" htmlFor="ssl-p-ip">IP</label>
                    </div>
                    <div className="form-text">Dipakai untuk tautan aplikasi; bila hanya satu yang diisi, itulah alamat utamanya.</div>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="ssl-email">Email Let&apos;s Encrypt <span className="text-secondary">(opsional)</span></label>
                    <input className="form-control" id="ssl-email" name="email" type="email" maxLength={120} placeholder="it@sekolah.sch.id" defaultValue={saved.ssl_email ?? ''} />
                  </div>
                  <div className="col-12">
                    <span className="form-label d-block">HTTPS</span>
                    <div className="form-check">
                      <input className="form-check-input" type="radio" name="ssl" id="ssl-le" value="1" defaultChecked={sslMode === '1'} />
                      <label className="form-check-label" htmlFor="ssl-le">Sertifikat Let&apos;s Encrypt di server ini (gratis)</label>
                      <div className="form-text mt-0">Domain / IP publik harus langsung mengarah ke server ini dan port 80 terbuka dari internet.</div>
                    </div>
                    <div className="form-check mt-1">
                      <input className="form-check-input" type="radio" name="ssl" id="ssl-proxy" value="proxy" defaultChecked={sslMode === 'proxy'} />
                      <label className="form-check-label" htmlFor="ssl-proxy">Lewat reverse proxy (aaPanel, Cloudflare, Nginx Proxy Manager)</label>
                      <div className="form-text mt-0">
                        Pilih ini bila server ada di jaringan lokal (IP LAN) dan domain + SSL-nya dipasang di panel lain yang meneruskan ke
                        server ini. Isi domainnya; server ini tidak meminta sertifikat sendiri.
                      </div>
                    </div>
                    <div className="form-check mt-1">
                      <input className="form-check-input" type="radio" name="ssl" id="ssl-off" value="0" defaultChecked={sslMode === '0'} />
                      <label className="form-check-label" htmlFor="ssl-off">Tanpa HTTPS (HTTP saja)</label>
                    </div>
                    <div className="form-text">
                      Bila sertifikat gagal, alamat dan sertifikat yang sekarang tetap dipakai.
                      Login Google & backup Google Drive butuh domain (Google tidak menerima alamat IP).
                    </div>
                  </div>
                </div>
                <button className="btn btn-primary mt-3" type="submit" disabled={busy || !info.bridge}>
                  <i className="ri-shield-check-line me-1" />Terapkan
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
