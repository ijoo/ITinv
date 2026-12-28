// Dashboard "Meja kerja" (v2.18.0): stok, pekerjaan yang terbuka, lalu info server. Gaya di
// public/assets/css/dashboard.css (kelas .ip-dash). Kuning IPEKA hanya untuk hal yang perlu perhatian.
import { formatBytes } from '@/lib/backup';
import { APP_VERSION, ASSIGN_CATS, CATEGORIES, HOLDERS, PERIPHERAL_CATS, REPAIR_GROUPS, RETURN_LABELS, repairGroupOf, type Cat, type HolderType, type RepairGroup } from '@/lib/config';
import { isLongRepair, isLowStock, yearBuckets } from '@/lib/dashboard';
import { repairCatLabel, type Row } from '@/lib/inventory';
import { qs } from '@/lib/page';
import { uptimeText, type ServerInfo, type Usage } from '@/lib/server-info';
import { daysBetween, fmtDate, num, str, tanggalId, thisYear, today } from '@/lib/util';
import { STATE, backupState, fmt } from './server-status';

/** Banyak baris yang diambil untuk tabel di Dashboard. */
export const REPAIR_ROWS = 8;
export const MOVEMENT_ROWS = 6;

type Stats = {
  cats: Record<string, Record<string, number>>;
  without: Record<HolderType, number>;
  teachers: number;
  students: number;
};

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

function ServerPanel({ info, admin }: { info: ServerInfo; admin: boolean }) {
  const b = info.backup;
  const [bText, bClass] = backupState(b);
  const down = info.services.filter((x) => x.state !== 'running' && x.state !== 'active' && !x.optional);
  const d = b.drive;
  // Rincian dibuka sendiri bila ada yang perlu dicek.
  const trouble = down.length > 0 || bClass === 'text-bg-danger' || bClass === 'text-bg-warning';
  const disk = info.disks[0];
  return (
    <details className="ip-dash-server" open={trouble}>
      <summary>
        <strong className={trouble ? 'is-danger' : ''}>
          {down.length ? `${down.length} layanan server perlu dicek` : trouble ? 'Backup perlu dicek' : 'Server normal'}
        </strong>
        <span>Backup terakhir {b.lastDaily ? fmt.format(b.lastDaily.time) : 'belum ada'}</span>
        {disk ? <span>Disk terpakai {disk.pct}%</span> : null}
        <span className="ip-dash-toggle">Rincian</span>
      </summary>
      <p className="ip-dash-meta">{info.hostname} · {info.os} · hidup {uptimeText(info.uptime)} · ITinv v{APP_VERSION}</p>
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
    </details>
  );
}

function Head({ id, title, children }: { id: string; title: string; children?: React.ReactNode }) {
  return <div className="ip-dash-head"><h2 id={id}>{title}</h2>{children}</div>;
}

/** Unit yang masih dimiliki (tanpa yang sudah dihapuskan). */
const owned = (n: Record<string, number>) => n.total - n.disposed;

