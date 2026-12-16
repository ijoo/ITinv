// Master (template spesifikasi) laptop/Chromebook (port app/views/models-page.php).
import type { Session } from '@/lib/auth';
import { CATEGORIES, type Cat } from '@/lib/config';
import { modelsAll } from '@/lib/inventory';
import { doUrl } from '@/lib/page';
import { gbText, thisYear } from '@/lib/util';
import { AdminPage, Csrf, json } from '@/components/ui';

export async function ModelsView({ cat, session }: { cat: Cat; session: Session }) {
  const c = CATEGORIES[cat];
  const what = c.label;
  const models = await modelsAll(cat);
  const action = doUrl(c.models_url!);
  return (
    <AdminPage title={'Master ' + what} active={c.models_url!} session={session}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <p className="text-secondary mb-0">Template spesifikasi per pengadaan. Saat menambah {what}, pilih master lalu cukup isi label dan serial number.</p>
        <div className="d-flex gap-2">
          <a className="btn btn-light" href={`/admin/import?type=${cat}-models`}><i className="ri-file-upload-line me-1" />Impor</a>
          <button className="btn btn-primary" type="button" data-edit="{}" data-edit-target="#model-modal"><i className="ri-add-line me-1" />Tambah</button>
        </div>
      </div>
      <div className="card">
        <div className="card-body">
          <div className="table-responsive">
            <table className="table align-middle mb-0" data-ip-table="" data-page-size="50">
              <thead><tr>
                <th data-sortable="">Brand</th><th data-sortable="">Merk / Type</th><th data-sortable="">Processor</th><th data-sortable="">RAM</th>
                <th data-sortable="">Storage</th><th data-sortable="">Tahun</th><th data-sortable="">{what}</th><th className="text-end">Aksi</th>
              </tr></thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.id}>
                    <td>{m.brand}</td>
                    <td>{m.model}{m.note ? <div className="small text-secondary">{m.note}</div> : null}</td>
                    <td>{m.processor}</td>
                    <td data-sort={m.ram_gb ?? 0}>{gbText(m.ram_gb)}</td>
                    <td data-sort={m.storage_gb ?? 0}>{gbText(m.storage_gb)}</td>
                    <td>{m.year ?? ''}</td>
                    <td data-sort={m.items}>{m.items}</td>
                    <td className="text-end text-nowrap">
                      <button className="btn btn-light btn-sm me-1" type="button" data-edit-target="#model-modal" aria-label="Ubah"
                        data-edit={json(Object.fromEntries(['id', 'brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'note'].map((k) => [k, m[k] ?? null])))}>
                        <i className="ri-pencil-line" />
                      </button>
                      <form className="d-inline" method="post" action={action} data-confirm-delete={`Master ${m.brand} ${m.model} dihapus. Data ${what} yang memakainya tetap ada.`}>
                        <Csrf session={session} />
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="action" value="delete" />
                        <button className="btn btn-danger btn-sm" type="submit" aria-label="Hapus"><i className="ri-delete-bin-line" /></button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="modal fade" id="model-modal" tabIndex={-1} aria-labelledby="model-title" aria-hidden="true">
        <div className="modal-dialog modal-lg">
          <form className="modal-content" method="post" action={action}>
            <Csrf session={session} />
            <input type="hidden" name="id" value="" />
            <div className="modal-header">
              <h2 className="modal-title h5" id="model-title" data-title-add={'Tambah Master ' + what} data-title-edit={'Ubah Master ' + what}>Master</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <div className="row g-2">
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="md-brand">Brand</label>
                  <input className="form-control" id="md-brand" name="brand" maxLength={60} required list="md-brands" />
                  <datalist id="md-brands">{[...new Set(models.map((m) => m.brand as string))].map((b) => <option key={b} value={b} />)}</datalist>
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="md-model">Merk / Type</label>
                  <input className="form-control" id="md-model" name="model" maxLength={80} required />
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="md-processor">Processor</label>
                  <input className="form-control" id="md-processor" name="processor" maxLength={80} />
                </div>
                <div className="col-4 col-sm-2">
                  <label className="form-label" htmlFor="md-ram">RAM (GB)</label>
                  <input className="form-control" id="md-ram" name="ram_gb" type="number" min={1} max={1048576} inputMode="numeric" />
                </div>
                <div className="col-4 col-sm-2">
                  <label className="form-label" htmlFor="md-storage">Storage (GB)</label>
                  <input className="form-control" id="md-storage" name="storage_gb" type="number" min={1} max={1048576} inputMode="numeric" />
                </div>
                <div className="col-4 col-sm-2">
                  <label className="form-label" htmlFor="md-year">Tahun</label>
                  <input className="form-control" id="md-year" name="year" type="number" min={1990} max={thisYear() + 1} inputMode="numeric" placeholder={String(thisYear())} />
                </div>
                <div className="col-12">
                  <label className="form-label" htmlFor="md-note">Catatan</label>
                  <input className="form-control" id="md-note" name="note" maxLength={300} placeholder="mis. pengadaan Juli, garansi 3 tahun" />
                </div>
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
