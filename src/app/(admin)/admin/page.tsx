// Dashboard: lacak cepat, ringkasan jumlah, peringatan, dan peminjaman terbaru.
import { requireStaff } from '@/lib/auth';
import { ASSIGN_CATS, CATEGORIES, HOLDERS, PERIPHERAL_CATS, REPAIR_GROUPS, type HolderType, type RepairGroup } from '@/lib/config';
import { inventoryStats, recentAssignments, repairsOpenCounts } from '@/lib/inventory';
import { fmtDate, num } from '@/lib/util';
import { AdminPage, LevelBadge, PersonBadge } from '@/components/ui';
import { logProblems } from '@/lib/log';

type Card = [label: string, n: number, icon: string, url: string];

export default async function Dashboard() {
  const session = await requireStaff('/admin');
  const [s, repairCounts, recent, problems] = await Promise.all([
    inventoryStats(), repairsOpenCounts(), recentAssignments(10), session.kind === 'pin' ? logProblems(7) : Promise.resolve({ error: 0, warning: 0 }),
  ]);
  const cards: [string, Card[]][] = [
    ['Sedang diperbaiki', (Object.keys(REPAIR_GROUPS) as RepairGroup[]).map((k) => [REPAIR_GROUPS[k][0], repairCounts[k], 'ri-tools-line', REPAIR_GROUPS[k][2]])],
  ];
  for (const k of ASSIGN_CATS) {
    const c = CATEGORIES[k];
    const n = s.cats[k];
    cards.push([c.label, [
      ['Total ' + c.label, n.total, c.icon, c.url],
      ['Dipinjam ' + HOLDERS[c.holder!].label.toLowerCase(), n.assigned, 'ri-user-shared-line', c.url + '?status=assigned'],
      ['Tersedia', n.available, 'ri-checkbox-circle-line', c.url + '?status=available'],
      ['Perbaikan', n.repair, 'ri-tools-line', REPAIR_GROUPS[k as RepairGroup][2]],
      ['Rusak / hilang', n.problem, 'ri-error-warning-line', c.url + '?status=problem'],
    ]]);
  }
  cards.push(['Pengguna', [
    ['Guru aktif', s.teachers, 'ri-user-line', '/admin/teachers?status=active'],
    ['Siswa aktif', s.students, 'ri-graduation-cap-line', '/admin/students?status=active'],
  ]]);
  cards.push(['Periferal', PERIPHERAL_CATS.map((k) => [CATEGORIES[k].label, s.cats[k].total, CATEGORIES[k].icon, CATEGORIES[k].url] as Card)]);

  return (
    <AdminPage title="Dashboard" active="/admin" session={session}>
      {problems.error ? (
        <div className="alert alert-danger d-flex align-items-center gap-2" role="alert">
          <i className="ri-error-warning-line fs-5" />
          <div className="me-auto">Ada <strong>{problems.error} error</strong> dalam 7 hari terakhir (mis. backup / Google Drive gagal).</div>
          <a className="btn btn-sm btn-light" href="/admin/logs?level=error&days=7">Lihat log</a>
        </div>
      ) : null}
      {(Object.keys(HOLDERS) as HolderType[]).map((type) => {
        const n = s.out_holding[type];
        if (!n) return null;
        const h = HOLDERS[type];
        const c = CATEGORIES[h.cat];
        return (
          <div className="alert alert-warning d-flex gap-2" key={type}>
            <i className="ri-error-warning-line" />
            <div>
              {n} {h.label.toLowerCase()} berstatus {h.status[h.out][0]} masih tercatat memegang {c.label}.{' '}
              <a href={c.assign_url + '?hstatus=' + h.out}>Lihat daftarnya</a> lalu catat pengembaliannya.
            </div>
          </div>
        );
      })}
      <div className="card mb-3">
        <div className="card-body">
          <form className="inv-track-form" method="get" action="/admin/track" role="search">
            <label className="form-label fw-semibold" htmlFor="track-q">Lacak laptop / Chromebook</label>
            <div className="input-group">
              <input className="form-control form-control-lg" id="track-q" name="q" placeholder="Label, serial number, atau nama guru / siswa" autoComplete="off" required />
              <button className="btn btn-primary" type="submit"><i className="ri-macbook-line me-1" />Laptop</button>
              <button className="btn btn-outline-primary" type="submit" formAction="/admin/chromebook-track"><i className="ri-device-line me-1" />Chromebook</button>
            </div>
            <div className="form-text">Menampilkan siapa yang memegang barang itu sekarang dan siapa saja yang pernah memegangnya.</div>
          </form>
        </div>
      </div>
      {cards.map(([group, list]) => (
        <div key={group}>
          <h2 className="h6 text-secondary mb-2">{group}</h2>
          <div className="row g-3 mb-3">
            {list.map(([label, n, icon, url]) => (
              <div className="col-6 col-md-4 col-xl-3 col-xxl-2" key={label + url}>
                <a className="card inv-stat-link h-100" href={url}>
                  <div className="card-body ip-stat">
                    <div className="ip-stat-icon"><i className={icon} /></div>
                    <div><div className="ip-stat-value">{num(n)}</div><div className="ip-stat-label">{label}</div></div>
                  </div>
                </a>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="card">
        <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
          <span>Peminjaman terbaru</span>
          <span className="d-flex gap-2">
            <a className="btn btn-primary btn-sm" href="/admin/assignments?give=1"><i className="ri-add-line me-1" />Pinjamkan Laptop</a>
            <a className="btn btn-light btn-sm" href="/admin/chromebook-assignments?give=1"><i className="ri-add-line me-1" />Pinjamkan Chromebook</a>
          </span>
        </div>
        <div className="card-body">
          {!recent.length ? (
            <p className="text-secondary mb-0">
              Belum ada peminjaman. Mulai dari menu Serah Terima di <a href="/admin/assignments">Data Laptop</a> atau{' '}
              <a href="/admin/chromebook-assignments">Data Chromebook</a>, atau impor data dari <a href="/admin/import">Impor / Ekspor</a>.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <thead><tr><th>Barang</th><th>Peminjam</th><th>Serah</th><th>Kembali</th></tr></thead>
                <tbody>
                  {recent.map((a) => {
                    const ac = CATEGORIES[a.category as keyof typeof CATEGORIES];
                    return (
                      <tr key={a.id}>
                        <td>
                          <a className="fw-semibold" href={ac.track_url + '?item=' + a.item_id}>{a.label}</a>{' '}
                          <span className="badge text-bg-light border">{ac.label}</span>
                          <div className="small text-secondary">{`${a.brand ?? ''} ${a.model ?? ''}`.trim()}</div>
                        </td>
                        <td>
                          {a.holder_id ? <a href={ac.track_url + '?holder=' + a.holder_id}>{a.holder_name}</a> : a.holder_name}{' '}
                          <LevelBadge level={a.level} />
                          {a.holder_status !== 'active' ? <> <PersonBadge type={ac.holder!} status={a.holder_status} /></> : null}
                        </td>
                        <td className="text-nowrap">{fmtDate(a.assigned_at)}</td>
                        <td className="text-nowrap">{a.returned_at ? fmtDate(a.returned_at) : <span className="text-secondary">masih dipinjam</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminPage>
  );
}
