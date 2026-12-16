// Ganti PIN (khusus login PIN).
import { requireStaff } from '@/lib/auth';
import { AdminPage, Csrf } from '@/components/ui';

export default async function PinPage() {
  const session = await requireStaff('/admin/pin');
  return (
    <AdminPage title="Ganti PIN" active="/admin/pin" session={session}>
      <div className="row">
        <div className="col-md-6 col-xl-4">
          <div className="card">
            <div className="card-body">
              <form method="post" action="/do/admin/pin" autoComplete="off">
                <Csrf session={session} />
                <div className="mb-3">
                  <label className="form-label" htmlFor="old_pin">PIN lama</label>
                  <input className="form-control" id="old_pin" name="old_pin" type="password" inputMode="numeric" maxLength={6} required />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="new_pin">PIN baru (6 digit)</label>
                  <input className="form-control" id="new_pin" name="new_pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="new_pin_confirm">Ulangi PIN baru</label>
                  <input className="form-control" id="new_pin_confirm" name="new_pin_confirm" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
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
