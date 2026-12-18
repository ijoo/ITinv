// Dashboard: ringkasan jumlah, peringatan, info server: RAM, storage, layanan, backup.
import { requireStaff } from '@/lib/auth';
import { ASSIGN_CATS, CATEGORIES, HOLDERS, PERIPHERAL_CATS, REPAIR_GROUPS, type HolderType, type RepairGroup } from '@/lib/config';
import { inventoryStats, repairsOpenCounts } from '@/lib/inventory';
import { num } from '@/lib/util';
import { AdminPage } from '@/components/ui';
import { serverInfo } from '@/lib/server-info';
import { ServerPanel } from './server-panel';
import { logProblems } from '@/lib/log';
import { uiTheme } from '@/lib/settings';
import { isModern } from '@/lib/theme';
import { ModernDashboard } from './dashboard-modern';

type Card = [label: string, n: number, icon: string, url: string];

export default async function Dashboard() {
  const session = await requireStaff('/admin');
  const pin = session.kind === 'pin';
  const [s, repairCounts, problems, server, theme] = await Promise.all([
    inventoryStats(), repairsOpenCounts(), pin ? logProblems(7) : Promise.resolve({ error: 0, warning: 0 }), serverInfo(), uiTheme(),
  ]);
  const down = server.services.filter((x) => x.state !== 'running' && x.state !== 'active' && !x.optional);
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
      {down.length ? (
        <div className="alert alert-danger d-flex align-items-center gap-2" role="alert">
          <i className="ri-server-line fs-5" />
          <div className="me-auto">Layanan server perlu dicek: <strong>{down.map((x) => x.label).join(', ')}</strong>. Lihat bagian Server.</div>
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
      {isModern(theme) ? <ModernDashboard server={server} admin={pin} stats={s} repairs={repairCounts} fleet={ASSIGN_CATS} /> : <>
      <ServerPanel info={server} admin={pin} />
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
      </>}
    </AdminPage>
  );
}
