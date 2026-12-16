// Bagian form bersama: isian spesifikasi, popup Ajukan Perbaikan, popup Pinjamkan (port app/views/*-fields/modal.php).
import { CATEGORIES, GRADES, HOLDERS, catHas, typeLabel, type Cat } from '@/lib/config';
import type { Row } from '@/lib/inventory';
import { thisYear, today } from '@/lib/util';

/** Isian spesifikasi barang sesuai kategori, plus pencarian Master untuk laptop/Chromebook. */
export function SpecFields({ cat, idp, nm = (n) => n, brandList }: { cat: Cat; idp: string; nm?: (n: string) => string; brandList?: string }) {
  const c = CATEGORIES[cat];
  const master = c.kind === 'assign';
  const spec = catHas(cat, 'spec');
  return (
    <>
      {master ? (
        <div className="mb-3 inv-master">
          <label className="form-label" htmlFor={idp + '-master'}><i className="ri-stack-line me-1" />Isi dari Master {c.label}</label>
          <div className="inv-ac">
            <input className="form-control" id={idp + '-master'} data-ac="model" data-ac-cat={cat} data-ac-target={'#' + idp + '-spec'} placeholder="Ketik brand, type, atau tahun" autoComplete="off" />
          </div>
          <div className="form-text">Pilih master untuk mengisi spesifikasi di bawah, lalu cukup isi label dan serial number.</div>
        </div>
      ) : null}
      <div className="row g-2" id={idp + '-spec'}>
        {master ? <input type="hidden" name={nm('model_id')} value="" /> : null}
        <div className="col-sm-6">
          <label className="form-label" htmlFor={idp + '-brand'}>Brand</label>
          <input className="form-control" id={idp + '-brand'} name={nm('brand')} maxLength={60} required list={brandList} />
        </div>
        {catHas(cat, 'model') ? (
          <div className="col-sm-6">
            <label className="form-label" htmlFor={idp + '-model'}>{typeLabel(cat).replace('/', ' / ')}</label>
            <input className="form-control" id={idp + '-model'} name={nm('model')} maxLength={80} required />
          </div>
        ) : null}
        {spec ? (
          <>
            <div className="col-sm-6">
              <label className="form-label" htmlFor={idp + '-processor'}>Processor</label>
              <input className="form-control" id={idp + '-processor'} name={nm('processor')} maxLength={80} />
            </div>
            <div className="col-4 col-sm-2">
              <label className="form-label" htmlFor={idp + '-ram'}>RAM (GB)</label>
              <input className="form-control" id={idp + '-ram'} name={nm('ram_gb')} type="number" min={1} max={1048576} inputMode="numeric" />
            </div>
            <div className="col-4 col-sm-2">
              <label className="form-label" htmlFor={idp + '-storage'}>Storage (GB)</label>
              <input className="form-control" id={idp + '-storage'} name={nm('storage_gb')} type="number" min={1} max={1048576} inputMode="numeric" />
            </div>
          </>
        ) : null}
        <div className={spec ? 'col-4 col-sm-2' : 'col-sm-6'}>
          <label className="form-label" htmlFor={idp + '-year'}>{spec ? 'Tahun' : 'Tahun perolehan'}</label>
          <input className="form-control" id={idp + '-year'} name={nm('year')} type="number" min={1990} max={thisYear() + 1} inputMode="numeric" placeholder={String(thisYear())} />
        </div>
      </div>
    </>
  );
}

