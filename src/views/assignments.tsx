// Serah terima (peminjaman) laptop/Chromebook (port app/views/assignments-page.php).
import type { Session } from '@/lib/auth';
import { CATEGORIES, HANDOVER_PRINT_LIMIT, HOLDERS, ITEM_STATUS, RETURN_LABELS, RETURN_STATUS, type Cat } from '@/lib/config';
import { assignmentFilters, without } from '@/lib/filters';
import { assignmentsPage, cohortsAll, itemGet, itemPublic, levelsAll, personLookup, personPublic, type Row } from '@/lib/inventory';
import { backUrl, doUrl, pageNumber, qs, type Params } from '@/lib/page';
import { fmtDate, int, num, today } from '@/lib/util';
import { AdminPage, Csrf, Empty, LevelBadge, Pager, PersonBadge, SortTh, json } from '@/components/ui';
import { AssignModal } from '@/components/forms';

export async function AssignmentsView({ cat, params, session }: { cat: Cat; params: Params; session: Session }) {
  const c = CATEGORIES[cat];
  const ptype = c.holder!;
  const h = HOLDERS[ptype];
  const what = c.label;
  const who = h.label.toLowerCase();
  const student = ptype === 'student';
  const f = assignmentFilters(cat, params);
  const all = f.tab === 'all';
  const page = pageNumber(params);
  const action = doUrl(backUrl(c.assign_url!, f, page));
  const [[rows, total], levels, cohorts] = await Promise.all([
    assignmentsPage(cat, f, page), levelsAll(), student ? cohortsAll() : Promise.resolve([] as number[]),
  ]);
  const filters = without(f, ['tab', 'sort']);
  const hasFilters = Object.values(filters).some((v) => v !== '');
  const sorted = { sort: f.sort };
  const tabQuery = { tab: all ? 'all' : '', ...filters };
  const sortTh = (k: string, label: string, labels?: [string, string]) => <SortTh query={tabQuery} current={String(f.sort)} def="-date" k={k} label={label} labels={labels} />;

  // Buka modal langsung: ?give=1, bisa dengan &item= atau &holder= (dari daftar barang / daftar orang).
  let prefill: { item: Row | null; holder: Row | null } | null = null;
  if (params.give) {
    prefill = { item: null, holder: null };
    const picked = await itemGet(int(params.item));
    if (picked && picked.category === cat) prefill.item = itemPublic(picked);
    const holder = await personLookup(ptype, int(params.holder));
    if (holder) prefill.holder = personPublic(ptype, holder);
  }
  const printQuery = qs({ cat, tab: all ? 'all' : '', ...filters }).slice(1);

  return (
    <AdminPage title={'Serah Terima ' + what} active={c.assign_url!} session={session}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <ul className="nav nav-pills">
          <li className="nav-item"><a className={'nav-link' + (!all ? ' active' : '')} href={qs({ ...filters, ...sorted }) || '?'}>Dipinjam sekarang</a></li>
          <li className="nav-item"><a className={'nav-link' + (all ? ' active' : '')} href={qs({ tab: 'all', ...filters, ...sorted })}>Semua riwayat</a></li>
        </ul>
        <span className="d-flex flex-wrap gap-2">
          <a className="btn btn-light" href={'/export' + c.assign_url!.replace('/admin', '') + qs({ ...tabQuery, ...sorted })}
            title={'Unduh CSV ' + (all ? 'semua riwayat' : 'yang dipinjam sekarang') + (hasFilters ? ' sesuai filter' : '')}>
            <i className="ri-file-download-line me-1" />Ekspor ({num(total)})
          </a>
          <button className="btn btn-primary" type="button" data-assign-open=""><i className="ri-add-line me-1" />Pinjamkan {what}</button>
        </span>
      </div>
      <div className="card">
        <div className="card-body">
          <form className="row g-2 mb-3" method="get">
            {all ? <input type="hidden" name="tab" value="all" /> : null}
            {f.sort ? <input type="hidden" name="sort" value={String(f.sort)} /> : null}
            <div className={'col-md-' + (student ? 4 : 5)}>
              <input className="form-control" type="search" name="q" defaultValue={String(f.q)} placeholder={`Cari label, serial, brand, nama ${who}, ${h.code_label}`} aria-label="Cari" />
            </div>
            {!student ? (
              <div className="col-6 col-md-2">
                <select className="form-select" name="level" aria-label="Jenjang" defaultValue={String(f.level)}>
                  <option value="">Semua jenjang</option>
                  {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            ) : (
              <div className="col-6 col-md-2">
                <select className="form-select" name="cohort" aria-label="Angkatan" defaultValue={String(f.cohort)}>
                  <option value="">Semua angkatan</option>
                  {cohorts.map((y) => <option key={y} value={y}>Angkatan {y}</option>)}
                </select>
              </div>
            )}
            <div className="col-6 col-md-2">
              <select className="form-select" name="hstatus" aria-label={'Status ' + who} defaultValue={String(f.hstatus)}>
                <option value="">Semua {who}</option>
                {Object.entries(h.status).map(([k, [label]]) => <option key={k} value={k}>{h.label} {label.toLowerCase()}</option>)}
              </select>
            </div>
            <div className="col-md-2 d-flex gap-2">
              <button className="btn btn-primary" type="submit"><i className="ri-search-line me-1" />Cari</button>
              {hasFilters ? <a className="btn btn-light" href={all ? '?tab=all' : '?'}>Reset</a> : null}
            </div>
          </form>
          <div className="inv-bulk d-none" data-print-bar="" data-filter-total={total} data-limit={HANDOVER_PRINT_LIMIT} data-query={printQuery}>
            <span className="fw-semibold" data-print-count="" />
            <button className="btn btn-link btn-sm p-0 d-none" type="button" data-print-filter="">Pilih semua {num(total)} hasil filter</button>
            <span className="inv-bulk-actions">
              <button className="btn btn-primary btn-sm" type="button" data-print-go=""><i className="ri-printer-line me-1" />Cetak Form</button>
              <button className="btn btn-light btn-sm" type="button" data-print-clear="">Batal pilih</button>
            </span>
          </div>
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead><tr>
                <th className="inv-check"><input className="form-check-input" type="checkbox" data-pick-all="" aria-label="Pilih semua di halaman ini untuk dicetak" disabled={!rows.length} /></th>
                {sortTh('label', what)}{sortTh('holder', h.label)}{sortTh('date', 'Serah', ['terlama dulu', 'terbaru dulu'])}
                {all ? <th>Kembali</th> : <th>Kondisi</th>}<th className="text-end">Aksi</th>
              </tr></thead>
              <tbody>
                {!rows.length ? <Empty cols={6}>{total || hasFilters ? 'Tidak ada hasil.' : `Belum ada ${what} yang dipinjam ${who}.`}</Empty> : null}
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="inv-check"><input className="form-check-input" type="checkbox" value={a.id} data-pick="" aria-label={`Pilih ${a.label} untuk dicetak`} /></td>
                    <td>
                      <a className="fw-semibold" href={c.track_url + '?item=' + a.item_id}>{a.label}</a>
                      <div className="small text-secondary">{`${a.brand ?? ''} ${a.model ?? ''}`.trim()}{a.serial ? ' · SN ' + a.serial : ''}</div>
                    </td>
                    <td>
                      {a.holder_id ? <a href={c.track_url + '?holder=' + a.holder_id}>{a.holder_name}</a> : a.holder_name}{' '}
                      <LevelBadge level={a.level} />
                      {a.holder_status !== 'active' ? <> <PersonBadge type={ptype} status={a.holder_status} /></> : null}
                      {a.holder_code ? <div className="small text-secondary">{h.code_label} {a.holder_code}</div> : null}
                    </td>
                    <td className="text-nowrap">{fmtDate(a.assigned_at)}</td>
                    {all ? (
                      <td className="text-nowrap">
                        {a.returned_at ? <>{fmtDate(a.returned_at)}<div className="small text-secondary">{RETURN_LABELS[a.return_status ?? ''] ?? ''}</div></> : <span className="badge text-bg-primary">Dipinjam</span>}
                      </td>
                    ) : (
                      <td className="small">{a.condition_out}{a.note ? <div className="text-secondary">{a.note}</div> : null}</td>
                    )}
                    <td className="text-end text-nowrap">
                      <a className="btn btn-light btn-sm me-1" href={'/admin/handover?id=' + a.id} target="_blank" rel="noopener" title="Form serah terima untuk dicetak dan ditandatangani">
                        <i className="ri-file-text-line me-1" />Form
                      </a>
                      {a.returned_at === null ? (
                        <button className="btn btn-light btn-sm me-1" type="button" data-return={json({ id: a.id, label: a.label, holder: a.holder_name, since: a.assigned_at })}>
                          <i className="ri-arrow-go-back-line me-1" />Kembalikan
                        </button>
                      ) : null}
                      <form className="d-inline" method="post" action={action}
                        data-confirm-delete={`Catatan peminjaman ${a.label} oleh ${a.holder_name} dihapus dari riwayat. Pakai hanya untuk memperbaiki salah input.`}>
                        <Csrf session={session} />
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="action" value="delete" />
                        <button className="btn btn-danger btn-sm" type="submit" aria-label="Hapus catatan"><i className="ri-delete-bin-line" /></button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager total={total} page={page} query={all ? f : without(f, ['tab'])} />
        </div>
      </div>

      <AssignModal cat={cat} levels={levels} />

      <div className="modal fade" id="return-modal" tabIndex={-1} aria-labelledby="return-title" aria-hidden="true">
        <div className="modal-dialog">
          <form className="modal-content" method="post" action={action}>
            <Csrf session={session} />
            <input type="hidden" name="id" value="" />
            <input type="hidden" name="action" value="return" />
            <div className="modal-header">
              <h2 className="modal-title h5" id="return-title">Kembalikan {what}</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <p className="mb-3" data-return-text="" data-what={what} />
              <div className="mb-3">
                <label className="form-label" htmlFor="rt-date">Tanggal kembali</label>
                <input className="form-control" id="rt-date" name="returned_at" type="date" max={today()} defaultValue={today()} required />
              </div>
              <div className="mb-3">
                <label className="form-label" htmlFor="rt-status">Status {what} setelah kembali</label>
                <select className="form-select" id="rt-status" name="status_after">
                  {RETURN_STATUS.map((k) => <option key={k} value={k}>{ITEM_STATUS[k][0]}</option>)}
                </select>
              </div>
              <div>
                <label className="form-label" htmlFor="rt-cond">Kondisi / catatan</label>
                <input className="form-control" id="rt-cond" name="condition_in" maxLength={200} placeholder="mis. lengkap dengan charger, layar tergores" />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-light" data-bs-dismiss="modal">Batal</button>
              <button type="submit" className="btn btn-primary">Simpan</button>
            </div>
          </form>
        </div>
      </div>
      {prefill ? <span hidden data-assign-prefill={json(prefill)} /> : null}
    </AdminPage>
  );
}
