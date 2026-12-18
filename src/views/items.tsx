// Data barang satu kategori: laptop, Chromebook, atau periferal (port app/views/items-page.php).
import { readReopen, type Session } from '@/lib/auth';
import { CATEGORIES, HOLDERS, ITEM_STATUS, MANUAL_STATUS, REPAIRABLE_STATUS, REPAIR_GROUPS, catHas, type Cat } from '@/lib/config';
import { isFiltered, itemFilters, without } from '@/lib/filters';
import { itemFacets, itemStatusLabel, itemsPage, levelsAll, repairItemText, roomsAll } from '@/lib/inventory';
import { backUrl, doUrl, pageNumber, qs, type Params } from '@/lib/page';
import { fmtDate, num, specText } from '@/lib/util';
import { AdminPage, Csrf, Empty, ItemBadge, LevelBadge, Pager, PersonBadge, SortTh, json } from '@/components/ui';
import { RepairModal, SpecFields } from '@/components/forms';

const FORM_KEYS = ['id', 'label', 'serial', 'brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'room', 'model_id', 'status', 'note'];

export async function ItemsView({ cat, params, session }: { cat: Cat; params: Params; session: Session }) {
  const c = CATEGORIES[cat];
  const isAssign = c.kind === 'assign';
  const h = isAssign ? HOLDERS[c.holder!] : null;
  const hasLevel = isAssign && c.holder === 'teacher';
  const hasRoom = catHas(cat, 'room');
  const hasSpec = catHas(cat, 'spec');
  const hasModel = catHas(cat, 'model');
  const what = c.label;
  const f = itemFilters(cat, params);
  const page = pageNumber(params);
  const action = doUrl(backUrl(c.url, f, page));
  const [[rows, total], facets, levels, rooms, reopen] = await Promise.all([
    itemsPage(cat, f, page), itemFacets(cat), hasLevel ? levelsAll() : Promise.resolve([]), hasRoom ? roomsAll() : Promise.resolve([]),
    readReopen<{ modal: string; data: Record<string, unknown>; error: string | null }>(),
  ]);
  const filtered = isFiltered(f);
  const query = without(f, ['sort']);
  const repairUrl = REPAIR_GROUPS[isAssign ? (cat as 'laptop' | 'chromebook') : 'peripheral'][2];
  const statuses = isAssign ? Object.keys(ITEM_STATUS) : ['available', 'repair', 'broken', 'lost', 'disposed'];
  const sortTh = (k: string, label: string) => <SortTh query={query} current={String(f.sort)} def="label" k={k} label={label} />;
  // Viewer: hanya melihat dan mencari (tanpa tombol, tanpa tautan ke halaman lain, tanpa popup form).
  const ro = session.role === 'viewer';
  const cols = 3 + (hasSpec ? 1 : 0) + (hasRoom ? 1 : 0) + (!hasSpec ? 1 : 0) + (isAssign ? 1 : 0) + (ro ? 0 : 1);

  return (
    <AdminPage title={'Data ' + what} active={c.url} session={session}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <p className="text-secondary mb-0">{num(total)} {what}{filtered ? ' sesuai filter' : ''}.</p>
        {ro ? null : <div className="d-flex flex-wrap gap-2">
          <a className="btn btn-light" href={'/admin/import?type=' + cat}><i className="ri-file-upload-line me-1" />Impor</a>
          <a className="btn btn-light" href={'/export' + c.url.replace('/admin', '') + qs(f)} title={'Unduh CSV ' + (filtered ? 'sesuai filter' : 'semua data')}>
            <i className="ri-file-download-line me-1" />Ekspor ({num(total)})
          </a>
          <button className="btn btn-primary" type="button" data-edit="{}" data-edit-target="#item-modal"><i className="ri-add-line me-1" />Tambah</button>
        </div>}
      </div>
      <div className="card">
        <div className="card-body">
          <form className="row g-2 mb-3" method="get">
            {f.sort ? <input type="hidden" name="sort" value={String(f.sort)} /> : null}
            <div className={'col-md-' + (hasRoom || hasLevel ? 3 : 4)}>
              <input className="form-control" type="search" name="q" defaultValue={String(f.q)} aria-label="Cari"
                placeholder={'Cari label, SN, brand' + (hasModel ? ', type' : '') + (hasRoom ? ', ruangan' : '') + (isAssign ? ', pemegang' : '')} />
            </div>
            <div className="col-6 col-md-2">
              <select className="form-select" name="status" aria-label="Status" defaultValue={String(f.status)}>
                <option value="">Semua status</option>
                {statuses.map((k) => <option key={k} value={k}>{itemStatusLabel(k, cat)}</option>)}
                <option value="problem">Rusak + Hilang</option>
              </select>
            </div>
            {hasLevel ? (
              <div className="col-6 col-md-2">
                <select className="form-select" name="level" aria-label="Jenjang pemegang" defaultValue={String(f.level)}>
                  <option value="">Semua jenjang</option>
                  {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            ) : null}
            {hasRoom ? (
              <div className="col-6 col-md-2">
                <select className="form-select" name="room" aria-label="Ruangan" defaultValue={facets.rooms.find((r) => r.toLowerCase() === String(f.room).toLowerCase()) ?? ''}>
                  <option value="">Semua ruangan</option>
                  {facets.rooms.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
            ) : null}
            <div className="col-6 col-md-2">
              <select className="form-select" name="brand" aria-label="Brand" defaultValue={facets.brands.find((b) => b.toLowerCase() === String(f.brand).toLowerCase()) ?? ''}>
                <option value="">Semua brand</option>
                {facets.brands.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div className={'col-6 col-md-' + (hasRoom || hasLevel ? 1 : 2)}>
              <select className="form-select" name="year" aria-label="Tahun perolehan" defaultValue={String(f.year)}>
                <option value="">Tahun</option>
                {facets.years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div className="col-md-2 d-flex gap-2">
              <button className="btn btn-primary" type="submit"><i className="ri-search-line me-1" />Cari</button>
              {filtered ? <a className="btn btn-light" href={c.url}>Reset</a> : null}
            </div>
          </form>
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead><tr>
                {sortTh('brand', hasModel ? 'Brand / Type' : 'Brand')}{sortTh('label', 'Label')}
                {hasSpec ? <th>Spesifikasi</th> : null}{hasRoom ? <th>Ruangan</th> : null}{!hasSpec ? <th>Tahun</th> : null}
                <th>Status</th>{isAssign ? sortTh('holder', 'Pemegang') : null}{ro ? null : <th className="text-end">Aksi</th>}
              </tr></thead>
              <tbody>
                {!rows.length ? <Empty cols={cols}>{filtered ? 'Tidak ada hasil.' : ro ? `Belum ada ${what}.` : `Belum ada ${what}. Tambah satu per satu, atau impor dari CSV.`}</Empty> : null}
                {rows.map((i) => (
                  <tr key={i.id}>
                    <td>
                      {i.brand}
                      {hasModel ? <div className="small text-secondary">{i.model}</div> : null}
                      {i.note && !isAssign ? <div className="small text-secondary">{i.note}</div> : null}
                    </td>
                    <td>
                      {isAssign && !ro ? <a className="fw-semibold" href={c.track_url + '?item=' + i.id}>{i.label}</a> : <span className="fw-semibold">{i.label}</span>}
                      {i.serial ? <div className="small text-secondary">SN {i.serial}</div> : null}
                    </td>
                    {hasSpec ? <td className="small">{specText(i)}</td> : null}
                    {hasRoom ? <td>{i.room}</td> : null}
                    {!hasSpec ? <td>{i.year ?? ''}</td> : null}
                    <td>
                      <ItemBadge status={i.status} cat={cat} />
                      {i.repair_count ? <div className="small">{ro ? <span className="text-secondary">{i.repair_count}× perbaikan</span> : <a href={repairUrl + '?item=' + i.id}>{i.repair_count}× perbaikan</a>}</div> : null}
                    </td>
                    {isAssign ? (
                      <td>
                        {i.holder_name ? (
                          <>
                            {ro ? i.holder_name : <a href={c.track_url + '?holder=' + i.holder_id}>{i.holder_name}</a>} <LevelBadge level={i.holder_level} />
                            {i.holder_status === h!.out ? <> <PersonBadge type={c.holder!} status={i.holder_status} /></> : null}
                            <div className="small text-secondary">sejak {fmtDate(i.since)}</div>
                          </>
                        ) : null}
                      </td>
                    ) : null}
                    {ro ? null : <td className="text-end text-nowrap">
                      {isAssign && i.status === 'available' ? (
                        <a className="btn btn-light btn-sm me-1" href={`${c.assign_url}?give=1&item=${i.id}`} title={'Pinjamkan ke ' + h!.label.toLowerCase()}>
                          <i className="ri-user-shared-line" /><span className="visually-hidden">Pinjamkan</span>
                        </a>
                      ) : null}
                      {i.status === 'repair' ? (
                        <a className="btn btn-info btn-sm me-1" href={repairUrl + '?item=' + i.id} title="Sedang diperbaiki: lihat perbaikan">
                          <i className="ri-tools-line" /><span className="visually-hidden">Lihat perbaikan {i.label}</span>
                        </a>
                      ) : REPAIRABLE_STATUS.includes(i.status) ? (
                        <button className="btn btn-light btn-sm me-1" type="button" data-repair={json({ id: i.id, label: i.label, desc: repairItemText(i) })} title="Perbaikan" aria-label={'Ajukan perbaikan ' + i.label}>
                          <i className="ri-tools-line" />
                        </button>
                      ) : null}
                      <button className="btn btn-light btn-sm me-1" type="button" data-edit={json(Object.fromEntries([...FORM_KEYS, 'holder_name'].map((k) => [k, i[k] ?? null])))} data-edit-target="#item-modal" aria-label="Ubah">
                        <i className="ri-pencil-line" />
                      </button>
                      <form className="d-inline" method="post" action={action}
                        data-confirm-delete={`${what} ${i.label} dihapus. ${what} yang punya riwayat ${isAssign ? 'peminjaman atau ' : ''}perbaikan (FPP) tidak bisa dihapus.`}>
                        <Csrf session={session} />
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="action" value="delete" />
                        <button className="btn btn-danger btn-sm" type="submit" aria-label="Hapus"><i className="ri-delete-bin-line" /></button>
                      </form>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager total={total} page={page} query={f} />
        </div>
      </div>

      {ro ? null : <>
      <div className="modal fade" id="item-modal" tabIndex={-1} aria-labelledby="item-title" aria-hidden="true">
        <div className="modal-dialog modal-lg modal-fullscreen-md-down">
          <form className="modal-content" method="post" action={action}>
            <Csrf session={session} />
            <input type="hidden" name="id" value="" />
            <div className="modal-header">
              <h2 className="modal-title h5" id="item-title" data-title-add={'Tambah ' + what} data-title-edit={'Ubah ' + what}>{what}</h2>
              <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Tutup" />
            </div>
            <div className="modal-body">
              <div className="alert alert-danger d-none" role="alert" data-form-error="" />
              {!isAssign ? <datalist id="it-brands">{facets.brands.map((b) => <option key={b} value={b} />)}</datalist> : null}
              <SpecFields cat={cat} idp="it" brandList={isAssign ? undefined : 'it-brands'} />
              <hr />
              <div className="row g-2">
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="it-label">Label</label>
                  <input className="form-control" id="it-label" name="label" maxLength={40} required autoComplete="off" />
                  <div className="form-text">Wajib unik, mis. kode aset yang ditempel.</div>
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="it-serial">Serial number</label>
                  <input className="form-control" id="it-serial" name="serial" maxLength={60} autoComplete="off" />
                </div>
                {hasRoom ? (
                  <div className="col-sm-6">
                    <label className="form-label" htmlFor="it-room">Ruangan</label>
                    <input className="form-control" id="it-room" name="room" maxLength={60} list="it-rooms" autoComplete="off" placeholder="mis. Lab Komputer 1" />
                    <datalist id="it-rooms">{rooms.map((r) => <option key={r} value={r} />)}</datalist>
                  </div>
                ) : null}
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="it-status">Status</label>
                  <select className="form-select" id="it-status" name="status">
                    {MANUAL_STATUS.map((k) => <option key={k} value={k}>{itemStatusLabel(k, cat)}</option>)}
                    {isAssign ? <option value="assigned" hidden>Dipinjam</option> : null}
                    <option value="repair" hidden>Perbaikan</option>
                  </select>
                  <div className="form-text d-none" data-holder-note="" />
                </div>
                <div className={'col-sm-' + (hasRoom ? 12 : 6)}>
                  <label className="form-label" htmlFor="it-note">Catatan</label>
                  <input className="form-control" id="it-note" name="note" maxLength={300} />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-light" data-bs-dismiss="modal">Batal</button>
              <button type="submit" className="btn btn-outline-primary" name="again" value="1" data-add-only="">Simpan &amp; tambah lagi</button>
              <button type="submit" className="btn btn-primary">Simpan</button>
            </div>
          </form>
        </div>
      </div>
      <RepairModal />
      {reopen?.modal === '#item-modal' ? (
        <span hidden data-reopen="#item-modal" data-reopen-data={json(reopen.data ?? {})} data-reopen-error={reopen.error ?? ''} />
      ) : null}
      </>}
    </AdminPage>
  );
}
