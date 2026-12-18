// Alamat & SSL dari halaman Pengaturan > Identitas & SSL.
// Aplikasi (user itinv, tanpa root) tidak bisa memasang sertifikat / mengubah nginx sendiri. Permintaan ditulis ke
// SSL_DIR/ssl-request/request.json; itinv-ssl.path (systemd, root) menjalankan `itinv-domain --apply-request`,
// yang memvalidasi ulang isinya lalu menulis hasilnya ke SSL_DIR/ssl-status.json.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import tls from 'node:tls';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** HTTPS diurus reverse proxy lain (aaPanel, Cloudflare, ...): diset itinv-domain --proxy di /etc/itinv/env. */
export function proxyMode(): boolean {
  return process.env.SSL_MODE === 'proxy';
}

function sslDir(): string {
  return process.env.SSL_DIR || '/var/lib/itinv';
}

export type SslAction = 'apply' | 'renew' | 'auto_on' | 'auto_off';
export type SslJob = {
  id: string;
  action: SslAction | 'invalid';
  state: 'queued' | 'running' | 'ok' | 'error';
  message: string;
  output: string;
  at: string;
};
export type SslCert = { names: string[]; validTo: string; validFrom: string; issuer: string } | null;
export type SslInfo = {
  appUrl: string;
  https: boolean;
  host: string;
  cert: SslCert;
  certError: string;
  autoRenew: boolean | null; // null = timer belum terpasang / tidak terbaca
  nextCheck: Date | null;
  bridge: boolean; // itinv-ssl.path terpasang (bisa diatur dari web)
  proxy: boolean; // HTTPS lewat reverse proxy: sertifikat dibaca dari alamat publik, bukan dari server ini
};

export const SSL_ACTION_LABEL: Record<string, string> = {
  apply: 'Terapkan alamat & SSL',
  renew: 'Cek & perpanjang sertifikat',
  auto_on: 'Nyalakan perpanjangan otomatis',
  auto_off: 'Matikan perpanjangan otomatis',
  invalid: 'Permintaan',
};

const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
export const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function cleanDomain(v: string): string {
  return v.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '');
}
export function validDomain(v: string): boolean {
  return v.length <= 253 && DOMAIN_RE.test(v) && isIP(v) === 0;
}
export function validIpv4(v: string): boolean {
  return isIP(v) === 4;
}
export function privateIpv4(v: string): boolean {
  const [a, b] = v.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 192 && b === 168)
    || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

/** Antrekan permintaan untuk itinv-ssl.path. Satu permintaan sekaligus. */
export function sslRequest(action: SslAction, data: Record<string, unknown> = {}): string {
  const dir = join(sslDir(), 'ssl-request');
  const file = join(dir, 'request.json');
  if (existsSync(/* turbopackIgnore: true */ file)) throw new Error('Masih ada permintaan yang sedang diproses. Tunggu sebentar lalu muat ulang halaman.');
  const job = sslJob();
  if (job && (job.state === 'running' || job.state === 'queued')) throw new Error('Masih ada proses yang berjalan. Tunggu sampai selesai.');
  const id = randomUUID();
  const tmp = join(dir, `.request-${id}.tmp`);
  writeFileSync(/* turbopackIgnore: true */ tmp, JSON.stringify({ ...data, id, action }), { mode: 0o600 });
  renameSync(/* turbopackIgnore: true */ tmp, file);
  return id;
}

/** Status proses terakhir (atau yang sedang antre). */
export function sslJob(): SslJob | null {
  if (existsSync(/* turbopackIgnore: true */ join(sslDir(), 'ssl-request', 'request.json'))) {
    return { id: '', action: 'apply', state: 'queued', message: 'Menunggu diproses...', output: '', at: new Date().toISOString() };
  }
  try {
    const d = JSON.parse(readFileSync(/* turbopackIgnore: true */ join(sslDir(), 'ssl-status.json'), 'utf8'));
    return {
      id: String(d.id ?? ''),
      action: d.action in SSL_ACTION_LABEL ? d.action : 'invalid',
      state: ['running', 'ok', 'error'].includes(d.state) ? d.state : 'error',
      message: String(d.message ?? ''),
      output: String(d.output ?? ''),
      at: String(d.at ?? ''),
    };
  } catch {
    return null;
  }
}

/** Sertifikat yang benar-benar dipakai (koneksi TLS ke port 443): nginx server ini, atau alamat publik bila lewat proxy. */
export function peerCert(host: string, viaProxy = false): Promise<{ cert: SslCert; error: string }> {
  return new Promise((resolve) => {
    const sock = tls.connect({ host: viaProxy ? host : '127.0.0.1', port: 443, servername: isIP(host) ? undefined : host, rejectUnauthorized: false, timeout: 3000 }, () => {
      const c = sock.getPeerCertificate();
      sock.destroy();
      if (!c?.valid_to) return resolve({ cert: null, error: 'sertifikat tidak terbaca' });
      const names = (c.subjectaltname ?? '').split(/,\s*/).map((x) => x.replace(/^(DNS|IP Address):/, '')).filter(Boolean);
      resolve({
        cert: {
          names,
          validFrom: new Date(c.valid_from).toISOString(),
          validTo: new Date(c.valid_to).toISOString(),
          issuer: [c.issuer?.O, c.issuer?.CN].filter(Boolean).join(' '),
        },
        error: '',
      });
    });
    sock.on('timeout', () => { sock.destroy(); resolve({ cert: null, error: 'port 443 tidak merespons' }); });
    sock.on('error', (e: NodeJS.ErrnoException) => {
      sock.destroy();
      resolve({ cert: null, error: viaProxy ? 'tidak bisa dicek dari server ini' : e.code === 'ECONNREFUSED' ? 'HTTPS (port 443) belum aktif' : e.message });
    });
  });
}

async function timerState(): Promise<{ autoRenew: boolean | null; nextCheck: Date | null; bridge: boolean }> {
  let autoRenew: boolean | null = null, nextCheck: Date | null = null, bridge = false;
  try {
    const { stdout } = await run('systemctl', ['show', 'itinv-certbot.timer', 'itinv-ssl.path', '-p', 'Id,LoadState,ActiveState,UnitFileState'], { timeout: 4000 });
    for (const block of stdout.split(/\n\s*\n/)) {
      const p = Object.fromEntries(block.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
      if (p.Id === 'itinv-certbot.timer' && p.LoadState === 'loaded') autoRenew = p.ActiveState === 'active';
      if (p.Id === 'itinv-ssl.path' && p.LoadState === 'loaded') bridge = p.ActiveState === 'active';
    }
    const { stdout: t } = await run('systemctl', ['list-timers', '--all', '--output=json', 'itinv-certbot.timer'], { timeout: 4000 });
    const next = (JSON.parse(t) as { unit: string; next: number | null }[]).find((x) => x.unit === 'itinv-certbot.timer')?.next;
    if (next) nextCheck = new Date(next / 1000);
  } catch { /* systemd tidak tersedia (dev) */ }
  return { autoRenew, nextCheck, bridge };
}

export async function sslInfo(): Promise<SslInfo> {
  const appUrl = (process.env.APP_URL || '').replace(/\/+$/, '');
  let host = '', https = false;
  try {
    const u = new URL(appUrl);
    host = u.hostname;
    https = u.protocol === 'https:';
  } catch { /* APP_URL kosong */ }
  const proxy = proxyMode();
  const [peer, t] = await Promise.all([
    https ? peerCert(host, proxy) : Promise.resolve({ cert: null, error: '' }),
    timerState(),
  ]);
  return { appUrl, https, host, cert: peer.cert, certError: peer.error, ...t, proxy };
}
