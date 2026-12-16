// Data Guru / Data Siswa (port app/views/people-page.php).
import type { Session } from '@/lib/auth';
import { CATEGORIES, GRADES, HOLDERS, ITEM_STATUS, LAST_GRADE, RETURN_STATUS, type HolderType } from '@/lib/config';
import { isFiltered, peopleFilters } from '@/lib/filters';
import { cohortsAll, levelsAll, peopleHolding, peoplePage, studentsFilterSummary } from '@/lib/inventory';
import { backUrl, doUrl, pageNumber, type Params } from '@/lib/page';
import { fmtDate, num, thisYear, today } from '@/lib/util';
import { AdminPage, Csrf, Empty, LevelBadge, Pager, PersonBadge, json } from '@/components/ui';

export async function PeopleView({ ptype, params, session }: { ptype: HolderType; params: Params; session: Session }) {
  const h = HOLDERS[ptype];
  const c = CATEGORIES[h.cat];
  const student = ptype === 'student';
  const who = h.label.toLowerCase();
  const outLabel = h.status[h.out][0];
  const f = peopleFilters(ptype, params);
  const page = pageNumber(params);
  const action = doUrl(backUrl(h.url, f, page));
  const [[rows, total], holdingTotal, summary, levels, cohorts] = await Promise.all([
    peoplePage(ptype, f, page),
    peopleHolding(ptype, f),
    student ? studentsFilterSummary(f) : Promise.resolve({} as Record<string, number>),
    student ? Promise.resolve([]) : levelsAll(),
    student ? cohortsAll() : Promise.resolve([] as number[]),
  ]);
  const filtered = isFiltered(f);
  const editKeys = ['id', 'name', h.code, 'email', ...(student ? ['cohort', 'grade'] : ['level_id']), 'status', 'note', 'item_label'];

  return (
    <AdminPage title={'Data ' + h.label} active={h.url} session={session}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <p className="text-secondary mb-0">{num(total)} {who}{filtered ? ' sesuai filter' : ''}.</p>
        <div className="d-flex gap-2">
          <a className="btn btn-light" href={'/admin/import?type=' + (student ? 'students' : 'teachers')}><i className="ri-file-upload-line me-1" />Impor</a>
          <button className="btn btn-primary" type="button" data-edit="{}" data-edit-target="#person-modal"><i className="ri-add-line me-1" />Tambah</button>
        </div>
      </div>
      <div className="card">
        <div className="card-body">
          <form className="row g-2 mb-3" method="get">
            <div className={student ? 'col-md-2' : 'col-md-4'}>
              <input className="form-control" type="search" name="q" defaultValue={String(f.q)} placeholder={`Cari nama, ${h.code_label}, atau email`} aria-label="Cari" />
            </div>
            {!student ? (
              <div className="col-6 col-md-2">
                <select className="form-select" name="level" aria-label="Jenjang" defaultValue={String(f.level)}>
                  <option value="">Semua jenjang</option>
                  {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            ) : (
              <>
                <div className="col-6 col-md-2">
                  <select className="form-select" name="grade" aria-label="Kelas" defaultValue={String(f.grade)}>
                    <option value="">Semua kelas</option>
                    {GRADES.map((g) => <option key={g} value={g}>Kelas {g}</option>)}
                    <option value="none">Tanpa kelas</option>
                  </select>
                </div>
                <div className="col-6 col-md-2">
                  <select className="form-select" name="cohort" aria-label="Angkatan" defaultValue={String(f.cohort)}>
                    <option value="">Semua angkatan</option>
                    {cohorts.map((y) => <option key={y} value={y}>Angkatan {y}</option>)}
                    <option value="none">Tanpa angkatan</option>
                  </select>
                </div>
              </>
            )}
            <div className="col-6 col-md-2">
              <select className="form-select" name="status" aria-label="Status" defaultValue={String(f.status)}>
                <option value="">Semua status</option>
                {Object.entries(h.status).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>
            <div className="col-6 col-md-2">
              <select className="form-select" name="holding" aria-label={c.label} defaultValue={String(f.holding)}>
                <option value="">Semua</option>
                <option value="1">Memegang {c.label}</option>
                <option value="0">Tanpa {c.label}</option>
              </select>
            </div>
            <div className={(student ? 'col-md-1' : 'col-md-2') + ' d-flex gap-2'}>
              <button className="btn btn-primary" type="submit" aria-label="Cari"><i className="ri-search-line" />{student ? null : <span className="ms-1">Cari</span>}</button>
              {filtered ? <a className="btn btn-light" href={h.url}>Reset</a> : null}
            </div>
          </form>

          <div className="inv-bulk d-none" data-bulk-bar="">
            <span className="fw-semibold" data-bulk-count="" />
            <button className="btn btn-link btn-sm p-0 d-none" type="button" data-bulk-filter="">Pilih semua {num(total)} hasil filter</button>
            <span className="inv-bulk-actions">
              {student ? (
                <>
                  <button className="btn btn-primary btn-sm" type="button" data-bulk-op="promote"><i className="ri-arrow-up-circle-line me-1" />Naik kelas</button>
                  <button className="btn btn-light btn-sm" type="button" data-bulk-op="set_grade"><i className="ri-edit-box-line me-1" />Ubah kelas</button>
                  <button className="btn btn-light btn-sm" type="button" data-bulk-op="return"><i className="ri-arrow-go-back-line me-1" />Kembalikan {c.label}</button>
                </>
              ) : null}
              <button className={'btn btn-sm ' + (student ? 'btn-light' : 'btn-primary')} type="button" data-bulk-op="out"><i className="ri-user-unfollow-line me-1" />Set {outLabel}</button>
              <button className="btn btn-light btn-sm" type="button" data-bulk-op="active"><i className="ri-user-follow-line me-1" />Set Aktif</button>
              <button className="btn btn-danger btn-sm" type="button" data-bulk-op="delete"><i className="ri-delete-bin-line me-1" />Hapus</button>
              <button className="btn btn-light btn-sm" type="button" data-bulk-clear="">Batal pilih</button>
            </span>
          </div>
          <form method="post" action={action} hidden data-bulk-form="" data-who={who} data-out-label={outLabel} data-item-label={c.label}
            data-filter-total={total} data-filter-holding={holdingTotal}
            {...(student ? {
              'data-last-grade': LAST_GRADE, 'data-grades': GRADES.join(','), 'data-today': today(),
              'data-return-status': json(RETURN_STATUS.map((k) => [k, ITEM_STATUS[k][0]])),
              'data-filter-graduate': Number(summary.graduate ?? 0), 'data-filter-graduate-holding': Number(summary.graduate_holding ?? 0),
              'data-filter-no-promote': Number(summary.no_promote ?? 0),
            } : {})}>
            <Csrf session={session} />
            <input type="hidden" name="action" value="bulk" />
            <input type="hidden" name="op" value="" />
            <input type="hidden" name="scope" value="ids" />
            <input type="hidden" name="return_devices" value="" />
            {student ? (
              <>
                <input type="hidden" name="grade" value="" />
                <input type="hidden" name="returned_at" value="" />
                <input type="hidden" name="status_after" value="" />
                <input type="hidden" name="condition_in" value="" />
              </>
            ) : null}
          </form>

          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead><tr>
                <th className="inv-check"><input className="form-check-input" type="checkbox" data-bulk-all="" aria-label="Pilih semua di halaman ini" disabled={!rows.length} /></th>
                <th>Nama Lengkap</th><th>{h.code_label} / Email</th><th>{student ? 'Kelas / Angkatan' : 'Jenjang'}</th><th>Status</th><th>{c.label}</th><th className="text-end">Aksi</th>
              </tr></thead>
              <tbody>
                {!rows.length ? (
                  <Empty cols={7}>{filtered ? 'Tidak ada hasil.' : `Belum ada ${who}. Tambah satu per satu, impor dari CSV, atau langsung dari form Serah Terima ${c.label}.`}</Empty>
                ) : null}
                {rows.map((p) => {
                  const canDelete = p.status === h.out && !p.item_id;
                  const why = p.status !== h.out ? `Hanya ${who} berstatus ${outLabel} yang bisa dihapus` : `Masih memegang ${c.label}; catat pengembaliannya dulu`;
                  const edit = Object.fromEntries(editKeys.map((k) => [k, p[k] ?? null]));
                  return (
                    <tr key={p.id}>
                      <td className="inv-check">
                        <input className="form-check-input" type="checkbox" value={p.id} data-bulk-id="" data-holding={p.item_label ?? ''}
                          {...(student ? { 'data-grade': p.status === 'active' && p.grade ? p.grade : '' } : {})} aria-label={'Pilih ' + p.name} />
                      </td>
                      <td>
                        <a className="fw-semibold" href={c.track_url + '?holder=' + p.id}>{p.name}</a>
                        {p.note ? <div className="small text-secondary">{p.note}</div> : null}
                      </td>
                      <td>{p[h.code] ?? ''}{p.email ? <div className="small text-secondary">{p.email}</div> : null}</td>
                      <td>
                        {student ? (
                          <>
                            {p.grade ? <span className="fw-semibold">Kelas {p.grade}</span> : null}
                            {p.cohort ? <div className="small text-secondary">Angkatan {p.cohort}</div> : null}
                          </>
                        ) : <LevelBadge level={p.level} />}
                      </td>
                      <td><PersonBadge type={ptype} status={p.status} /></td>
                      <td>
                        {p.item_id ? (
                          <><a href={c.track_url + '?item=' + p.item_id}>{p.item_label}</a><div className="small text-secondary">sejak {fmtDate(p.since)}</div></>
                        ) : p.history ? <span className="small text-secondary">{p.history}× pernah</span> : null}
                      </td>
                      <td className="text-end text-nowrap">
                        {!p.item_id && p.status === 'active' ? (
                          <a className="btn btn-light btn-sm me-1" href={`${c.assign_url}?give=1&holder=${p.id}`} title={'Pinjamkan ' + c.label}>
                            <i className={c.icon} /><span className="visually-hidden">Pinjamkan {c.label}</span>
                          </a>
                        ) : null}
                        <button className="btn btn-light btn-sm me-1" type="button" data-edit={json(edit)} data-edit-target="#person-modal" aria-label="Ubah"><i className="ri-pencil-line" /></button>
                        {canDelete ? (
                          <form className="d-inline" method="post" action={action} data-confirm-delete={`${h.label} ${p.name} dihapus. Riwayat peminjamannya tetap tersimpan dengan nama ini.`}>
                            <Csrf session={session} />
                            <input type="hidden" name="id" value={p.id} />
                            <input type="hidden" name="action" value="delete" />
                            <button className="btn btn-danger btn-sm" type="submit" aria-label="Hapus"><i className="ri-delete-bin-line" /></button>
                          </form>
                        ) : (
                          <span className="d-inline-block" tabIndex={0} title={why}>
                            <button className="btn btn-danger btn-sm" type="button" disabled aria-label={'Tidak bisa dihapus: ' + why}><i className="ri-delete-bin-line" /></button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager total={total} page={page} query={f} />
        </div>
      </div>

      <div className="modal fade" id="person-modal" tabIndex={-1} aria-labelledby="person-title" aria-hidden="true">
        <div className="modal-dialog">
          <form className="modal-content" method="post" action={action}>
            <Csrf session={session} />
            <input type="hidden" name="id" value="" />
            <div className="modal-header">
              <h2 className="modal-title h5" id="person-title" data-title-add={'Tambah ' + h.label} data-title-edit={'Ubah ' + h.label}>{h.label}</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <div className="mb-3">
                <label className="form-label" htmlFor="ps-name">Nama lengkap</label>
                <input className="form-control" id="ps-name" name="name" maxLength={100} required autoComplete="off" />
              </div>
              <div className="row g-2 mb-3">
                <div className="col-12">
                  <label className="form-label" htmlFor="ps-code">{h.code_label} <span className="text-secondary">(opsional, unik)</span></label>
                  <input className="form-control" id="ps-code" name={h.code} maxLength={30} autoComplete="off" />
                </div>
              </div>
              {student ? (
                <div className="row g-2 mb-3">
                  <div className="col-6">
                    <label className="form-label" htmlFor="ps-grade">Kelas</label>
                    <select className="form-select" id="ps-grade" name="grade">
                      <option value="">Belum diisi</option>
                      {GRADES.map((g) => <option key={g} value={g}>Kelas {g}</option>)}
                    </select>
                  </div>
                  <div className="col-6">
                    <label className="form-label" htmlFor="ps-cohort">Angkatan</label>
                    <input className="form-control" id="ps-cohort" name="cohort" type="number" min={2000} max={2100} inputMode="numeric" placeholder={String(thisYear())} />
                  </div>
                </div>
              ) : null}
              <div className="mb-3">
                <label className="form-label" htmlFor="ps-email">Email sekolah <span className="text-secondary">(opsional, unik)</span></label>
                <input className="form-control" id="ps-email" name="email" type="email" maxLength={120} autoComplete="off" placeholder="nama@sekolah.sch.id" />
              </div>
              <div className="row g-2 mb-3">
                {!student ? (
                  <div className="col-6">
                    <label className="form-label" htmlFor="ps-level">Jenjang mengajar</label>
                    <select className="form-select" id="ps-level" name="level_id" required>
                      <option value="">Pilih</option>
                      {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </div>
                ) : null}
                <div className="col-6">
                  <label className="form-label" htmlFor="ps-status">Status</label>
                  <select className="form-select" id="ps-status" name="status">
                    {Object.entries(h.status).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
                  </select>
                </div>
              </div>
              <div className="alert alert-warning d-none" data-resign-warning="" data-out-status={h.out}>
                <div className="form-check mb-0">
                  <input className="form-check-input" type="checkbox" id="ps-return" name="return_open" value="1" defaultChecked />
                  <label className="form-check-label" htmlFor="ps-return">
                    {h.label} ini masih memegang {c.label} <strong data-resign-label="" />. Catat sudah dikembalikan hari ini (status Tersedia).
                  </label>
                </div>
              </div>
              <div>
                <label className="form-label" htmlFor="ps-note">Catatan</label>
                <input className="form-control" id="ps-note" name="note" maxLength={300} />
              </div>
              {!student ? <p className="small text-secondary mt-3 mb-0"><a href="/admin/levels">Atur daftar jenjang</a></p> : null}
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
