// Setup awal lewat web (sekali saja): identitas dan PIN admin. Login Google, admin email, dan jenjang diatur
// nanti di Pengaturan (jenjang bawaan dibuat otomatis).
// Butuh token setup yang dicetak installer (/etc/itinv/env, SETUP_TOKEN). Setelah selesai halaman ini tertutup.
import { redirect } from 'next/navigation';
import { readFlash, readReopen } from '@/lib/auth';
import { identity, setupDone } from '@/lib/settings';
import { asset, readParams, type SearchParams } from '@/lib/page';

type Typed = Record<string, string>;

export default async function SetupPage({ searchParams }: { searchParams: SearchParams }) {
  if (await setupDone()) redirect('/admin/login');
  const p = await readParams(searchParams);
  const [flash, typed, id] = await Promise.all([readFlash(), readReopen<{ setup?: Typed }>(), identity()]);
  const v: Typed = typed?.setup ?? {};
  return (
    <main className="ip-setup">
      <title>Setup awal | Inventory IT</title>
      <div className="container py-4" style={{ maxWidth: 760 }}>
        <div className="text-center mb-4">
          <img src={asset('images/logo-color.png')} alt="Logo" style={{ height: 64 }} />
          <h1 className="h3 mt-3 mb-1">Setup awal</h1>
          <p className="text-secondary mb-0">Isi sekali saja. Setelah disimpan, halaman ini tertutup dan Anda langsung masuk ke panel admin.</p>
        </div>
        {flash ? <div className={'alert alert-' + flash[1]} role="alert">{flash[0]}</div> : null}
        <form method="post" action="/setup-submit" autoComplete="off">
          <div className="card mb-3">
            <div className="card-header fw-semibold">Token setup</div>
            <div className="card-body">
              <label className="form-label" htmlFor="su-token">Token dari installer</label>
              <input className="form-control font-monospace" id="su-token" name="token" required defaultValue={p.token ?? v.token ?? ''} placeholder="XXXXXXXX-XXXXXXXX" spellCheck={false} />
              <div className="form-text">Dicetak di akhir instalasi. Lihat lagi di server: <code>sudo grep SETUP_TOKEN /etc/itinv/env</code>.</div>
            </div>
          </div>

          <div className="card mb-3">
            <div className="card-header fw-semibold"><span className="badge text-bg-primary me-2">1</span>Identitas</div>
            <div className="card-body row g-2">
              <div className="col-sm-6">
                <label className="form-label" htmlFor="su-app">Nama aplikasi</label>
                <input className="form-control" id="su-app" name="app_name" maxLength={60} required defaultValue={v.app_name ?? id.appName} />
              </div>
              <div className="col-sm-6">
                <label className="form-label" htmlFor="su-school">Nama sekolah</label>
                <input className="form-control" id="su-school" name="school_name" maxLength={80} required defaultValue={v.school_name ?? id.school} />
              </div>
              <div className="col-sm-6">
                <label className="form-label" htmlFor="su-loc">Kota / lokasi</label>
                <input className="form-control" id="su-loc" name="school_location" maxLength={60} defaultValue={v.school_location ?? id.location} />
                <div className="form-text">Untuk tanda tangan form cetak.</div>
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div className="card-header fw-semibold"><span className="badge text-bg-primary me-2">2</span>PIN admin</div>
            <div className="card-body row g-2">
              <div className="col-sm-6">
                <label className="form-label" htmlFor="su-pin">PIN admin (6 digit)</label>
                <input className="form-control" id="su-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="new-password" />
              </div>
              <div className="col-sm-6">
                <label className="form-label" htmlFor="su-pin2">Ulangi PIN</label>
                <input className="form-control" id="su-pin2" name="pin_confirm" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="new-password" />
              </div>
              <div className="col-12">
                <div className="form-text mt-0">PIN memberi akses penuh (termasuk Hapus Massal dan pengaturan login). Simpan baik-baik; bisa direset di server dengan <code>sudo itinv-reset-pin</code>.</div>
              </div>
            </div>
          </div>

          <p className="small text-secondary">Login Google, admin email, jenjang, dan form serah terima bisa diatur setelah ini di menu Pengaturan. Data guru, siswa, dan barang bisa diimpor dari CSV.</p>

          <button className="btn btn-primary btn-lg w-100" type="submit"><i className="ri-check-line me-1" />Simpan dan masuk</button>
        </form>
      </div>
    </main>
  );
}
