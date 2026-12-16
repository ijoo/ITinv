// Pengaturan > Admin Email (khusus PIN): email sekolah yang boleh masuk lewat Google.
import { googleConfig, googleReady, requireStaff } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDateTime } from '@/lib/util';
import { AdminPage, Csrf, Empty, json } from '@/components/ui';

export default async function AssistantsPage() {
  const session = await requireStaff('/admin/assistants');
  const [users, ready, cfg] = await Promise.all([
    all('SELECT id, email::text AS email, name, created_at, last_login_at FROM assistants ORDER BY email'), googleReady(), googleConfig(),
  ]);
  const action = '/do/admin/assistants';
  return (
    <AdminPage title="Admin Email" active="/admin/assistants" session={session}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <p className="text-secondary mb-0">Email sekolah yang bisa masuk ke panel sebagai <strong>admin</strong> dengan Google: semua menu kecuali Identitas, Admin Email, Login Google, Hapus Massal, dan Ganti PIN (khusus login PIN). Admin email tidak bisa melihat atau mengubah daftar ini.</p>
        <button className="btn btn-primary" type="button" data-edit="{}" data-edit-target="#user-modal"><i className="ri-add-line me-1" />Tambah</button>
      </div>
      {!ready ? (
        <div className="alert alert-warning d-flex gap-2"><i className="ri-error-warning-line" /><div>Login Google belum diatur, jadi admin email belum bisa masuk. Buka <a href="/admin/google">Login Google</a>.</div></div>
      ) : null}
      <div className="card">
        <div className="card-body">
          <div className="table-responsive">
            <table className="table align-middle mb-0" data-ip-table="">
              <thead><tr><th data-sortable="">Email</th><th data-sortable="">Nama</th><th data-sortable="">Ditambahkan</th><th data-sortable="">Terakhir masuk</th><th className="text-end">Aksi</th></tr></thead>
              <tbody>
                {!users.length ? <Empty cols={5}>Belum ada admin email. Sementara ini panel hanya bisa dibuka dengan PIN.</Empty> : null}
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.email}</td>
                    <td>{u.name}</td>
                    <td className="text-nowrap" data-sort={u.created_at}>{fmtDateTime(u.created_at)}</td>
                    <td className="text-nowrap" data-sort={u.last_login_at ?? ''}>{u.last_login_at ? fmtDateTime(u.last_login_at) : <span className="text-secondary">Belum pernah</span>}</td>
                    <td className="text-end text-nowrap">
                      <button className="btn btn-light btn-sm me-1" type="button" data-edit={json({ id: u.id, email: u.email, name: u.name })} data-edit-target="#user-modal" aria-label="Ubah"><i className="ri-pencil-line" /></button>
                      <form className="d-inline" method="post" action={action} data-confirm-delete={`${u.email} tidak bisa lagi masuk ke panel dan langsung keluar.`}>
                        <Csrf session={session} />
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="action" value="delete" />
                        <button className="btn btn-danger btn-sm" type="submit" aria-label="Hapus admin email"><i className="ri-delete-bin-line" /></button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="modal fade" id="user-modal" tabIndex={-1} aria-labelledby="user-title" aria-hidden="true">
        <div className="modal-dialog">
          <form className="modal-content" method="post" action={action}>
            <Csrf session={session} />
            <input type="hidden" name="id" value="" />
            <div className="modal-header">
              <h2 className="modal-title h5" id="user-title" data-title-add="Tambah Admin" data-title-edit="Ubah Admin">Admin</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <div className="mb-3">
                <label className="form-label" htmlFor="user-email">Email Google sekolah</label>
                <input className="form-control" id="user-email" name="email" type="email" maxLength={120} required placeholder={'nama@' + (cfg.domains[0] ?? 'sekolah.sch.id')} />
                {cfg.domains.length ? <div className="form-text">Hanya email @{cfg.domains.join(', @')}.</div> : null}
              </div>
              <div className="mb-0">
                <label className="form-label" htmlFor="user-name">Nama <span className="text-secondary">(opsional)</span></label>
                <input className="form-control" id="user-name" name="name" maxLength={80} />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-light" data-bs-dismiss="modal">Batal</button>
              <button type="submit" className="btn btn-primary">Simpan</button>
            </div>
          </form>
        </div>
      </div>
    </AdminPage>
  );
}
