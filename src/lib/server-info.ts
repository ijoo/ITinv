// Info server untuk Dashboard: RAM, storage, status layanan (systemd), dan status backup.
// Semua pembacaan bersifat "best effort": bila satu sumber gagal, bagian itu kosong, Dashboard tetap tampil.
import { execFile } from 'node:child_process';
import { readFileSync, statSync, statfsSync } from 'node:fs';
import { isIP } from 'node:net';
import os from 'node:os';
import tls from 'node:tls';
import { promisify } from 'node:util';
import { backupDir, listBackups, type BackupFile } from '@/lib/backup';
import { driveState, type DriveState } from '@/lib/drive';
import { value } from '@/lib/db';
import { proxyMode } from '@/lib/ssl';

const run = promisify(execFile);

export type Usage = { label: string; total: number; used: number; pct: number };
export type ServiceState = 'running' | 'off' | 'failed' | 'missing' | 'active' | 'expiring' | 'expired';
/** detail: ISO waktu mulai (running) atau keterangan; until: masa berlaku sertifikat (ISO). */
/** optional: boleh mati tanpa peringatan (mis. perpanjangan SSL saat situs belum memakai HTTPS). */
export type Service = { label: string; unit: string; state: ServiceState; detail: string; until?: string; optional?: boolean };
export type ServerInfo = {
  hostname: string;
  os: string;
  uptime: number;
  load: number[];
  cpus: number;
  cpuModel: string;
  cpuPct: number | null; // pemakaian CPU semua core, diukur ±0,5 detik
  ram: Usage | null;
  swap: Usage | null;
  disks: Usage[];
  appRss: number;
  dbSize: number | null;
  services: Service[];
  backup: {
    lastDaily: BackupFile | null;
    count: number;
    totalSize: number;
    nextRun: Date | null;
    lastRun: Date | null;
    lastResult: string; // "success" / "exit-code" / ... dari systemd, '' bila tidak diketahui
    drive: DriveState;
  };
};

function usage(label: string, total: number, used: number): Usage {
  return { label, total, used, pct: total > 0 ? Math.round((used / total) * 100) : 0 };
}

type CpuTick = { idle: number; total: number };
function cpuTick(): CpuTick | null {
  const f = readText('/proc/stat').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  if (f.length < 4) return null;
  return { idle: f[3] + (f[4] || 0), total: f.reduce((a, b) => a + b, 0) }; // idle + iowait
}

/** Pemakaian CPU total (%) dari dua cuplikan /proc/stat berjarak `ms`. */
async function cpuUsage(ms = 500): Promise<number | null> {
  const a = cpuTick();
  await new Promise((r) => setTimeout(r, ms));
  const b = cpuTick();
  return a && b && b.total > a.total
    ? Math.max(0, Math.min(100, Math.round((1 - (b.idle - a.idle) / (b.total - a.total)) * 100))) : null;
}

/** Sertifikat SSL yang benar-benar dipakai nginx (dibaca lewat koneksi TLS ke port 443), bila APP_URL https. */
function sslCert(): Promise<Service | null> {
  let host = '';
  try {
    const u = new URL(process.env.APP_URL || '');
    if (u.protocol !== 'https:') return Promise.resolve(null);
    host = u.hostname;
  } catch {
    return Promise.resolve(null);
  }
  const base = { label: 'Sertifikat SSL', unit: host };
  const proxy = proxyMode();
  return new Promise((resolve) => {
    // Lewat reverse proxy: sertifikat ada di proxy; bila alamat publik tidak terjangkau dari sini, jangan dianggap gagal.
    const done = (v: Service) => { sock.destroy(); resolve(proxy && v.state === 'failed' ? null : v); };
    const sock = tls.connect({ host: proxy ? host : '127.0.0.1', port: 443, servername: isIP(host) ? undefined : host, rejectUnauthorized: false, timeout: 3000 }, () => {
      const c = sock.getPeerCertificate();
      const from = Date.parse(c?.valid_from ?? ''), to = Date.parse(c?.valid_to ?? '');
      if (!to) return done({ ...base, state: 'failed', detail: 'tidak terbaca' });
      const left = to - Date.now();
      const state: ServiceState = left <= 0 ? 'expired' : from && left < (to - from) / 6 ? 'expiring' : 'active';
      done({ ...base, state, detail: '', until: new Date(to).toISOString() });
    });
    sock.on('timeout', () => done({ ...base, state: 'failed', detail: 'port 443 tidak merespons' }));
    sock.on('error', (e) => done({ ...base, state: 'failed', detail: e.message }));
  });
}

