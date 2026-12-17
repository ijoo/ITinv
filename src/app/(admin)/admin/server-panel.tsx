// Bagian "Server" di baris teratas Dashboard (semua admin; link Backup/Log hanya untuk PIN): RAM, storage, status layanan, dan status backup.
import { formatBytes } from '@/lib/backup';
import { APP_VERSION } from '@/lib/config';
import { uptimeText, type ServerInfo, type ServiceState, type Usage } from '@/lib/server-info';

const fmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: process.env.TZ || 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

const STATE: Record<ServiceState, [string, string]> = {
  running: ['Berjalan', 'text-bg-success'],
  off: ['Mati', 'text-bg-danger'],
  failed: ['Gagal', 'text-bg-danger'],
  missing: ['Tidak terpasang', 'text-bg-secondary'],
};

/** Laju jaringan dalam bit per detik (satuan yang biasa dipakai untuk koneksi internet). */
function rate(bytesPerSec: number): string {
  const b = bytesPerSec * 8;
  if (b < 1000) return Math.round(b) + ' bps';
  if (b < 1e6) return (b / 1e3).toFixed(1) + ' Kbps';
  if (b < 1e9) return (b / 1e6).toFixed(1) + ' Mbps';
  return (b / 1e9).toFixed(2) + ' Gbps';
}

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

export function ServerPanel({ info, admin }: { info: ServerInfo; admin: boolean }) {
  const b = info.backup;
  const ageH = b.lastDaily ? (Date.now() - b.lastDaily.time.getTime()) / 3600_000 : Infinity;
  const failed = b.lastResult !== '' && b.lastResult !== 'success';
  const [bText, bClass] = failed ? ['Gagal terakhir kali', 'text-bg-danger']
    : ageH <= 36 ? ['OK', 'text-bg-success']
    : b.lastDaily ? ['Terlambat', 'text-bg-warning'] : ['Belum ada', 'text-bg-secondary'];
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
        <div className="col-md-6 col-xl-3">
          <div className="card h-100">
            <div className="card-header"><i className="ri-cpu-line me-1" />CPU &amp; Memori</div>
            <div className="card-body">
              {info.cpuPct === null ? <p className="text-secondary small">CPU: tidak terbaca.</p>
                : <Bar u={{ label: 'CPU', total: 100, used: info.cpuPct, pct: info.cpuPct }} text={`${info.cpus} core`} />}
              {info.ram ? <Bar u={info.ram} /> : <p className="text-secondary small">Tidak terbaca.</p>}
              {info.swap ? <Bar u={info.swap} /> : <p className="small text-secondary mb-3">Swap: tidak ada.</p>}
              <div className="small text-secondary">
                Beban rata-rata (1 / 5 / 15 mnt): {info.load.map((x) => x.toFixed(2)).join(' / ')}
                {info.cpuModel ? <div>{info.cpuModel}</div> : null}
                <div>Dipakai aplikasi ITinv: {formatBytes(info.appRss)}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="col-md-6 col-xl-3">
          <div className="card h-100">
            <div className="card-header"><i className="ri-hard-drive-2-line me-1" />Penyimpanan &amp; Jaringan</div>
            <div className="card-body">
              {info.disks.length ? info.disks.map((u) => <Bar key={u.label} u={u} />) : <p className="text-secondary small">Tidak terbaca.</p>}
              <div className="small text-secondary">
                Database: {info.dbSize === null ? '-' : formatBytes(info.dbSize)} · Backup lokal: {b.count} file ({formatBytes(b.totalSize)})
              </div>
              <hr />
              {!info.net.length ? <p className="small text-secondary mb-0">Jaringan: tidak terbaca.</p> : info.net.map((n) => (
                <div className="small mb-2" key={n.name}>
                  <div className="d-flex justify-content-between">
                    <span className="fw-semibold">Jaringan {n.name}</span>
                    {n.ip ? <span className="text-secondary">{n.ip}</span> : null}
                  </div>
                  <div className="d-flex justify-content-between">
                    <span><i className="ri-arrow-down-line text-success" /> Unduh {rate(n.rxRate)}</span>
                    <span><i className="ri-arrow-up-line text-primary" /> Unggah {rate(n.txRate)}</span>
                  </div>
                  <div className="text-secondary">Sejak server hidup: diterima {formatBytes(n.rxTotal)} · dikirim {formatBytes(n.txTotal)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="col-md-6 col-xl-3">
          <div className="card h-100">
            <div className="card-header"><i className="ri-server-line me-1" />Layanan</div>
            <ul className="list-group list-group-flush">
              {info.services.map((x) => (
                <li className="list-group-item d-flex justify-content-between align-items-center gap-2" key={x.unit}>
                  <span>
                    {x.label}
                    {x.state === 'running' && x.detail ? <div className="small text-secondary">sejak {fmt.format(new Date(x.detail))}</div>
                      : x.state !== 'running' && x.detail ? <div className="small text-secondary">{x.unit}: {x.detail}</div> : null}
                  </span>
                  <span className={'badge ' + STATE[x.state][1]}>{STATE[x.state][0]}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="col-md-6 col-xl-3">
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