function Stock({ stats }: { stats: Stats }) {
  return (
    <section aria-labelledby="dash-stock">
      <Head id="dash-stock" title="Stok perangkat" />
      <table className="ip-dash-table ip-dash-stock">
        <thead><tr>
          <th scope="col">Perangkat</th><th scope="col">Jumlah unit</th><th scope="col">Dipinjam</th><th scope="col">Perbaikan</th>
          <th scope="col">Rusak / hilang</th><th scope="col">Siap dipinjamkan</th>
        </tr></thead>
        <tbody>
          {ASSIGN_CATS.map((cat) => {
            const c = CATEGORIES[cat];
            const n = stats.cats[cat];
            const cell = (label: string, v: number, href: string, low = false) => (
              <td data-l={label}><a className={'ip-dash-fig' + (low ? ' is-mark' : v ? '' : ' is-zero')} href={href}>{num(v)}</a></td>
            );
            return (
              <tr key={cat}>
                <th scope="row">{c.label}</th>
                {cell('Jumlah unit', owned(n), c.url)}
                {cell('Dipinjam', n.assigned, c.url + '?status=assigned')}
                {cell('Perbaikan', n.repair, REPAIR_GROUPS[repairGroupOf(cat)][2])}
                {cell('Rusak / hilang', n.problem, c.url + '?status=problem')}
                {cell('Siap dipinjamkan', n.available, c.url + '?status=available', isLowStock(n.available, owned(n)))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Repairs({ rows, counts }: { rows: Row[]; counts: Record<RepairGroup, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <section aria-labelledby="dash-repair">
      <Head id="dash-repair" title={total ? num(total) + ' perbaikan belum selesai' : 'Tidak ada perbaikan berjalan'}>
        <span className="ip-dash-links">
          {(Object.keys(REPAIR_GROUPS) as RepairGroup[]).filter((k) => counts[k]).map((k) => (
            <a key={k} href={REPAIR_GROUPS[k][2]}>{REPAIR_GROUPS[k][0]} {num(counts[k])}</a>
          ))}
        </span>
      </Head>
      {rows.length ? (
        <table className="ip-dash-table ip-dash-repairs">
          <thead><tr><th scope="col">No FPP</th><th scope="col">Barang</th><th scope="col">Keluhan</th><th scope="col">Lama</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const days = Math.max(0, daysBetween(r.request_date, today()));
              const who = [r.holder_name, r.holder_name ? r.holder_level : ''].filter(Boolean).join(', ');
              return (
                <tr key={r.id}>
                  <th scope="row"><a href={REPAIR_GROUPS[repairGroupOf(r.category)][2] + qs({ q: r.fpp_no })}>{r.fpp_no}</a></th>
                  <td>{r.item_label}<small>{who || str(r.room) || repairCatLabel(r.category)}</small></td>
                  <td><span className="ip-dash-clamp">{r.description}</span></td>
                  <td><span className={isLongRepair(days) ? 'ip-dash-mark' : 'text-nowrap'}>{days ? days + ' hari' : 'Hari ini'}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <p className="ip-dash-empty">Semua barang yang diajukan sudah selesai diperbaiki.</p>}
      {total > rows.length ? <p className="ip-dash-note">{num(total - rows.length)} perbaikan lain ada di menu Perbaikan.</p> : null}
    </section>
  );
}

function Movements({ rows }: { rows: Row[] }) {
  return (
    <section aria-labelledby="dash-move">
      <Head id="dash-move" title="Serah terima terbaru">
        <span className="ip-dash-links">
          {ASSIGN_CATS.map((k) => <a key={k} href={CATEGORIES[k].assign_url + '?tab=all'}>Riwayat {CATEGORIES[k].label}</a>)}
        </span>
      </Head>
      {rows.length ? (
        <table className="ip-dash-table ip-dash-moves">
          <thead><tr><th scope="col">Barang</th><th scope="col">Pemegang</th><th scope="col">Catatan</th><th scope="col">Tanggal</th></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id + a.event}>
                <th scope="row"><a href={CATEGORIES[a.category as Cat].track_url + '?item=' + a.item_id}>{a.label}</a></th>
                <td>{a.holder_name}{a.level ? <small>{a.level}</small> : a.grade ? <small>Kelas {a.grade}</small> : null}</td>
                <td>{a.event === 'out' ? 'Dipinjamkan' : RETURN_LABELS[a.return_status] ?? 'Kembali'}</td>
                <td className="text-nowrap">{fmtDate(a.event_date)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="ip-dash-empty">Belum ada serah terima. Mulai dari tombol Pinjamkan di atas.</p>}
    </section>
  );
}

function LaptopYears({ rows }: { rows: { year: number | null; n: number }[] }) {
  const { bars, oldTotal, oldYears } = yearBuckets(rows, thisYear());
  const max = Math.max(1, ...bars.map((b) => b.n));
  const url = CATEGORIES.laptop.url;
  return (
    <section aria-labelledby="dash-year">
      <Head id="dash-year" title="Tahun laptop" />
      {rows.length ? (
        <ul className="ip-dash-years">
          {bars.map((b) => {
            const body = (
              <>
                <span>{b.label}</span>
                <span className="ip-dash-bar" aria-hidden="true"><span className={b.old ? 'is-old' : b.label === 'Belum diisi' ? 'is-unknown' : ''} style={{ width: (b.n / max) * 100 + '%' }} /></span>
                <strong>{num(b.n)}</strong>
              </>
            );
            return <li key={b.label}>{b.year && b.n ? <a href={url + '?year=' + b.year}>{body}</a> : <div>{body}</div>}</li>;
          })}
        </ul>
      ) : <p className="ip-dash-empty">Belum ada data laptop.</p>}
      {oldTotal ? (
        <p className="ip-dash-note">
          {num(oldTotal)} laptop berumur empat tahun atau lebih:{' '}
          {oldYears.map((y, i) => <span key={y.year}>{i ? ', ' : ''}<a href={url + '?year=' + y.year}>{y.year}</a> ({num(y.n)})</span>)}.
        </p>
      ) : null}
    </section>
  );
}

function Peripherals({ stats }: { stats: Stats }) {
  const cats = PERIPHERAL_CATS.filter((k) => owned(stats.cats[k]) > 0);
  return (
    <section aria-labelledby="dash-periph">
      <Head id="dash-periph" title="Periferal" />
      {cats.length ? (
        <table className="ip-dash-table ip-dash-count">
          <thead><tr><th scope="col">Jenis</th><th scope="col">Unit</th><th scope="col">Perbaikan</th></tr></thead>
          <tbody>
            {cats.map((k) => (
              <tr key={k}>
                <th scope="row"><a href={CATEGORIES[k].url}>{CATEGORIES[k].label}</a></th>
                <td>{num(owned(stats.cats[k]))}</td><td>{num(stats.cats[k].repair)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="ip-dash-empty">Belum ada data periferal.</p>}
    </section>
  );
}

function People({ stats }: { stats: Stats }) {
  const n: Record<HolderType, number> = { teacher: stats.teachers, student: stats.students };
  return (
    <section aria-labelledby="dash-people">
      <Head id="dash-people" title="Pengguna aktif" />
      <table className="ip-dash-table ip-dash-count">
        <thead><tr><th scope="col">Kelompok</th><th scope="col">Orang</th><th scope="col">Tanpa perangkat</th></tr></thead>
        <tbody>
          {(Object.keys(HOLDERS) as HolderType[]).map((t) => (
            <tr key={t}>
              <th scope="row"><a href={HOLDERS[t].url + '?status=active'}>{HOLDERS[t].label}</a></th>
              <td>{num(n[t])}</td>
              <td>{stats.without[t] ? <a href={HOLDERS[t].url + '?status=active&holding=0'}>{num(stats.without[t])}</a> : '0'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ModernDashboard({ server, admin, stats, repairCounts, repairs, movements, years }: {
  server: ServerInfo; admin: boolean; stats: Stats; repairCounts: Record<RepairGroup, number>; repairs: Row[]; movements: Row[];
  years: { year: number | null; n: number }[];
}) {
  return (
    <div className="ip-dash">
      <div className="ip-dash-top">
        <p>{tanggalId(today())}</p>
        <div>
          <a className="btn btn-primary" href={CATEGORIES.laptop.assign_url + '?give=1'}>Pinjamkan laptop</a>
          <a className="btn btn-outline-primary" href={CATEGORIES.chromebook.assign_url + '?give=1'}>Pinjamkan Chromebook</a>
        </div>
      </div>
      <Stock stats={stats} />
      <div className="ip-dash-cols">
        <div className="ip-dash-col"><Repairs rows={repairs} counts={repairCounts} /><Movements rows={movements} /></div>
        <div className="ip-dash-col"><LaptopYears rows={years} /><Peripherals stats={stats} /><People stats={stats} /></div>
      </div>
      <ServerPanel info={server} admin={admin} />
    </div>
  );
}
