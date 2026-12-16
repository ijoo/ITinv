// Pengaturan > Jenjang.
import { requireStaff } from '@/lib/auth';
import { levelsAll } from '@/lib/inventory';
import { AdminPage, Csrf, Empty, LevelBadge, json } from '@/components/ui';

export default async function LevelsPage() {
  const session = await requireStaff('/admin/levels');
  const levels = await levelsAll();
  const action = '/do/admin/levels';
  return (
    <AdminPage title="Jenjang" active="/admin/levels" session={session}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <p className="text-secondary mb-0">Jenjang mengajar untuk Data Guru. Urutan menentukan urutan di pilihan dan filter.</p>
        <button className="btn btn-primary" type="button" data-edit="{}" data-edit-target="#level-modal"><i className="ri-add-line me-1" />Tambah</button>
      </div>
      <div className="row">
        <div className="col-lg-8 col-xl-6">
          <div className="card">
            <div className="card-body">
              <div className="table-responsive">
                <table className="table align-middle mb-0">
                  <thead><tr><th>Jenjang</th><th>Urutan</th><th>Guru</th><th className="text-end">Aksi</th></tr></thead>
                  <tbody>
                    {!levels.length ? <Empty cols={4}>Belum ada jenjang.</Empty> : null}
                    {levels.map((l) => (
                      <tr key={l.id}>
                        <td><LevelBadge level={l.name} /></td>
                        <td>{l.sort}</td>
                        <td>{l.teachers ? <a href={'/admin/teachers?level=' + l.id}>{l.teachers} guru</a> : <span className="text-secondary">0</span>}</td>
                        <td className="text-end text-nowrap">
                          <button className="btn btn-light btn-sm me-1" type="button" data-edit={json({ id: l.id, name: l.name, sort: l.sort })} data-edit-target="#level-modal" aria-label="Ubah"><i className="ri-pencil-line" /></button>
                          {!l.teachers ? (
                            <form className="d-inline" method="post" action={action} data-confirm-delete={`Jenjang ${l.name} dihapus.`}>
                              <Csrf session={session} />
                              <input type="hidden" name="id" value={l.id} />
                              <input type="hidden" name="action" value="delete" />
                              <button className="btn btn-danger btn-sm" type="submit" aria-label="Hapus"><i className="ri-delete-bin-line" /></button>
                            </form>
                          ) : (
                            <button className="btn btn-danger btn-sm" type="button" disabled title="Masih dipakai guru" aria-label="Tidak bisa dihapus: masih dipakai guru"><i className="ri-delete-bin-line" /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="modal fade" id="level-modal" tabIndex={-1} aria-labelledby="level-title" aria-hidden="true">
        <div className="modal-dialog modal-sm">
          <form className="modal-content" method="post" action={action}>
            <Csrf session={session} />
            <input type="hidden" name="id" value="" />
            <div className="modal-header">
              <h2 className="modal-title h5" id="level-title" data-title-add="Tambah Jenjang" data-title-edit="Ubah Jenjang">Jenjang</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <div className="mb-3">
                <label className="form-label" htmlFor="lv-name">Nama jenjang</label>
                <input className="form-control" id="lv-name" name="name" maxLength={30} required placeholder="mis. SH" />
              </div>
              <div>
                <label className="form-label" htmlFor="lv-sort">Urutan</label>
                <input className="form-control" id="lv-sort" name="sort" type="number" min={0} max={9999} placeholder="otomatis di akhir" />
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
