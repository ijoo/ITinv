// Lacak laptop/Chromebook: pemegang sekarang dan riwayat, per barang atau per orang (port app/views/track-page.php).
import type { Session } from '@/lib/auth';
import { CATEGORIES, HOLDERS, RETURN_LABELS, REPAIR_GROUPS, type Cat } from '@/lib/config';
import { history, holderText, itemGet, itemsSearch, peopleSearch, personLookup, repairHistory, repairReplacedBy, type Row } from '@/lib/inventory';
import type { Params } from '@/lib/page';
import { clean, fmtDate, int, specText } from '@/lib/util';
import { AdminPage, ItemBadge, LevelBadge, PersonBadge } from '@/components/ui';

const dash = <span className="text-secondary">-</span>;

export async function TrackView({ cat, params, session }: { cat: Cat; params: Params; session: Session }) {
  const c = CATEGORIES[cat];
  const ptype = c.holder!;
  const h = HOLDERS[ptype];
  const what = c.label;
  const who = h.label.toLowerCase();
  const q = clean(params.q, 100);
  let lap = await itemGet(int(params.item));
  if (lap && lap.category !== cat) lap = null;
  let person = lap ? null : await personLookup(ptype, int(params.holder));
  let items: Row[] = [];
  let people: Row[] = [];
  if (!lap && !person && q !== '') {
    [items, people] = await Promise.all([itemsSearch(cat, q, 30), peopleSearch(ptype, q, 30)]);
    // Satu hasil persis: langsung tampilkan detailnya.
    if (items.length + people.length === 1) {
      lap = items.length ? await itemGet(items[0].id) : null;
      person = people.length ? await personLookup(ptype, people[0].id) : null;
    }
  }
  const hist = lap ? await history('item_id', lap.id) : person ? await history(h.col, person.id) : [];

  const historyRow = (a: Row, byItem: boolean) => {
    const extra = [
      a.returned_at ? RETURN_LABELS[a.return_status ?? ''] ?? '' : '',
      a.condition_out ? 'Serah: ' + a.condition_out : '',
      a.condition_in ? 'Kembali: ' + a.condition_in : '',
      a.note ?? '',
    ].filter(Boolean);
    let main: React.ReactNode;
    if (byItem) {
      const name = holderText(a.holder_name, a.holder_status, a.level);
      main = a.holder_id ? <a href={c.track_url + '?holder=' + a.holder_id}>{name}</a> : name;
    } else {
      main = <><a href={c.track_url + '?item=' + a.item_id}>{a.label}</a> <span className="text-secondary">{`${a.brand ?? ''} ${a.model ?? ''}`.trim()}</span></>;
    }
    return (
      <li className={'inv-timeline-item' + (a.returned_at ? '' : ' is-current')} key={a.id}>
        <div className="inv-timeline-main">{byItem ? <><span className="fw-semibold">{a.label}</span> — </> : null}{main}</div>
        <div className="small">{fmtDate(a.assigned_at)} – {a.returned_at ? fmtDate(a.returned_at) : <strong>sekarang</strong>}</div>
        {extra.length ? <div className="small text-secondary">{extra.join(' · ')}</div> : null}
      </li>
    );
  };

  let body: React.ReactNode;
  if (lap) {
    const [[repairs, origin], replaced] = await Promise.all([repairHistory(lap.id), repairReplacedBy(lap.id)]);
    body = (
      <>
        <div className="row g-3">
          <div className="col-lg-5">
            <div className="card h-100">
              <div className="card-header d-flex justify-content-between align-items-center"><span><i className={c.icon + ' me-1'} />{lap.label}</span><ItemBadge status={lap.status} cat={cat} /></div>
              <div className="card-body">
                <dl className="inv-dl">
                  <dt>Serial number</dt><dd>{lap.serial || dash}</dd>
                  <dt>Brand / type</dt><dd>{`${lap.brand ?? ''} ${lap.model ?? ''}`.trim()}</dd>
                  <dt>Spesifikasi</dt><dd>{specText(lap) || dash}</dd>
                  {lap.note ? <><dt>Catatan</dt><dd>{lap.note}</dd></> : null}
                  <dt>Pemegang sekarang</dt>
                  <dd>
                    {lap.holder_name ? (
                      <>
                        <a className="fw-semibold" href={c.track_url + '?holder=' + lap.holder_id}>{holderText(lap.holder_name, lap.holder_status, lap.holder_level)}</a>
                        <div className="small text-secondary">dipinjam sejak {fmtDate(lap.since)}</div>
                      </>
                    ) : <span className="text-secondary">Tidak dipegang siapa pun</span>}
                  </dd>
                </dl>
                <div className="d-flex flex-wrap gap-2">
                  {lap.status === 'available' ? <a className="btn btn-primary btn-sm" href={`${c.assign_url}?give=1&item=${lap.id}`}><i className="ri-user-shared-line me-1" />Pinjamkan</a> : null}
                  {lap.status === 'assigned' ? <a className="btn btn-light btn-sm" href={c.assign_url + '?q=' + encodeURIComponent(lap.label)}><i className="ri-arrow-go-back-line me-1" />Kembalikan / pindahkan</a> : null}
                  <a className="btn btn-light btn-sm" href={c.url + '?q=' + encodeURIComponent(lap.label)}><i className="ri-pencil-line me-1" />Ubah data</a>
                </div>
              </div>
            </div>
          </div>
          <div className="col-lg-7">
            <div className="card h-100">
              <div className="card-header">Riwayat pemegang ({hist.length})</div>
              <div className="card-body">
                {!hist.length ? <p className="text-secondary mb-0">{what} ini belum pernah dipinjamkan.</p> : <ol className="inv-timeline">{hist.map((a) => historyRow(a, true))}</ol>}
              </div>
            </div>
          </div>
        </div>
        <div className="card mt-3">
          <div className="card-header d-flex justify-content-between align-items-center">
            <span><i className="ri-tools-line me-1" />Riwayat perbaikan ({repairs.length})</span>
            {repairs.length ? <a className="small" href={REPAIR_GROUPS[cat as 'laptop' | 'chromebook'][2] + '?item=' + lap.id}>Lihat di Perbaikan</a> : null}
          </div>
          <div className="card-body">
            {origin ? (
              <p className="mb-2">Barang pengganti dari <a href={c.track_url + '?item=' + origin.item_id}><strong>{origin.item_label}</strong></a> (FPP {origin.fpp_no}, {fmtDate(origin.finished_at)}).</p>
            ) : null}
            {replaced ? (
              <p className="mb-2">Diganti baru oleh <a href={c.track_url + '?q=' + encodeURIComponent(replaced.label)}><strong>{replaced.label}</strong></a> (FPP {replaced.fpp_no}).</p>
            ) : null}
            {!repairs.length ? <p className="text-secondary mb-0">Belum pernah diperbaiki.</p> : (
              <ol className="inv-timeline">
                {repairs.map((rp) => (
                  <li className={'inv-timeline-item' + (rp.finished_at ? '' : ' is-current')} key={rp.id}>
                    <div className="inv-timeline-main"><span className="fw-semibold">Perbaikan ke-{rp.nth}</span> · FPP {rp.fpp_no}</div>
                    <div className="small">
                      {fmtDate(rp.request_date)} – {rp.finished_at
                        ? `${fmtDate(rp.finished_at)} (${rp.outcome === 'replaced' ? 'diganti baru' + (rp.new_label ? ': ' + rp.new_label : '') : 'diperbaiki'})`
                        : <strong>sedang diperbaiki</strong>}
                    </div>
                    <div className="small text-secondary">{String(rp.description ?? '').replace(/\n/g, ' · ')}</div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </>
    );
  } else if (person) {
    body = (
      <div className="row g-3">
        <div className="col-lg-5">
          <div className="card h-100">
            <div className="card-header d-flex justify-content-between align-items-center"><span><i className="ri-user-line me-1" />{person.name}</span><PersonBadge type={ptype} status={person.status} /></div>
            <div className="card-body">
              <dl className="inv-dl">
                <dt>{h.code_label}</dt><dd>{person.code || dash}</dd>
                <dt>Email sekolah</dt><dd>{person.email || dash}</dd>
                {ptype === 'student' ? (
                  <><dt>Kelas</dt><dd>{person.grade || dash}</dd><dt>Angkatan</dt><dd>{person.cohort || dash}</dd></>
                ) : <><dt>Jenjang</dt><dd><LevelBadge level={person.level} /></dd></>}
                <dt>{what} sekarang</dt>
                <dd>
                  {person.item_id ? (
                    <><a className="fw-semibold" href={c.track_url + '?item=' + person.item_id}>{person.item_label}</a><div className="small text-secondary">dipinjam sejak {fmtDate(person.since)}</div></>
                  ) : <span className="text-secondary">Tidak memegang {what}</span>}
                </dd>
              </dl>
              <div className="d-flex flex-wrap gap-2">
                {!person.item_id && person.status === 'active' ? (
                  <a className="btn btn-primary btn-sm" href={`${c.assign_url}?give=1&holder=${person.id}`}><i className={c.icon + ' me-1'} />Pinjamkan {what}</a>
                ) : null}
                <a className="btn btn-light btn-sm" href={h.url + '?q=' + encodeURIComponent(person.code || person.name)}><i className="ri-pencil-line me-1" />Ubah data</a>
              </div>
            </div>
          </div>
        </div>
        <div className="col-lg-7">
          <div className="card h-100">
            <div className="card-header">Riwayat {what} ({hist.length})</div>
            <div className="card-body">
              {!hist.length ? <p className="text-secondary mb-0">{h.label} ini belum pernah meminjam {what}.</p> : <ol className="inv-timeline">{hist.map((a) => historyRow(a, false))}</ol>}
            </div>
          </div>
        </div>
      </div>
    );
  } else if (q !== '') {
    body = (
      <>
        {!items.length && !people.length ? <div className="alert alert-light border">Tidak ada {what} atau {who} yang cocok dengan &quot;{q}&quot;.</div> : null}
        <div className="row g-3">
          {items.length ? (
            <div className="col-lg-6">
              <div className="card">
                <div className="card-header">{what} ({items.length}{items.length >= 30 ? '+' : ''})</div>
                <ul className="list-group list-group-flush">
                  {items.map((i) => (
                    <li className="list-group-item d-flex justify-content-between align-items-start gap-2" key={i.id}>
                      <div>
                        <a className="fw-semibold" href={c.track_url + '?item=' + i.id}>{i.label}</a>{' '}
                        <span className="small text-secondary">{`${i.brand ?? ''} ${i.model ?? ''}`.trim()}{i.serial ? ' · SN ' + i.serial : ''}</span>
                        <div className="small">{i.holder_name ? 'Dipegang ' + holderText(i.holder_name, i.holder_status, i.holder_level) : <span className="text-secondary">Tidak dipegang</span>}</div>
                      </div>
                      <ItemBadge status={i.status} cat={cat} />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
          {people.length ? (
            <div className="col-lg-6">
              <div className="card">
                <div className="card-header">{h.label} ({people.length}{people.length >= 30 ? '+' : ''})</div>
                <ul className="list-group list-group-flush">
                  {people.map((p) => (
                    <li className="list-group-item d-flex justify-content-between align-items-start gap-2" key={p.id}>
                      <div>
                        <a className="fw-semibold" href={c.track_url + '?holder=' + p.id}>{p.name}</a> <LevelBadge level={p.level} />
                        {p.code ? <> <span className="small text-secondary">{h.code_label} {p.code}</span></> : null}
                        <div className="small">{p.item_label ? 'Memegang ' + p.item_label : <span className="text-secondary">Tidak memegang {what}</span>}</div>
                      </div>
                      <PersonBadge type={ptype} status={p.status} />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </div>
      </>
    );
  } else {
    body = (
      <p className="text-secondary">
        Ketik label atau serial number untuk melihat siapa yang memegang {what} itu sekarang dan siapa saja yang pernah memegangnya.
        Ketik nama {who} untuk melihat {what} yang pernah dipinjamnya.
      </p>
    );
  }

  return (
    <AdminPage title={'Lacak ' + what} active={c.track_url!} session={session}>
      <div className="card mb-3">
        <div className="card-body">
          <form method="get" role="search">
            <label className="visually-hidden" htmlFor="track-q">Cari</label>
            <div className="input-group">
              <input className="form-control form-control-lg" id="track-q" name="q" defaultValue={q} placeholder={`Label, serial number, atau nama ${who} / ${h.code_label} / email`} autoComplete="off" autoFocus required />
              <button className="btn btn-primary" type="submit"><i className="ri-search-line me-1" />Lacak</button>
            </div>
          </form>
        </div>
      </div>
      {body}
    </AdminPage>
  );
}
