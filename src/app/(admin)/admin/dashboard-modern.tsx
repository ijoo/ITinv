// Dashboard tema modern (v2.10.0). Gaya di public/assets/css/dashboard.css (kelas .ip-dash).
// Tema klasik tetap memakai ServerPanel + kartu angka di page.tsx. Ganti tema: Pengaturan > Identitas & SSL > Tema tampilan.
import { formatBytes } from '@/lib/backup';
import { APP_VERSION, CATEGORIES, HOLDERS, PERIPHERAL_CATS, REPAIR_GROUPS, type Cat, type RepairGroup } from '@/lib/config';
import { uptimeText, type ServerInfo, type Usage } from '@/lib/server-info';
import { num } from '@/lib/util';
import { STATE, backupState, fmt } from './server-panel';

type Stats = {
  cats: Record<string, Record<string, number>>;
  teachers: number;
  students: number;
};

const SEGMENTS: [key: string, label: string, cls: string, query: string][] = [
  ['assigned', 'Dipinjam', 'assigned', '?status=assigned'],
  ['available', 'Tersedia', 'available', '?status=available'],
  ['repair', 'Perbaikan', 'repair', ''],
  ['problem', 'Rusak / hilang', 'problem', '?status=problem'],
  ['other', 'Dihapuskan', 'other', '?status=disposed'],
];

function pct(n: number, total: number): number {
  return total > 0 ? Math.round((n / total) * 100) : 0;
}

function Meter({ u, text }: { u: Usage; text?: string }) {
  const level = u.pct >= 90 ? 'is-danger' : u.pct >= 75 ? 'is-warning' : '';
  return (
    <div className={'ip-dash-meter ' + level}>
      <div className="ip-dash-meter-head">
        <span>{u.label}</span>
        <span className="ip-dash-num"><span className="ip-dash-muted">{text ?? `${formatBytes(u.used)} / ${formatBytes(u.total)}`}</span> <strong>{u.pct}%</strong></span>
      </div>
      <div className="ip-dash-track" role="progressbar" aria-label={u.label} aria-valuenow={u.pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: Math.max(u.pct, 1) + '%' }} />
      </div>
    </div>
  );
}

