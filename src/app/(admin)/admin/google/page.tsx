// Pengaturan > Login Google (khusus PIN).
import { appUrl, googleConfig, googleReady, googleRedirectUri, readReopen, requireStaff } from '@/lib/auth';
import { AdminPage, Csrf } from '@/components/ui';

export default async function GooglePage() {
  const session = await requireStaff('/admin/google');
  const [cfg, ready, reopen] = await Promise.all([googleConfig(), googleReady(), readReopen<{ google?: { client_id: string; domains: string } }>()]);
  const typed = reopen?.google;
  return (
    <AdminPage title="Login Google" active="/admin/google" session={session}>
      <div className="row g-3">
        <div className="col-xl-7">
          <div className="card">
            <div className="card-header d-flex justify-content-between align-items-center">
              Pengaturan
              <span className={'badge ' + (ready ? 'text-bg-success' : 'text-bg-warning')}>{ready ? 'Aktif' : 'Belum diatur'}</span>
            </div>
            <div className="card-body">
              <form method="post" action="/do/admin/google" autoComplete="off">
                <Csrf session={session} />
                <div className="mb-3">
                  <label className="form-label" htmlFor="client_id">Client ID</label>
                  <input className="form-control" id="client_id" name="client_id" defaultValue={typed?.client_id ?? cfg.client_id} placeholder="1234567890-abc123.apps.googleusercontent.com" spellCheck={false} />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="client_secret">Client Secret</label>
                  <input className="form-control" id="client_secret" name="client_secret" type="password" autoComplete="new-password" spellCheck={false}
                    placeholder={cfg.client_secret !== '' ? 'Tersimpan. Kosongkan bila tidak diganti.' : ''} />
                  <div className="form-text">Disimpan di database server dan tidak pernah ditampilkan lagi.</div>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="domains">Domain email yang boleh masuk</label>
                  <input className="form-control" id="domains" name="domains" defaultValue={typed?.domains ?? cfg.domains.join(', ')} spellCheck={false} />
                  <div className="form-text">Pisahkan dengan koma bila lebih dari satu, mis. <code>sekolah.sch.id</code>. Akun Google di luar domain ini ditolak.</div>
                </div>
                <button className="btn btn-primary" type="submit">Simpan</button>
              </form>
            </div>
          </div>
        </div>
        <div className="col-xl-5">
          <div className="card">
            <div className="card-header">Cara membuat Client ID</div>
            <div className="card-body small">
              <ol className="ps-3 mb-0">
                <li className="mb-2">Buka <a href="https://console.cloud.google.com/" target="_blank" rel="noopener">console.cloud.google.com</a> dengan akun Google sekolah, lalu buat project baru.</li>
                <li className="mb-2"><strong>APIs &amp; Services → OAuth consent screen</strong>: isi nama aplikasi dan email support. Pilih <strong>Internal</strong> bila sekolah memakai Google Workspace. Scope cukup <code>openid</code>, <code>email</code>, <code>profile</code>.</li>
                <li className="mb-2"><strong>Credentials → Create Credentials → OAuth client ID</strong>, tipe <strong>Web application</strong>.</li>
                <li className="mb-2">Authorized JavaScript origins:<br /><code>{appUrl()}</code></li>
                <li className="mb-2">Authorized redirect URIs:<br /><code>{googleRedirectUri()}</code></li>
                <li>Salin Client ID dan Client Secret ke form di samping, lalu Simpan. Daftarkan email di menu Admin & Viewer, lalu coba masuk dari halaman login admin.</li>
              </ol>
              {appUrl().startsWith('http://') ? <div className="alert alert-warning mt-3 mb-0">Google hanya menerima alamat <strong>https://</strong> (kecuali localhost). Pasang domain + SSL dulu: <code>sudo itinv-domain nama.domain.sch.id</code>.</div> : null}
            </div>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