/** Popup Ajukan Perbaikan (FPP). Dikirim lewat inventory.js ke /api/repair, lalu halaman cetak A5 dibuka di tab baru. */
export function RepairModal() {
  return (
    <div className="modal fade" id="repair-modal" tabIndex={-1} aria-labelledby="repair-title" aria-hidden="true">
      <div className="modal-dialog">
        <form className="modal-content" id="repair-form" noValidate>
          <input type="hidden" name="item_id" value="" />
          <div className="modal-header">
            <h2 className="modal-title h5" id="repair-title">Ajukan Perbaikan</h2>
            <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
          </div>
          <div className="modal-body">
            <div className="alert alert-danger d-none" role="alert" data-repair-error="" />
            <div className="inv-picked mb-3" data-repair-item="" />
            <div className="row g-2">
              <div className="col-sm-6">
                <label className="form-label" htmlFor="rp-fpp">No FPP</label>
                <input className="form-control" id="rp-fpp" name="fpp_no" maxLength={30} required autoComplete="off" placeholder="mis. BSD25212" />
              </div>
              <div className="col-sm-6">
                <label className="form-label" htmlFor="rp-date">Tanggal</label>
                <input className="form-control" id="rp-date" name="request_date" type="date" required defaultValue={today()} />
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="rp-desc">Keterangan</label>
                <textarea className="form-control" id="rp-desc" name="description" rows={4} maxLength={500} required placeholder={'mis. Pemakaian sejak 2022\nBaterai bocor\nServis pertama'} />
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-light" data-bs-dismiss="modal">Batal</button>
            <button type="submit" className="btn btn-primary"><i className="ri-printer-line me-1" />Simpan &amp; cetak FPP</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Popup Pinjamkan laptop/Chromebook. Dikirim lewat inventory.js ke /api/assign. */
export function AssignModal({ cat, levels }: { cat: Cat; levels: Row[] }) {
  const c = CATEGORIES[cat];
  const h = HOLDERS[c.holder!];
  const who = h.label.toLowerCase();
  const student = c.holder === 'student';
  const outLabel = h.status[h.out][0];
  return (
    <div className="modal fade" id="assign-modal" tabIndex={-1} aria-labelledby="assign-title" aria-hidden="true" data-bs-backdrop="static">
      <div className="modal-dialog modal-lg modal-dialog-scrollable modal-fullscreen-md-down">
        <form className="modal-content" id="assign-form" noValidate data-cat={cat} data-what={c.label} data-who={who} data-out-label={outLabel} data-back={c.assign_url}>
          <div className="modal-header">
            <h2 className="modal-title h5" id="assign-title">Pinjamkan {c.label}</h2>
            <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
          </div>
          <div className="modal-body">
            <div className="alert alert-danger d-none" role="alert" data-assign-error="" />

            <section className="inv-step">
              <h3 className="inv-step-title"><span>1</span>{h.label}</h3>
              <label className="form-label" htmlFor="as-holder">Nama {who} atau {h.code_label}</label>
              <div className="inv-ac">
                <input className="form-control" id="as-holder" data-ac="holder" data-ac-cat={cat} placeholder={'Ketik nama atau ' + h.code_label} autoComplete="off" maxLength={100} required />
              </div>
              <input type="hidden" name="holder_id" value="" />
              <div className="inv-picked d-none" data-picked="holder" />
              <div className="inv-new d-none" data-new="holder">
                <p className="small mb-2"><i className="ri-user-add-line me-1" />{h.label} belum ada di database. Data ini akan <strong>ditambahkan</strong> ke Data {h.label}.</p>
                <div className="row g-2">
                  {!student ? (
                    <div className="col-sm-6">
                      <label className="form-label" htmlFor="as-level">Jenjang mengajar</label>
                      <select className="form-select" id="as-level" name="holder[level_id]">
                        <option value="">Pilih jenjang</option>
                        {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                    </div>
                  ) : null}
                  <div className="col-sm-6">
                    <label className="form-label" htmlFor="as-code">{h.code_label} <span className="text-secondary">(opsional)</span></label>
                    <input className="form-control" id="as-code" name="holder[code]" maxLength={30} autoComplete="off" />
                  </div>
                  {student ? (
                    <>
                      <div className="col-6 col-sm-3">
                        <label className="form-label" htmlFor="as-grade">Kelas</label>
                        <select className="form-select" id="as-grade" name="holder[grade]">
                          <option value="">-</option>
                          {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </div>
                      <div className="col-6 col-sm-3">
                        <label className="form-label" htmlFor="as-cohort">Angkatan</label>
                        <input className="form-control" id="as-cohort" name="holder[cohort]" type="number" min={2000} max={2100} inputMode="numeric" placeholder={String(thisYear())} />
                      </div>
                    </>
                  ) : null}
                </div>
              </div>
            </section>

            <section className="inv-step">
              <h3 className="inv-step-title"><span>2</span>{c.label}</h3>
              <label className="form-label" htmlFor="as-item">Label atau serial number</label>
              <div className="inv-ac">
                <input className="form-control" id="as-item" data-ac="item" data-ac-cat={cat} placeholder="Ketik label atau SN" autoComplete="off" maxLength={60} required />
              </div>
              <input type="hidden" name="item_id" value="" />
              <div className="inv-picked d-none" data-picked="item" />
              <div className="inv-new d-none" data-new="item">
                <p className="small mb-2"><i className="ri-add-box-line me-1" />{c.label} belum ada di database. Data ini akan <strong>ditambahkan</strong> ke Data {c.label}.</p>
                <div className="row g-2 mb-3">
                  <div className="col-sm-6">
                    <label className="form-label" htmlFor="as-label">Label</label>
                    <input className="form-control" id="as-label" name="item[label]" maxLength={40} />
                  </div>
                  <div className="col-sm-6">
                    <label className="form-label" htmlFor="as-serial">Serial number</label>
                    <input className="form-control" id="as-serial" name="item[serial]" maxLength={60} />
                  </div>
                </div>
                <SpecFields cat={cat} idp="as" nm={(n) => 'item[' + n + ']'} />
              </div>
            </section>

            <section className="inv-step">
              <h3 className="inv-step-title"><span>3</span>Peminjaman</h3>
              <p className="small text-secondary">Dipinjamkan selama {who} masih di sekolah. Catat pengembaliannya saat {who} {outLabel.toLowerCase()} atau barangnya ditukar.</p>
              <div className="row g-2">
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="as-date">Tanggal serah</label>
                  <input className="form-control" id="as-date" name="assigned_at" type="date" max={today()} defaultValue={today()} required />
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="as-cond">Kondisi saat diserahkan</label>
                  <input className="form-control" id="as-cond" name="condition_out" maxLength={200} placeholder="mis. baik, dengan charger dan tas" />
                </div>
                <div className="col-12">
                  <label className="form-label" htmlFor="as-note">Catatan</label>
                  <input className="form-control" id="as-note" name="note" maxLength={300} />
                </div>
              </div>
            </section>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-light" data-bs-dismiss="modal">Batal</button>
            <button type="submit" className="btn btn-primary"><i className="ri-check-line me-1" />Simpan</button>
          </div>
        </form>
      </div>
    </div>
  );
}
