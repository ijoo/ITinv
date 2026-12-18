// Bagian "Server" di baris teratas Dashboard (semua admin; link Backup/Log hanya untuk PIN): RAM, storage, status layanan, dan status backup.
import { formatBytes } from '@/lib/backup';
import { APP_VERSION } from '@/lib/config';
import { uptimeText, type ServerInfo, type ServiceState, type Usage } from '@/lib/server-info';

export const fmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: process.env.TZ || 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const STATE: Record<ServiceState, [string, string]> = {
  running: ['Berjalan', 'text-bg-success'],
  off: ['Mati', 'text-bg-danger'],
  failed: ['Gagal', 'text-bg-danger'],
  missing: ['Tidak terpasang', 'text-bg-secondary'],
  active: ['Aktif', 'text-bg-success'],
  expiring: ['Segera habis', 'text-bg-warning'],
  expired: ['Kedaluwarsa', 'text-bg-danger'],
};

function Bar({ u, text }: { u: Usage; text?: string }) {
  const color = u.pct >= 90 ? 'bg-danger' : u.pct >= 75 ? 'bg-warning' : 'bg-success';
  return (
    <div className="mb-3">
      <div className="d-flex justify-content-between small mb-1">
        <span className="fw-semibold">{u.label}</span>
        <span className="text-secondary">{text ?? `${formatBytes(u.used)} / ${formatBytes(u.total)}`} · <strong className="text-body">{u.pct}%</strong></span>
      </div>
      <div className="progress" role="progressbar" aria-label={u.label} aria-valuenow={u.pct} aria-valuemin={0} aria-valuemax={100} style={{ height: 8 }}>
        <div className={'progress-bar ' + color} style={{ width: u.pct + '%' }} />
      </div>
    </div>
  );
}

/** Status backup harian: [teks, kelas badge]. Dipakai juga oleh dashboard tema modern. */
export function backupState(b: ServerInfo['backup']): [string, string] {
  const ageH = b.lastDaily ? (Date.now() - b.lastDaily.time.getTime()) / 3600_000 : Infinity;
  const failed = b.lastResult !== '' && b.lastResult !== 'success';
  return failed ? ['Gagal terakhir kali', 'text-bg-danger']
    : ageH <= 36 ? ['OK', 'text-bg-success']
    : b.lastDaily ? ['Terlambat', 'text-bg-warning'] : ['Belum ada', 'text-bg-secondary'];
}

export function ServerPanel({ info, admin }: { info: ServerInfo; admin: boolean }) {
  const b = info.backup;
  const [bText, bClass] = backupState(b);
  const d = b.drive;
  return (
    <>
      <div className="d-flex flex-wrap align-items-baseline gap-2 mb-2">
        <h2 className="h6 text-secondary mb-0">Server</h2>
        <span className="small text-secondary">
          {info.hostname} · {info.os} · hidup {uptimeText(info.uptime)} · ITinv v{APP_VERSION}
        </span>
      </div>
      <div className="row g-3 mb-3">
        <div className="col-lg-4">
          <div className="card h-100">
            <div className="card-header"><i className="ri-cpu-line me-1" />CPU</div>
            <div className="card-body">
              {info.cpuPct === null ? <p className="text-secondary small">CPU: tidak terbaca.</p>
                : <Bar u={{ label: 'CPU', total: 100, used: info.cpuPct, pct: info.cpuPct }} text={`${info.cpus} core`} />}
              {info.ram ? <Bar u={info.ram} /> : <p className="text-secondary small">Tidak terbaca.</p>}
              {info.swap ? <Bar u={info.swap} /> : null}
              {info.disks.map((u) => <Bar key={u.label} u={u} />)}
              <div className="small text-secondary">
                Beban rata-rata (1 / 5 / 15 mnt): {info.load.map((x) => x.toFixed(2)).join(' / ')}
                {info.cpuModel ? <div>{info.cpuModel}</div> : null}
                <div>Dipakai aplikasi ITinv: {formatBytes(info.appRss)}{info.swap ? null : ' · Swap: tidak ada'}</div>
                <div>Database: {info.dbSize === null ? '-' : formatBytes(info.dbSize)} · Backup lokal: {b.count} file ({formatBytes(b.totalSize)})</div>
              </div>
            </div>
          </div>
        </div>
        <div className="col-lg-4">
          <div className="card h-100">
            <div className="card-header"><i className="ri-server-line me-1" />Layanan</div>
            <ul className="list-group list-group-flush">
              {info.services.map((x) => (
                <li className="list-group-item d-flex justify-content-between align-items-center gap-2" key={x.unit}>
                  <span>
                    {x.label}
                    {x.until ? <div className="small text-secondary">{x.unit} · berlaku s/d {fmt.format(new Date(x.until))}</div>
                      : x.state === 'running' && x.detail ? <div className="small text-secondary">sejak {fmt.format(new Date(x.detail))}</div>
                      : x.state !== 'running' && x.detail ? <div className="small text-secondary">{x.unit}: {x.detail}</div> : null}
                  </span>
                  <span className={'badge ' + (x.optional ? 'text-bg-secondary' : STATE[x.state][1])}>{STATE[x.state][0]}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="col-lg-4">
          <div className="card h-100">
            <div className="card-header d-flex justify-content-between align-items-center">
              <span><i className="ri-database-2-line me-1" />Backup</span>
              <span className={'badge ' + bClass}>{bText}</span>
            </div>
            <div className="card-body small">
              <dl className="mb-2">
                <dt>Backup harian terakhir</dt>
                <dd className="text-secondary">{b.lastDaily ? <>{fmt.format(b.lastDaily.time)} · {formatBytes(b.lastDaily.size)}</> : 'Belum ada'}</dd>
                <dt>Berikutnya</dt>
                <dd className="text-secondary">{b.nextRun ? fmt.format(b.nextRun) : 'Jadwal tidak aktif'}</dd>
                <dt>Google Drive</dt>
                <dd className="text-secondary mb-0">
                  {!d.connected ? 'Belum dihubungkan'
                    : !d.lastAt ? 'Terhubung, belum pernah backup'
                    : <>{fmt.format(new Date(d.lastAt))} · {d.lastStatus === 'ok'
                      ? <span className="text-success">berhasil</span>
                      : <span className="text-danger" title={d.lastMessage}>gagal</span>}</>}
                </dd>
              </dl>
              {admin ? <><a href="/admin/backup">Backup &amp; Restore</a> · <a href="/admin/logs?source=backup">Log backup</a></> : null}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
