// Info server untuk Dashboard: RAM, storage, status layanan (systemd), dan status backup.
// Semua pembacaan bersifat "best effort": bila satu sumber gagal, bagian itu kosong, Dashboard tetap tampil.
import { execFile } from 'node:child_process';
import { readFileSync, statSync, statfsSync } from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import { backupDir, listBackups, type BackupFile } from '@/lib/backup';
import { driveState, type DriveState } from '@/lib/drive';
import { value } from '@/lib/db';

const run = promisify(execFile);

export type Usage = { label: string; total: number; used: number; pct: number };
export type NetIf = { name: string; ip: string; rxRate: number; txRate: number; rxTotal: number; txTotal: number };
export type ServiceState = 'running' | 'off' | 'failed' | 'missing';
export type Service = { label: string; unit: string; state: ServiceState; detail: string };
export type ServerInfo = {
  hostname: string;
  os: string;
  uptime: number;
  load: number[];
  cpus: number;
  cpuModel: string;
  cpuPct: number | null; // pemakaian CPU semua core, diukur ±0,5 detik
  net: NetIf[];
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
type NetTick = Map<string, { rx: number; tx: number }>;

function cpuTick(): CpuTick | null {
  const f = readText('/proc/stat').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  if (f.length < 4) return null;
  return { idle: f[3] + (f[4] || 0), total: f.reduce((a, b) => a + b, 0) }; // idle + iowait
}

/** Byte diterima / dikirim per antarmuka fisik dari /proc/net/dev (tanpa lo, docker, veth, bridge). */
function netTick(): NetTick {
  const out: NetTick = new Map();
  for (const line of readText('/proc/net/dev').split('\n').slice(2)) {
    const m = /^\s*([^:]+):\s*(.*)$/.exec(line);
    if (!m || /^(lo|docker|veth|br-|virbr|tun|tap)/.test(m[1])) continue;
    const f = m[2].trim().split(/\s+/).map(Number);
    out.set(m[1], { rx: f[0], tx: f[8] });
  }
  return out;
}

function ipv4(name: string): string {
  return os.networkInterfaces()[name]?.find((a) => a.family === 'IPv4' && !a.internal)?.address ?? '';
}

/** Dua cuplikan /proc/stat dan /proc/net/dev berjarak `ms`: pemakaian CPU (%) dan laju jaringan (byte/detik). */
async function sample(ms = 500): Promise<{ cpuPct: number | null; net: NetIf[] }> {
  const c1 = cpuTick(), n1 = netTick(), t1 = performance.now();
  await new Promise((r) => setTimeout(r, ms));
  const c2 = cpuTick(), n2 = netTick(), sec = (performance.now() - t1) / 1000;
  const cpuPct = c1 && c2 && c2.total > c1.total
    ? Math.max(0, Math.min(100, Math.round((1 - (c2.idle - c1.idle) / (c2.total - c1.total)) * 100))) : null;
  const net: NetIf[] = [];
  for (const [name, b] of n2) {
    const a = n1.get(name);
    net.push({
      name, ip: ipv4(name), rxTotal: b.rx, txTotal: b.tx,
      rxRate: a ? Math.max(0, (b.rx - a.rx) / sec) : 0, txRate: a ? Math.max(0, (b.tx - a.tx) / sec) : 0,
    });
  }
  // Antarmuka dengan lalu lintas terbanyak lebih dulu; yang belum pernah dipakai disembunyikan.
  return { cpuPct, net: net.filter((x) => x.rxTotal + x.txTotal > 0).sort((x, y) => y.rxTotal + y.txTotal - (x.rxTotal + x.txTotal)) };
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
      const dev = statSync(path).dev;
      if (seen.has(dev)) continue;
      seen.add(dev);
      const s = statfsSync(path);
      const total = s.blocks * s.bsize;
      out.push(usage(label, total, total - s.bavail * s.bsize));
    } catch { /* path tidak ada / tidak bisa dibaca */ }
  }
  return out;
}

function readText(path: string): string {
  try { return readFileSync(path, 'utf8'); } catch { return ''; }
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
    ['Perpanjang SSL otomatis', 'certbot.timer'],
    ['Firewall (ufw)', 'ufw.service'],
  ];
  const props = ['LoadState', 'ActiveState', 'SubState', 'ActiveEnterTimestamp', 'Result'];
  const [show, timer, { cpuPct, net }, dbSize] = await Promise.all([
    systemdShow([...wanted.map((w) => w[1]), 'itinv-backup.service'], props),
    backupTimer(),
    sample(),
    value<string>('SELECT pg_database_size(current_database())::text').then((v) => (v === null ? null : Number(v))).catch(() => null),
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
      if (unit === 'certbot.timer') continue; // belum pakai domain + SSL
      services.push({ label, unit, state: 'missing', detail: 'tidak terpasang' });
      continue;
    }
    const state: ServiceState = p.ActiveState === 'active' ? 'running' : p.ActiveState === 'failed' ? 'failed' : 'off';
    services.push({ label, unit, state, detail: state === 'running' ? unixTime(p.ActiveEnterTimestamp) : p.SubState || p.ActiveState });
  }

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
    net,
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
