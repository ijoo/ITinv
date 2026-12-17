// Halaman login tampilan modern (v2.9.0). Gaya di public/assets/css/login.css (kelas .ip-signin).
// Kembali ke tampilan lama: Pengaturan > Identitas & SSL > Tampilan halaman login > Klasik.
import type { Identity } from '@/lib/settings';
import { asset } from '@/lib/page';

function GoogleMark() {
  return (
    <svg className="ip-signin-g" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function ModernLogin({ id, google, pinSet, flash, pinError }: {
  id: Identity; google: boolean; pinSet: boolean; flash: [string, string] | null; pinError: boolean;
}) {
  const year = new Date().getFullYear();
  const pinForm = !pinSet ? (
    <div className="alert alert-warning mb-0">PIN belum diatur. Jalankan <code>sudo itinv-reset-pin</code> di server.</div>
  ) : (
    <form method="post" action="/auth/pin" autoComplete="off" className="ip-signin-pin">
      <label className="form-label" htmlFor="pin">PIN admin</label>
      <input className="form-control ip-signin-pin-input" id="pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}"
        maxLength={6} required autoFocus={!google || pinError} placeholder="••••••" aria-describedby="pin-help" />
      <div className="form-text" id="pin-help">6 digit angka.</div>
      <button className={'btn w-100 ip-signin-btn ' + (google ? 'btn-outline-primary' : 'btn-primary')} type="submit">Masuk dengan PIN</button>
    </form>
  );
  return (
    <main className="ip-signin">
      <title>{`Masuk | ${id.appName} — ${id.school}`}</title>
      <section className="ip-signin-brand" aria-label={id.school}>
        <img className="ip-signin-logo" src={asset('images/logo-white.png')} alt={'Logo ' + id.school} />
        <div className="ip-signin-brand-text">
          <p className="ip-signin-app">{id.appName}</p>
          <p className="ip-signin-school">{id.school}{id.location && !id.school.includes(id.location) ? ' · ' + id.location : ''}</p>
        </div>
        <p className="ip-signin-copy">&copy; {year} {id.school}</p>
      </section>
      <section className="ip-signin-panel">
        <div className="ip-signin-form">
          <h1 className="ip-signin-title">Masuk</h1>
          <p className="ip-signin-sub">{google ? 'Gunakan akun email sekolah Anda.' : 'Masukkan PIN admin untuk melanjutkan.'}</p>
          {flash ? (
            <div className={'alert alert-' + flash[1] + ' ip-signin-alert'} role="alert">
              <i className={(flash[1] === 'danger' ? 'ri-error-warning-line' : 'ri-information-line') + ' me-2'} aria-hidden="true" />{flash[0]}
            </div>
          ) : null}
          {google ? (
            <>
              <a className="btn ip-signin-google ip-signin-btn w-100" href="/auth/login"><GoogleMark />Masuk dengan Google</a>
              <details className="ip-signin-more" open={pinError}>
                <summary><span>atau masuk dengan PIN admin</span></summary>
                {pinForm}
              </details>
            </>
          ) : pinForm}
        </div>
      </section>
    </main>
  );
}