function ServerCard({ info, admin }: { info: ServerInfo; admin: boolean }) {
  const b = info.backup;
  const [bText, bClass] = backupState(b);
  const down = info.services.filter((x) => x.state !== 'running' && x.state !== 'active' && !x.optional);
  const d = b.drive;
  return (
    <section className="ip-dash-card ip-dash-server" aria-labelledby="dash-server">
      <header className="ip-dash-card-head">
        <div>
          <h2 id="dash-server" className="ip-dash-title"><i className="ri-server-line" aria-hidden="true" />Server</h2>
          <p className="ip-dash-meta">{info.hostname} · {info.os} · hidup {uptimeText(info.uptime)} · ITinv v{APP_VERSION}</p>
        </div>
        <span className={'ip-dash-pill ' + (down.length ? 'is-danger' : 'is-ok')}>
          <i className={down.length ? 'ri-error-warning-line' : 'ri-checkbox-circle-line'} aria-hidden="true" />
          {down.length ? `${down.length} layanan perlu dicek` : 'Semua layanan normal'}
        </span>
      </header>
      <div className="ip-dash-server-grid">
        <div className="ip-dash-server-col">
          <h3 className="ip-dash-sub">Sumber daya</h3>
          {info.cpuPct === null ? <p className="ip-dash-muted small">CPU: tidak terbaca.</p>
            : <Meter u={{ label: 'CPU', total: 100, used: info.cpuPct, pct: info.cpuPct }} text={`${info.cpus} core`} />}
          {info.ram ? <Meter u={info.ram} /> : <p className="ip-dash-muted small">RAM: tidak terbaca.</p>}
          {info.swap ? <Meter u={info.swap} /> : null}
          {info.disks.map((u) => <Meter key={u.label} u={u} />)}
          <dl className="ip-dash-facts">
            <div><dt>Beban (1/5/15 mnt)</dt><dd className="ip-dash-num">{info.load.map((x) => x.toFixed(2)).join(' / ')}</dd></div>
            <div><dt>Aplikasi ITinv</dt><dd className="ip-dash-num">{formatBytes(info.appRss)}</dd></div>
            <div><dt>Database</dt><dd className="ip-dash-num">{info.dbSize === null ? '-' : formatBytes(info.dbSize)}</dd></div>
            {info.swap ? null : <div><dt>Swap</dt><dd>tidak ada</dd></div>}
          </dl>
          {info.cpuModel ? <p className="ip-dash-muted small mb-0">{info.cpuModel}</p> : null}
        </div>
        <div className="ip-dash-server-col">
          <h3 className="ip-dash-sub">Layanan</h3>
          <ul className="ip-dash-services">
            {info.services.map((x) => {
              const tone = x.optional ? 'is-muted' : x.state === 'running' || x.state === 'active' ? 'is-ok'
                : x.state === 'expiring' ? 'is-warning' : x.state === 'missing' ? 'is-muted' : 'is-danger';
              return (
                <li key={x.unit} className={tone}>
                  <span className="ip-dash-dot" aria-hidden="true" />
                  <span className="ip-dash-svc">
                    <span className="ip-dash-svc-name">{x.label}</span>
                    <span className="ip-dash-muted">
                      {x.until ? 'berlaku s/d ' + fmt.format(new Date(x.until))
                        : x.state === 'running' && x.detail ? 'sejak ' + fmt.format(new Date(x.detail))
                        : x.detail}
                    </span>
                  </span>
                  <span className="ip-dash-svc-state">{STATE[x.state][0]}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="ip-dash-server-col">
          <div className="ip-dash-sub-row">
            <h3 className="ip-dash-sub">Backup</h3>
            <span className={'badge ' + bClass}>{bText}</span>
          </div>
          <dl className="ip-dash-kv">
            <div>
              <dt>Harian terakhir</dt>
              <dd>{b.lastDaily ? <>{fmt.format(b.lastDaily.time)} <span className="ip-dash-muted">· {formatBytes(b.lastDaily.size)}</span></> : 'Belum ada'}</dd>
            </div>
            <div><dt>Berikutnya</dt><dd>{b.nextRun ? fmt.format(b.nextRun) : 'Jadwal tidak aktif'}</dd></div>
            <div>
              <dt>Google Drive</dt>
              <dd>
                {!d.connected ? 'Belum dihubungkan'
                  : !d.lastAt ? 'Terhubung, belum pernah backup'
                  : <>{fmt.format(new Date(d.lastAt))} · {d.lastStatus === 'ok'
                    ? <span className="text-success">berhasil</span>
                    : <span className="text-danger" title={d.lastMessage}>gagal</span>}</>}
              </dd>
            </div>
            <div><dt>Backup lokal</dt><dd className="ip-dash-num">{b.count} file <span className="ip-dash-muted">· {formatBytes(b.totalSize)}</span></dd></div>
          </dl>
          {admin ? (
            <div className="ip-dash-links">
              <a href="/admin/backup">Backup &amp; Restore<i className="ri-arrow-right-line" aria-hidden="true" /></a>
              <a href="/admin/logs?source=backup">Log backup<i className="ri-arrow-right-line" aria-hidden="true" /></a>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function FleetCard({ cat, n }: { cat: Cat; n: Record<string, number> }) {
  const c = CATEGORIES[cat];
  const counts: Record<string, number> = { ...n, other: Math.max(0, n.total - n.assigned - n.available - n.repair - n.problem) };
  const segs = SEGMENTS.filter(([k]) => k !== 'other' || counts.other > 0);
  const who = HOLDERS[c.holder!].label.toLowerCase();
  return (
    <section className="ip-dash-card ip-dash-fleet" aria-labelledby={'dash-' + cat}>
      <header className="ip-dash-card-head">
        <h2 id={'dash-' + cat} className="ip-dash-title"><i className={c.icon} aria-hidden="true" />{c.label}</h2>
        <a className="ip-dash-more" href={c.url}>Lihat data<i className="ri-arrow-right-line" aria-hidden="true" /></a>
      </header>
      <div className="ip-dash-fleet-total">
        <span className="ip-dash-big">{num(n.total)}</span>
        <span className="ip-dash-muted">
          {n.total ? <>unit · <strong className="text-body">{pct(n.assigned, n.total)}%</strong> dipinjam {who}</> : 'belum ada data'}
        </span>
      </div>
      <div className="ip-dash-stack" aria-hidden="true">
        {n.total ? segs.map(([k, , cls]) => counts[k] ? <span key={k} className={'is-' + cls} style={{ flexGrow: counts[k] }} /> : null) : null}
      </div>
      <ul className="ip-dash-legend">
        {segs.map(([k, label, cls, q]) => (
          <li key={k}>
            <a href={k === 'repair' ? REPAIR_GROUPS[cat as RepairGroup][2] : c.url + q}>
              <span className={'ip-dash-swatch is-' + cls} aria-hidden="true" />
              <span className="ip-dash-legend-label">{k === 'assigned' ? 'Dipinjam ' + who : label}</span>
              <span className="ip-dash-num ip-dash-legend-n">{num(counts[k])}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ModernDashboard({ server, admin, stats, repairs, fleet }: {
  server: ServerInfo; admin: boolean; stats: Stats; repairs: Record<RepairGroup, number>; fleet: readonly Cat[];
}) {
  const repairTotal = Object.values(repairs).reduce((a, b) => a + b, 0);
  return (
    <div className="ip-dash">
      <ServerCard info={server} admin={admin} />
      <div className="ip-dash-grid-2">
        {fleet.map((k) => <FleetCard key={k} cat={k} n={stats.cats[k]} />)}
      </div>
      <div className="ip-dash-grid-3">
        <section className="ip-dash-card" aria-labelledby="dash-repair">
          <header className="ip-dash-card-head">
            <h2 id="dash-repair" className="ip-dash-title"><i className="ri-tools-line" aria-hidden="true" />Sedang diperbaiki</h2>
            <span className="ip-dash-count ip-dash-num">{num(repairTotal)}</span>
          </header>
          <ul className="ip-dash-list">
            {(Object.keys(REPAIR_GROUPS) as RepairGroup[]).map((k) => (
              <li key={k} className={repairs[k] ? '' : 'is-zero'}>
                <a href={REPAIR_GROUPS[k][2]}>
                  <span>{REPAIR_GROUPS[k][0]}</span>
                  <span className="ip-dash-num">{num(repairs[k])}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section className="ip-dash-card" aria-labelledby="dash-people">
          <header className="ip-dash-card-head">
            <h2 id="dash-people" className="ip-dash-title"><i className="ri-group-line" aria-hidden="true" />Pengguna aktif</h2>
          </header>
          <div className="ip-dash-people">
            <a href="/admin/teachers?status=active">
              <span className="ip-dash-big">{num(stats.teachers)}</span>
              <span className="ip-dash-muted"><i className="ri-user-line" aria-hidden="true" /> Guru</span>
            </a>
            <a href="/admin/students?status=active">
              <span className="ip-dash-big">{num(stats.students)}</span>
              <span className="ip-dash-muted"><i className="ri-graduation-cap-line" aria-hidden="true" /> Siswa</span>
            </a>
          </div>
        </section>
        <section className="ip-dash-card" aria-labelledby="dash-periph">
          <header className="ip-dash-card-head">
            <h2 id="dash-periph" className="ip-dash-title"><i className="ri-plug-line" aria-hidden="true" />Periferal</h2>
            <span className="ip-dash-count ip-dash-num">{num(PERIPHERAL_CATS.reduce((a, k) => a + stats.cats[k].total, 0))}</span>
          </header>
          <ul className="ip-dash-list">
            {PERIPHERAL_CATS.map((k) => (
              <li key={k} className={stats.cats[k].total ? '' : 'is-zero'}>
                <a href={CATEGORIES[k].url}>
                  <span><i className={CATEGORIES[k].icon} aria-hidden="true" />{CATEGORIES[k].label}</span>
                  <span className="ip-dash-num">{num(stats.cats[k].total)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
