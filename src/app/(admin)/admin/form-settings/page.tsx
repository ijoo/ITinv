// Pengaturan > Form Serah Terima: tanggal yang dicetak di form.
import { requireStaff } from '@/lib/auth';
import { HANDOVER_DATE_MODES } from '@/lib/config';
import { settings } from '@/lib/settings';
import { today } from '@/lib/util';
import { AdminPage, Csrf } from '@/components/ui';

export default async function FormSettingsPage() {
  const session = await requireStaff('/admin/form-settings');
  const s = await settings(['handover_date_mode', 'handover_date']);
  const mode = s.handover_date_mode ?? 'assigned';
  const fixed = s.handover_date || today();
  return (
    <AdminPage title="Form Serah Terima" active="/admin/form-settings" session={session}>
      <div className="row">
        <div className="col-lg-8 col-xl-6">
          <div className="card">
            <div className="card-header">Tanggal di form</div>
            <div className="card-body">
              <p className="text-secondary">Dipakai pada &quot;Hari / Tanggal&quot; (halaman 1) dan &quot;Tanggal&quot; (halaman Tanda Terima) di semua form yang dicetak dari tombol Form di Serah Terima. Tanggal kembali tetap diambil dari catatan pengembalian.</p>
              <form method="post" action="/do/admin/form-settings">
                <Csrf session={session} />
                {Object.entries(HANDOVER_DATE_MODES).map(([k, label]) => (
                  <div key={k}>
                    <div className="form-check mb-2">
                      <input className="form-check-input" type="radio" name="mode" id={'fs-' + k} value={k} defaultChecked={mode === k} />
                      <label className="form-check-label" htmlFor={'fs-' + k}>{label}</label>
                    </div>
                    {k === 'fixed' ? (
                      <div className="ms-4 mb-3" style={{ maxWidth: '14rem' }}>
                        <label className="visually-hidden" htmlFor="fs-date">Tanggal tetap</label>
                        <input className="form-control" id="fs-date" name="date" type="date" defaultValue={fixed} />
                        <div className="form-text">Mis. tanggal pembagian Chromebook untuk satu angkatan.</div>
                      </div>
                    ) : null}
                  </div>
                ))}
                <button className="btn btn-primary mt-2" type="submit">Simpan</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </AdminPage>
  );
}
