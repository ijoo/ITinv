// Pengaturan > Identitas (khusus PIN): nama aplikasi dan sekolah di judul, sidebar, dan form cetak.
import { requireStaff } from '@/lib/auth';
import { identity } from '@/lib/settings';
import { AdminPage, Csrf } from '@/components/ui';

export default async function IdentityPage() {
  const session = await requireStaff('/admin/identity');
  const id = await identity();
  return (
    <AdminPage title="Identitas" active="/admin/identity" session={session}>
      <div className="row">
        <div className="col-lg-8 col-xl-6">
          <div className="card">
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
                <button className="btn btn-primary" type="submit">Simpan</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
