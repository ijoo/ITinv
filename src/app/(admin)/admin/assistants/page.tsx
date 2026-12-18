// Pengaturan > Admin & Viewer (khusus superadmin/PIN): email sekolah yang boleh masuk lewat Google, dengan perannya.
import { googleConfig, googleReady, requireStaff } from '@/lib/auth';
import { all } from '@/lib/db';
import { fmtDateTime } from '@/lib/util';
import { AdminPage, Csrf, Empty, json } from '@/components/ui';
import { GOOGLE_ROLES, ROLES } from '@/lib/config';

export default async function AssistantsPage() {
  const session = await requireStaff('/admin/assistants');
  const [users, ready, cfg] = await Promise.all([
    all("SELECT id, email::text AS email, name, CASE WHEN role = 'viewer' THEN 'viewer' ELSE 'admin' END AS role, created_at, last_login_at FROM assistants ORDER BY email"), googleReady(), googleConfig(),
  ]);
  const action = '/do/admin/assistants';
  return (
    <AdminPage title="Admin & Viewer" active="/admin/assistants" session={session}>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div className="text-secondary">
          <p className="mb-1">Email sekolah yang bisa masuk ke panel dengan Google, sesuai perannya:</p>
          <ul className="mb-0 small">
            <li><strong>Admin</strong>: kelola semua data (tambah, ubah, hapus, serah terima, perbaikan, impor/ekspor, Trash). Tidak bisa membuka pengaturan sistem: Identitas &amp; SSL, Backup &amp; Restore, Hapus Massal, Admin &amp; Viewer, Login Google, Ganti PIN, Log.</li>
            <li><strong>Viewer</strong>: hanya melihat dan mencari Data Laptop dan Data Chromebook. Tidak bisa menambah, mengubah, menghapus, atau ekspor.</li>
            <li><strong>Superadmin</strong>: login dengan PIN, semua menu.</li>
          </ul>
        </div>
        <button className="btn btn-primary" type="button" data-edit="{}" data-edit-target="#user-modal"><i className="ri-add-line me-1" />Tambah</button>
      </div>
      {!ready ? (
        <div className="alert alert-warning d-flex gap-2"><i className="ri-error-warning-line" /><div>Login Google belum diatur, jadi admin email belum bisa masuk. Buka <a href="/admin/google">Login Google</a>.</div></div>
      ) : null}
      <div className="card">
        <div className="card-body">
          <div className="table-responsive">
            <table className="table align-middle mb-0" data-ip-table="">
              <thead><tr><th data-sortable="">Email</th><th data-sortable="">Nama</th><th data-sortable="">Peran</th><th data-sortable="">Ditambahkan</th><th data-sortable="">Terakhir masuk</th><th className="text-end">Aksi</th></tr></thead>
              <tbody>
                {!users.length ? <Empty cols={6}>Belum ada email terdaftar. Sementara ini panel hanya bisa dibuka dengan PIN.</Empty> : null}
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.email}</td>
                    <td>{u.name}</td>
                    <td data-sort={u.role}><span className={'badge ' + (u.role === 'viewer' ? 'text-bg-secondary' : 'text-bg-info')}>{ROLES[u.role as 'admin' | 'viewer'].label}</span></td>
                    <td className="text-nowrap" data-sort={u.created_at}>{fmtDateTime(u.created_at)}</td>
                    <td className="text-nowrap" data-sort={u.last_login_at ?? ''}>{u.last_login_at ? fmtDateTime(u.last_login_at) : <span className="text-secondary">Belum pernah</span>}</td>
                    <td className="text-end text-nowrap">
                      <button className="btn btn-light btn-sm me-1" type="button" data-edit={json({ id: u.id, email: u.email, name: u.name, role: u.role })} data-edit-target="#user-modal" aria-label="Ubah"><i className="ri-pencil-line" /></button>
                      <form className="d-inline" method="post" action={action} data-confirm-delete={`${u.email} tidak bisa lagi masuk ke panel dan langsung keluar.`}>
                        <Csrf session={session} />
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="action" value="delete" />
                        <button className="btn btn-danger btn-sm" type="submit" aria-label={'Hapus ' + u.email}><i className="ri-delete-bin-line" /></button>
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
              <h2 className="modal-title h5" id="user-title" data-title-add="Tambah Email" data-title-edit="Ubah Email">Email</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <div className="mb-3">
                <label className="form-label" htmlFor="user-email">Email Google sekolah</label>
                <input className="form-control" id="user-email" name="email" type="email" maxLength={120} required placeholder={'nama@' + (cfg.domains[0] ?? 'sekolah.sch.id')} />
                {cfg.domains.length ? <div className="form-text">Hanya email @{cfg.domains.join(', @')}.</div> : null}
              </div>
              <div className="mb-3">
                <label className="form-label" htmlFor="user-name">Nama <span className="text-secondary">(opsional)</span></label>
                <input className="form-control" id="user-name" name="name" maxLength={80} />
              </div>
              <fieldset className="mb-0">
                <legend className="form-label fs-6 mb-1">Peran</legend>
                {GOOGLE_ROLES.map((r) => (
                  <div className="form-check mb-1" key={r}>
                    <input className="form-check-input" type="radio" name="role" id={'user-role-' + r} value={r} defaultChecked={r === 'admin'} />
                    <label className="form-check-label" htmlFor={'user-role-' + r}><strong>{ROLES[r].label}</strong> <span className="small text-secondary">{ROLES[r].desc}</span></label>
                  </div>
                ))}
              </fieldset>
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
