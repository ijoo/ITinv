// Perbaikan > Laptop / Chromebook / Periferal / Lain-Lain (port app/views/repairs-page.php).
import { readReopen, type Session } from '@/lib/auth';
import { CATEGORIES, PERIPHERAL_CATS, REPAIR_GROUPS, REPAIR_OTHER, typeLabel, type Cat, type RepairGroup } from '@/lib/config';
import { repairFilters } from '@/lib/filters';
import { holderText, itemGet, levelsAll, repairCatLabel, repairHistory, repairOtherForm, repairsOpenCounts, repairsPage, roomsAll, type Row } from '@/lib/inventory';
import { backUrl, doUrl, pageNumber, qs, type Params } from '@/lib/page';
import { daysBetween, fmtDate, num, thisYear, today } from '@/lib/util';
import { AdminPage, Csrf, Empty, Pager, json } from '@/components/ui';

const FORM_KEYS = ['label', 'serial', 'brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'room'];

/** Data untuk popup Selesai: barang asal sebagai isian awal barang pengganti. */
function finishData(r: Row) {
  const cat = r.category as string;
  if (cat === REPAIR_OTHER) {
    return { id: r.id, fpp: r.fpp_no, label: r.item_label, desc: r.item_desc, holder: null, other: true, can_replace: true, fields: [], type_label: '', what: '', item: {} };
  }
  const item: Record<string, unknown> = Object.fromEntries(FORM_KEYS.map((k) => [k, r[k] ?? null]));
  item.label = '';
  item.serial = '';
  item.year = String(thisYear());
  return {
    id: r.id, fpp: r.fpp_no, label: r.item_label, desc: r.item_desc, holder: r.holder_name ?? null, can_replace: r.item_id !== null,
    fields: CATEGORIES[cat as Cat].fields, type_label: typeLabel(cat), what: CATEGORIES[cat as Cat].label, item,
  };
}

export async function RepairsView({ group, params, session }: { group: RepairGroup; params: Params; session: Session }) {
  const [title, cats, url] = REPAIR_GROUPS[group];
  const f = repairFilters(params);
  const tab = String(f.tab || 'open');
  const page = pageNumber(params);
  const action = doUrl(backUrl(url, f, page));
  const isOther = group === 'other';
  const needRooms = isOther || cats.some((c) => PERIPHERAL_CATS.includes(c as Cat));
  const [[rows, total], counts, itemInfo, history, rooms, levels, reopen] = await Promise.all([
    repairsPage(cats, f, page), repairsOpenCounts(), f.item ? itemGet(Number(f.item)) : Promise.resolve(null),
    f.item ? repairHistory(Number(f.item)) : Promise.resolve([[], null] as [Row[], Row | null]),
    needRooms ? roomsAll() : Promise.resolve([]), isOther ? levelsAll() : Promise.resolve([]), readReopen<{ finish?: Row }>(),
  ]);
  const origin = history[1];
  const tabLink = (t: string) => qs({ tab: t === 'open' ? '' : t, q: f.q }) || '?';

  return (
    <AdminPage title={'Perbaikan ' + title} active={url} session={session}>
      {f.item ? (
        <div className="alert alert-light border d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div>
            <strong>Riwayat perbaikan {itemInfo?.label ?? rows[0]?.item_label ?? ''}</strong>: {num(total)} kali.
            {origin ? <div className="small">Barang pengganti dari <strong>{origin.item_label}</strong> (FPP {origin.fpp_no}, {fmtDate(origin.finished_at)}).</div> : null}
          </div>
          <a className="btn btn-light btn-sm" href={url}>Kembali ke daftar</a>
        </div>
      ) : (
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <ul className="nav nav-pills">
            <li className="nav-item"><a className={'nav-link' + (tab === 'open' ? ' active' : '')} href={tabLink('open')}>Sedang diperbaiki <span className="badge text-bg-light border ms-1">{counts[group]}</span></a></li>
            <li className="nav-item"><a className={'nav-link' + (tab === 'done' ? ' active' : '')} href={tabLink('done')}>Selesai</a></li>
            <li className="nav-item"><a className={'nav-link' + (tab === 'all' ? ' active' : '')} href={tabLink('all')}>Semua</a></li>
          </ul>
          {isOther ? (
            <button className="btn btn-primary" type="button" data-other-add=""><i className="ri-add-line me-1" />Tambah Perbaikan</button>
          ) : (
            <span className="small text-secondary">Ajukan perbaikan dari tombol <i className="ri-tools-line" /> di daftar barang.</span>
          )}
        </div>
      )}
      <div className="card">
        <div className="card-body">
          {!f.item ? (
            <form className="row g-2 mb-3" method="get">
              {tab !== 'open' ? <input type="hidden" name="tab" value={tab} /> : null}
              <div className="col-md-6"><input className="form-control" type="search" name="q" defaultValue={String(f.q)} placeholder="Cari No FPP, label, barang, keterangan, pemegang" aria-label="Cari" /></div>
              <div className="col-md-3 d-flex gap-2">
                <button className="btn btn-primary" type="submit"><i className="ri-search-line me-1" />Cari</button>
                {f.q !== '' ? <a className="btn btn-light" href={qs({ tab: tab === 'open' ? '' : tab }) || '?'}>Reset</a> : null}
              </div>
            </form>
          ) : null}
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead><tr><th>Barang</th><th>No FPP</th><th>Keterangan</th><th>Mulai</th><th>Selesai</th><th className="text-end">Aksi</th></tr></thead>
              <tbody>
                {!rows.length ? (
                  <Empty cols={6}>{f.q !== '' ? 'Tidak ada hasil.' : tab === 'open' && !f.item ? 'Tidak ada barang yang sedang diperbaiki.' : 'Belum ada riwayat perbaikan.'}</Empty>
                ) : null}
                {rows.map((r) => {
                  const days = daysBetween(r.request_date, r.finished_at ?? today());
                  return (
                    <tr key={r.id}>
                      <td>
                        <span className="fw-semibold">{r.item_label}</span> <span className="badge text-bg-light border">{repairCatLabel(r.category)}</span>
                        <div className="small text-secondary">{r.item_desc}{r.qty > 1 ? ' · Jumlah ' + r.qty : ''}</div>
                        {r.level ? <div className="small">Bidang / Jenjang: {r.level}</div> : null}
                        {r.holder_name ? <div className="small">Dipegang {holderText(r.holder_name, r.holder_status, r.holder_level)}</div> : null}
                        {r.item_id ? <a className="small" href={'?item=' + r.item_id}>Perbaikan ke-{r.nth} dari {r.item_repairs}</a> : null}
                      </td>
                      <td className="fw-semibold text-nowrap">{r.fpp_no}</td>
                      <td className="small">
                        {String(r.description ?? '').split('\n').map((line, i) => <span key={i}>{i ? <br /> : null}{line}</span>)}
                        <div className="text-secondary">{r.created_by}</div>
                      </td>
                      <td className="text-nowrap">{fmtDate(r.request_date)}</td>
                      <td className="text-nowrap">
                        {r.finished_at === null ? (
                          <><span className="badge text-bg-info">Sedang diperbaiki</span><div className="small text-secondary">{days} hari</div></>
                        ) : r.outcome === 'replaced' ? (
                          <>
                            {fmtDate(r.finished_at)}<div><span className="badge text-bg-primary">Diganti baru</span></div>
                            {r.new_label || r.finish_note ? <div className="small text-wrap">Pengganti: {r.new_label || r.finish_note}</div> : null}
                          </>
                        ) : (
                          <>{fmtDate(r.finished_at)}<div><span className="badge text-bg-success">Diperbaiki</span> <span className="small text-secondary">{days} hari</span></div></>
                        )}
                      </td>
                      <td className="text-end text-nowrap">
                        {r.finished_at === null ? (
                          <button className="btn btn-primary btn-sm me-1" type="button" data-finish={json(finishData(r))}><i className="ri-checkbox-circle-line me-1" />Selesai</button>
                        ) : null}
                        {r.category === REPAIR_OTHER ? (
                          <button className="btn btn-light btn-sm me-1" type="button" data-other-edit={json(repairOtherForm(r))} title="Ubah">
                            <i className="ri-pencil-line" /><span className="visually-hidden">Ubah FPP {r.fpp_no}</span>
                          </button>
                        ) : null}
                        <a className="btn btn-light btn-sm me-1" href={'/admin/fpp?id=' + r.id} target="_blank" rel="noopener" title="Cetak FPP">
                          <i className="ri-printer-line" /><span className="visually-hidden">Cetak FPP</span>
                        </a>
                        <form className="d-inline" method="post" action={action}
                          data-confirm-delete={`FPP ${r.fpp_no} dihapus. Pakai hanya untuk memperbaiki salah input.` + (r.finished_at === null ? ` Status ${r.item_label} dikembalikan.` : '')}>
                          <Csrf session={session} />
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="action" value="delete" />
                          <button className="btn btn-danger btn-sm" type="submit" aria-label="Hapus FPP"><i className="ri-delete-bin-line" /></button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager total={total} page={page} query={{ tab: tab === 'open' ? '' : tab, q: f.q, item: f.item }} />
        </div>
      </div>

      <div className="modal fade" id="finish-modal" tabIndex={-1} aria-labelledby="finish-title" aria-hidden="true">
        <div className="modal-dialog modal-lg modal-fullscreen-md-down">
          <form className="modal-content" id="finish-form" method="post" action={action} noValidate>
            <Csrf session={session} />
            <input type="hidden" name="id" value="" />
            <input type="hidden" name="action" value="finish" />
            <div className="modal-header">
              <h2 className="modal-title h5" id="finish-title">Selesaikan Perbaikan</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <div className="alert alert-danger d-none" role="alert" data-finish-error="" />
              <div className="inv-picked mb-3" data-finish-item="" />
              <div className="d-grid gap-2 mb-3">
                <label className="inv-choice"><input className="form-check-input" type="radio" name="outcome" value="repaired" defaultChecked />
                  <span><strong>Berhasil diperbaiki</strong><span className="d-block small text-secondary">Tanggal selesai dicatat hari ini ({fmtDate(today())}). Status barang kembali seperti sebelum diperbaiki (Dipinjam atau Tersedia).</span></span></label>
                <label className="inv-choice" data-replace-choice=""><input className="form-check-input" type="radio" name="outcome" value="replaced" />
                  <span><strong>Diganti baru</strong><span className="d-block small text-secondary">Masukkan barang baru. Barang lama menjadi Dihapuskan, dan riwayat barang baru mencatat asalnya. Bila barang lama sedang dipinjam, barang baru langsung dipinjamkan ke orang yang sama.</span></span></label>
              </div>
              <div className="d-none" data-replace-note="">
                <label className="form-label" htmlFor="fn-note">Catatan pengganti <span className="text-secondary small">(opsional)</span></label>
                <input className="form-control" id="fn-note" name="finish_note" maxLength={200} autoComplete="off" placeholder="mis. Adaptor baru Lenovo 65W" />
              </div>
              <div className="inv-new d-none" data-replace-fields="">
                <p className="small mb-2"><i className="ri-add-box-line me-1" />Barang baru <span data-finish-what="" /> (isian awal disalin dari barang lama).</p>
                <div className="row g-2">
                  <div className="col-sm-6"><label className="form-label" htmlFor="fn-label">Label</label><input className="form-control" id="fn-label" name="item[label]" maxLength={40} autoComplete="off" /></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="fn-serial">Serial number</label><input className="form-control" id="fn-serial" name="item[serial]" maxLength={60} autoComplete="off" /></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="fn-brand">Brand</label><input className="form-control" id="fn-brand" name="item[brand]" maxLength={60} /></div>
                  <div className="col-sm-6" data-field="model"><label className="form-label" htmlFor="fn-model" data-type-label="">Type</label><input className="form-control" id="fn-model" name="item[model]" maxLength={80} /></div>
                  <div className="col-sm-6" data-field="spec"><label className="form-label" htmlFor="fn-processor">Processor</label><input className="form-control" id="fn-processor" name="item[processor]" maxLength={80} /></div>
                  <div className="col-4 col-sm-2" data-field="spec"><label className="form-label" htmlFor="fn-ram">RAM (GB)</label><input className="form-control" id="fn-ram" name="item[ram_gb]" type="number" min={1} inputMode="numeric" /></div>
                  <div className="col-4 col-sm-2" data-field="spec"><label className="form-label" htmlFor="fn-storage">Storage (GB)</label><input className="form-control" id="fn-storage" name="item[storage_gb]" type="number" min={1} inputMode="numeric" /></div>
                  <div className="col-4 col-sm-2"><label className="form-label" htmlFor="fn-year">Tahun</label><input className="form-control" id="fn-year" name="item[year]" type="number" min={1990} max={thisYear() + 1} inputMode="numeric" /></div>
                  <div className="col-sm-6" data-field="room"><label className="form-label" htmlFor="fn-room">Ruangan</label><input className="form-control" id="fn-room" name="item[room]" maxLength={60} list="fn-rooms" autoComplete="off" />
                    <datalist id="fn-rooms">{rooms.map((room) => <option key={room} value={room} />)}</datalist></div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-light" data-bs-dismiss="modal">Batal</button>
              <button type="submit" className="btn btn-primary"><i className="ri-check-line me-1" />Simpan</button>
            </div>
          </form>
        </div>
      </div>
      {isOther ? (
        <div className="modal fade" id="other-modal" tabIndex={-1} aria-labelledby="other-title" aria-hidden="true">
          <div className="modal-dialog modal-lg modal-fullscreen-md-down">
            <form className="modal-content" id="other-form" noValidate>
              <input type="hidden" name="id" value="" />
              <div className="modal-header">
                <h2 className="modal-title h5" id="other-title">Tambah Perbaikan Lain-Lain</h2>
                <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
              </div>
              <div className="modal-body">
                <div className="alert alert-danger d-none" role="alert" data-other-error="" />
                <p className="small text-secondary">Untuk barang IT yang tidak ada di data, mis. adaptor/charger laptop atau adaptor access point.</p>
                <div className="row g-2">
                  <div className="col-sm-8"><label className="form-label" htmlFor="ot-name">Nama barang</label><input className="form-control" id="ot-name" name="name" maxLength={80} required autoComplete="off" placeholder="mis. Adaptor Laptop" /></div>
                  <div className="col-sm-4"><label className="form-label" htmlFor="ot-qty">Jumlah</label><input className="form-control" id="ot-qty" name="qty" type="number" min={1} max={99} defaultValue={1} inputMode="numeric" required /></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="ot-spec">Brand / Type <span className="text-secondary small">(opsional)</span></label><input className="form-control" id="ot-spec" name="spec" maxLength={80} autoComplete="off" placeholder="mis. Lenovo 65W USB-C" /></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="ot-serial">Serial number <span className="text-secondary small">(opsional)</span></label><input className="form-control" id="ot-serial" name="serial" maxLength={60} autoComplete="off" /></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="ot-room">Ruangan / Pengguna <span className="text-secondary small">(opsional)</span></label><input className="form-control" id="ot-room" name="room" maxLength={60} list="ot-rooms" autoComplete="off" />
                    <datalist id="ot-rooms">{rooms.map((room) => <option key={room} value={room} />)}</datalist></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="ot-level">Bidang / Jenjang <span className="text-secondary small">(opsional)</span></label>
                    <select className="form-select" id="ot-level" name="level"><option value="">-</option>{levels.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}</select></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="ot-fpp">No FPP</label><input className="form-control" id="ot-fpp" name="fpp_no" maxLength={30} required autoComplete="off" placeholder="mis. BSD25212" /></div>
                  <div className="col-sm-6"><label className="form-label" htmlFor="ot-date">Tanggal</label><input className="form-control" id="ot-date" name="request_date" type="date" required defaultValue={today()} /></div>
                  <div className="col-12"><label className="form-label" htmlFor="ot-desc">Keterangan</label><textarea className="form-control" id="ot-desc" name="description" rows={3} maxLength={500} required placeholder="mis. Kabel adaptor terkelupas" /></div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-light" data-bs-dismiss="modal">Batal</button>
                <button type="submit" className="btn btn-primary" data-other-submit=""><i className="ri-printer-line me-1" />Simpan &amp; cetak FPP</button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      {reopen?.finish ? <span hidden data-finish-reopen={json(reopen.finish)} /> : null}
    </AdminPage>
  );
}