function memInfo(): { ram: Usage | null; swap: Usage | null } {
  try {
    const m: Record<string, number> = {};
    for (const line of readFileSync('/proc/meminfo', 'utf8').split('\n')) {
      const r = /^(\w+):\s+(\d+)/.exec(line);
      if (r) m[r[1]] = Number(r[2]) * 1024;
    }
    const ram = usage('RAM', m.MemTotal, m.MemTotal - (m.MemAvailable ?? m.MemFree));
    const swap = m.SwapTotal ? usage('Swap', m.SwapTotal, m.SwapTotal - m.SwapFree) : null;
    return { ram, swap };
  } catch {
    const t = os.totalmem();
    return { ram: usage('RAM', t, t - os.freemem()), swap: null };
  }
}

function disks(): Usage[] {
  const out: Usage[] = [];
  const seen = new Set<number>();
  for (const [label, path] of [['Disk sistem (/)', '/'], ['Folder backup', backupDir()], ['Data PostgreSQL', '/var/lib/postgresql']]) {
    try {
      const dev = statSync(/* turbopackIgnore: true */ path).dev;
      if (seen.has(dev)) continue;
      seen.add(dev);
      const s = statfsSync(/* turbopackIgnore: true */ path);
      const total = s.blocks * s.bsize;
      out.push(usage(label, total, total - s.bavail * s.bsize));
    } catch { /* path tidak ada / tidak bisa dibaca */ }
  }
  return out;
}

function readText(path: string): string {
  try { return readFileSync(/* turbopackIgnore: true */ path, 'utf8'); } catch { return ''; }
}

function osName(): string {
  try {
    const r = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(readFileSync('/etc/os-release', 'utf8'));
    if (r) return r[1];
  } catch { /* abaikan */ }
  return `${os.type()} ${os.release()}`;
}

/** `systemctl show` untuk beberapa unit sekaligus → Map unit → properti. */
async function systemdShow(units: string[], props: string[]): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  try {
    const { stdout } = await run('systemctl', ['show', '--timestamp=unix', ...units, '-p', ['Id', ...props].join(',')], { timeout: 4000 });
    for (const block of stdout.split(/\n\s*\n/)) {
      const rec: Record<string, string> = {};
      for (const line of block.split('\n')) {
        const i = line.indexOf('=');
        if (i > 0) rec[line.slice(0, i)] = line.slice(i + 1);
      }
      if (rec.Id) out.set(rec.Id, rec);
    }
  } catch { /* systemctl tidak tersedia (mis. dev di container) */ }
  return out;
}

/** Jadwal timer backup: {next, last} dari `systemctl list-timers --output=json` (mikrodetik). */
async function backupTimer(): Promise<{ next: Date | null; last: Date | null }> {
  try {
    const { stdout } = await run('systemctl', ['list-timers', '--all', '--output=json', 'itinv-backup.timer'], { timeout: 4000 });
    const t = (JSON.parse(stdout) as { unit: string; next: number | null; last: number | null }[]).find((x) => x.unit === 'itinv-backup.timer');
    const d = (us: number | null | undefined) => (us ? new Date(us / 1000) : null);
    return { next: d(t?.next), last: d(t?.last) };
  } catch {
    return { next: null, last: null };
  }
}

async function postgresUnit(): Promise<string> {
  try {
    const { stdout } = await run('systemctl', ['list-units', '--type=service', '--all', '--plain', '--no-legend', 'postgresql@*'], { timeout: 4000 });
    const unit = stdout.trim().split('\n')[0]?.split(/\s+/)[0];
    if (unit) return unit;
  } catch { /* abaikan */ }
  return 'postgresql.service';
}

