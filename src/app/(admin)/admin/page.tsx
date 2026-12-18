// Dashboard: ringkasan jumlah, peringatan, info server: RAM, storage, layanan, backup.
import { requireStaff } from '@/lib/auth';
import { ASSIGN_CATS, CATEGORIES, HOLDERS, type HolderType } from '@/lib/config';
import { inventoryStats, repairsOpenCounts } from '@/lib/inventory';
import { AdminPage, Csrf } from '@/components/ui';
import { serverInfo } from '@/lib/server-info';
import { logProblems } from '@/lib/log';
import { ModernDashboard } from './dashboard-modern';

export default async function Dashboard() {
  const session = await requireStaff('/admin');
  const pin = session.kind === 'pin';
  const [s, repairCounts, problems, server] = await Promise.all([
    inventoryStats(), repairsOpenCounts(), pin ? logProblems(7, true) : Promise.resolve({ error: 0, warning: 0 }), serverInfo(),
  ]);
  const down = server.services.filter((x) => x.state !== 'running' && x.state !== 'active' && !x.optional);
  return (
    <AdminPage title="Dashboard" active="/admin" session={session}>
      {problems.error ? (
        <div className="alert alert-danger d-flex align-items-center gap-2" role="alert">
          <i className="ri-error-warning-line fs-5" />
          <div className="me-auto">Ada <strong>{problems.error} error baru</strong> dalam 7 hari terakhir (mis. backup / Google Drive / SSL gagal).</div>
          <a className="btn btn-sm btn-light" href="/admin/logs?level=error&days=7">Lihat log</a>
          <form method="post" action="/do/admin/logs">
            <Csrf session={session} />
            <input type="hidden" name="action" value="seen" />
            <input type="hidden" name="back" value="/admin" />
            <button className="btn btn-sm btn-light" type="submit" title="Sembunyikan sampai ada error baru"><i className="ri-close-line me-1" />Tutup</button>
          </form>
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
      <ModernDashboard server={server} admin={pin} stats={s} repairs={repairCounts} fleet={ASSIGN_CATS} />
    </AdminPage>
  );
}
