// Login admin: email sekolah lewat Google (utama) atau PIN (cadangan).
import { redirect } from 'next/navigation';
import { getSession, googleReady, pinIsSet, readFlash } from '@/lib/auth';
import { identity, setupDone, uiTheme } from '@/lib/settings';
import { ModernLogin } from '@/components/login';
import { isModern } from '@/lib/theme';
import { asset, readParams, type SearchParams } from '@/lib/page';

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  if (!(await setupDone())) redirect('/setup');
  if (await getSession()) redirect('/admin');
  const p = await readParams(searchParams);
  const [google, pinSet, flash, id, style] = await Promise.all([googleReady(), pinIsSet(), readFlash(), identity(), uiTheme()]);
  const pinError = p.pin === '1';
  if (isModern(style)) return <ModernLogin id={id} google={google} pinSet={pinSet} flash={flash} pinError={pinError} />;
  // Tema klasik (tampilan sebelum v2.8.0).
  return (
    <main className="ip-login">
      <title>{`Masuk | ${id.appName} — ${id.school}`}</title>
      <div className="ip-login-card">
        <img src={asset('images/logo-color.png')} alt="Logo" />
        <h1 className="h4 mb-1">{id.appName}</h1>
        <p className="text-secondary mb-4">{google ? 'Masuk dengan email sekolah' : 'Masukkan PIN admin'}</p>
        {flash ? <div className={'alert alert-' + flash[1]} role="alert">{flash[0]}</div> : null}
        {google ? <a className="btn btn-primary w-100" href="/auth/login"><i className="ri-google-fill me-1" />Masuk dengan Google</a> : null}
        <details className="it-pin-login" open={!google || pinError}>
          <summary className={google ? '' : 'visually-hidden'}>Login dengan PIN admin</summary>
          {!pinSet ? (
            <div className="alert alert-warning mb-0">PIN belum diatur. Jalankan <code>sudo itinv-reset-pin</code> di server.</div>
          ) : (
            <form method="post" action="/auth/pin" autoComplete="off">
              <label className="visually-hidden" htmlFor="pin">PIN</label>
              <input className="form-control ip-pin-input mb-3" id="pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoFocus={!google || pinError} />
              <button className={'btn w-100 ' + (google ? 'btn-light' : 'btn-primary')} type="submit">Masuk dengan PIN</button>
            </form>
          )}
        </details>
      </div>
    </main>
  );
}