function unixTime(ts: string | undefined): string {
  const r = /^@(\d+)/.exec(ts ?? ''); // --timestamp=unix → "@1734365306"
  return r && r[1] !== '0' ? new Date(Number(r[1]) * 1000).toISOString() : '';
}

export async function serverInfo(): Promise<ServerInfo> {
  const pgUnit = await postgresUnit();
  const wanted: [string, string][] = [
    ['Aplikasi ITinv', 'itinv.service'],
    ['Web server (nginx)', 'nginx.service'],
    ['Database (PostgreSQL)', pgUnit],
    ['Jadwal backup harian', 'itinv-backup.timer'],
    ['Perpanjang SSL otomatis', 'itinv-certbot.timer'],
    ['Firewall (ufw)', 'ufw.service'],
  ];
  const props = ['LoadState', 'ActiveState', 'SubState', 'ActiveEnterTimestamp', 'Result'];
  const [show, timer, cpuPct, dbSize, ssl] = await Promise.all([
    systemdShow([...wanted.map((w) => w[1]), 'itinv-backup.service'], props),
    backupTimer(),
    cpuUsage(),
    value<string>('SELECT pg_database_size(current_database())::text').then((v) => (v === null ? null : Number(v))).catch(() => null),
    sslCert(),
  ]);

  const services: Service[] = [];
  for (const [label, unit] of wanted) {
    const p = show.get(unit);
    if (!p) {
      // Tanpa systemd: aplikasi & database jelas jalan bila halaman ini tampil dan query berhasil.
      if (unit === 'itinv.service') services.push({ label, unit, state: 'running', detail: '' });
      else if (unit === pgUnit) services.push({ label, unit, state: dbSize !== null ? 'running' : 'failed', detail: '' });
      continue;
    }
    if (unit === 'ufw.service' && p.LoadState !== 'not-found') {
      // ufw.service berstatus "inactive" walau firewall aktif; status sebenarnya ada di ufw.conf (ufw status butuh root).
      const on = /^ENABLED=yes/m.test(readText('/etc/ufw/ufw.conf'));
      services.push({ label, unit, state: on ? 'running' : 'off', detail: on ? '' : 'firewall tidak aktif' });
      continue;
    }
    if (p.LoadState === 'not-found') {
      if (unit === 'itinv-certbot.timer') continue; // versi lama, belum dipasang
      services.push({ label, unit, state: 'missing', detail: 'tidak terpasang' });
      continue;
    }
    const state: ServiceState = p.ActiveState === 'active' ? 'running' : p.ActiveState === 'failed' ? 'failed' : 'off';
    if (unit === 'itinv-certbot.timer' && state === 'off' && (proxyMode() || !(process.env.APP_URL || '').startsWith('https://'))) {
      services.push({ label, unit, state, detail: proxyMode() ? 'tidak dipakai (HTTPS di reverse proxy)' : 'tidak dipakai (situs belum HTTPS)', optional: true });
      continue;
    }
    services.push({ label, unit, state, detail: state === 'running' ? unixTime(p.ActiveEnterTimestamp) : p.SubState || p.ActiveState });
  }

  if (ssl) services.push(ssl);

  const files = listBackups();
  const svc = show.get('itinv-backup.service');
  const { ram, swap } = memInfo();
  return {
    hostname: os.hostname(),
    os: osName(),
    uptime: os.uptime(),
    load: os.loadavg(),
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model.replace(/\s+/g, ' ').trim() ?? '',
    cpuPct,
    ram,
    swap,
    disks: disks(),
    appRss: process.memoryUsage().rss,
    dbSize,
    services,
    backup: {
      lastDaily: files.find((f) => f.kind === '' && !f.name.includes('-manual')) ?? null,
      count: files.length,
      totalSize: files.reduce((n, f) => n + f.size, 0),
      nextRun: timer.next,
      lastRun: timer.last,
      lastResult: svc?.Result ?? '',
      drive: await driveState(),
    },
  };
}

export function uptimeText(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d} hari ${h} jam` : h ? `${h} jam ${m} menit` : `${m} menit`;
}
