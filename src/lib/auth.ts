// Login: PIN (superadmin, akses penuh) atau email sekolah lewat Google (admin atau viewer, lihat ROLES di config.ts).
// Sesi disimpan di tabel sessions; cookie hanya berisi token acak. Berhenti setelah 30 menit tidak aktif.
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { exec, one, value } from './db';
import { setting, settingSet } from './settings';
import { PIN_ONLY_PAGES, VIEWER_PAGES, type Role } from './config';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

export const SESSION_COOKIE = 'itinv_session';
export const FLASH_COOKIE = 'itinv_flash';
export const REOPEN_COOKIE = 'itinv_reopen';
const IDLE_SECONDS = 1800;
const PIN_MAX_FAILURES = 5;
const PIN_LOCK_SECONDS = 900;

export interface Session {
  id: string;
  kind: 'pin' | 'staff';
  role: Role;
  email: string | null;
  csrf: string;
}

export const PIN_ACTOR = 'Superadmin (PIN)';
export const VIEWER_DENIED = 'Akun viewer hanya bisa melihat dan mencari Data Laptop dan Data Chromebook.';
export const PIN_DENIED = 'Halaman itu hanya bisa dibuka superadmin (login PIN).';

export function secureCookies(): boolean {
  return (process.env.APP_URL || '').startsWith('https://');
}

export function appUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function secret(): string {
  const s = process.env.AUTH_SECRET || '';
  if (s.length < 16 && process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET belum diatur.');
  }
  return s || 'dev-secret-itinv';
}

export function sign(data: string): string {
  return data + '.' + createHmac('sha256', secret()).update(data).digest('base64url');
}

export function unsign(signed: string | undefined): string | null {
  if (!signed) return null;
  const i = signed.lastIndexOf('.');
  if (i < 0) return null;
  const data = signed.slice(0, i);
  const expect = Buffer.from(sign(data));
  const got = Buffer.from(signed);
  return expect.length === got.length && timingSafeEqual(expect, got) ? data : null;
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---------------------------------------------------------------- PIN

export function pinValidFormat(pin: string): boolean {
  return /^\d{6}$/.test(pin);
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pin, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', 32768, 8, 1, b64url(salt), b64url(hash)].join('$');
}

async function verifyHash(pin: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split('$');
  if (algo !== 'scrypt') return false;
  const expect = Buffer.from(hash, 'base64url');
  const got = await scrypt(pin, Buffer.from(salt, 'base64url'), expect.length, { N: +n, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(expect, got);
}

export async function pinIsSet(): Promise<boolean> {
  return (await setting('admin_pin')) !== null;
}

export async function pinSet(pin: string): Promise<void> {
  await settingSet('admin_pin', await hashPin(pin));
}

export async function pinMatches(pin: string): Promise<boolean> {
  const stored = await setting('admin_pin');
  return stored !== null && pinValidFormat(pin) && verifyHash(pin, stored);
}

// Rentang resmi https://www.cloudflare.com/ips/ (sama dengan versi PHP).
const CLOUDFLARE_RANGES = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32',
  '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];

function ipBytes(ip: string): number[] | null {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const parts = ip.split('.').map(Number);
    return parts.every((x) => x >= 0 && x <= 255) ? parts : null;
  }
  if (!ip.includes(':')) return null;
  const [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  if (tail === undefined && h.length !== 8) return null;
  const groups = [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    const v = parseInt(g || '0', 16);
    if (!Number.isFinite(v) || v < 0 || v > 0xffff) return null;
    out.push(v >> 8, v & 0xff);
  }
  return out;
}

export function ipInCidr(ip: string, cidr: string): boolean {
  const [subnet, bitsText] = cidr.split('/');
  const a = ipBytes(ip);
  const b = ipBytes(subnet);
  if (!a || !b || a.length !== b.length) return false;
  let bits = Number(bitsText);
  for (let i = 0; i < a.length && bits > 0; i++, bits -= 8) {
    const mask = bits >= 8 ? 0xff : (0xff << (8 - bits)) & 0xff;
    if ((a[i] & mask) !== (b[i] & mask)) return false;
  }
  return true;
}

/** IP pengunjung. nginx mengirim X-Real-IP; header Cloudflare hanya dipercaya bila koneksi datang dari Cloudflare. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const remote = (h.get('x-real-ip') || '127.0.0.1').trim();
  const forwarded = (h.get('cf-connecting-ip') || '').trim();
  if (forwarded && ipBytes(forwarded) && CLOUDFLARE_RANGES.some((r) => ipInCidr(remote, r))) {
    return forwarded;
  }
  return remote;
}

/**
 * Kembalikan null bila PIN benar, atau pesan kesalahan. Percobaan dicatat dan dihitung dalam satu perintah SQL sebelum
 * PIN dicek, jadi permintaan yang datang bersamaan pun tidak bisa melewati PIN_MAX_FAILURES.
 */
export async function checkPinLogin(pin: string): Promise<string | null> {
  const ip = await clientIp();
  const t = Math.floor(Date.now() / 1000);
  const row = (await one<{ failures: number; window_start: number }>(
    `INSERT INTO login_attempts (ip, failures, window_start) VALUES (?, 1, ?)
     ON CONFLICT (ip) DO UPDATE SET
       failures = CASE WHEN login_attempts.window_start + ? <= ? THEN 1 ELSE login_attempts.failures + 1 END,
       window_start = CASE WHEN login_attempts.window_start + ? <= ? THEN ? ELSE login_attempts.window_start END
     RETURNING failures, window_start`,
    [ip, t, PIN_LOCK_SECONDS, t, PIN_LOCK_SECONDS, t, t],
  ))!;
  if (row.failures > PIN_MAX_FAILURES) {
    const left = Number(row.window_start) + PIN_LOCK_SECONDS - t;
    return 'Terlalu banyak percobaan. Coba lagi dalam ' + Math.max(1, Math.ceil(left / 60)) + ' menit.';
  }
  if (!(await pinMatches(pin))) return 'PIN salah.';
  await exec('DELETE FROM login_attempts WHERE ip = ?', [ip]);
  return null;
}

// ---------------------------------------------------------------- sesi

export async function createSession(kind: 'pin' | 'staff', email: string | null = null): Promise<void> {
  const jar = await cookies();
  const old = jar.get(SESSION_COOKIE)?.value;
  if (old) await exec('DELETE FROM sessions WHERE id = ?', [sha256(old)]);
  const token = b64url(randomBytes(32));
  await exec('INSERT INTO sessions (id, kind, email, csrf) VALUES (?, ?, ?, ?)', [sha256(token), kind, email, b64url(randomBytes(24))]);
  await exec("DELETE FROM sessions WHERE last_seen < now() - interval '1 day'");
  jar.set(SESSION_COOKIE, token, { httpOnly: true, secure: secureCookies(), sameSite: 'lax', path: '/' });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await exec('DELETE FROM sessions WHERE id = ?', [sha256(token)]);
  jar.delete(SESSION_COOKIE);
}

/** Sesi aktif, atau null. Email Google dicek ulang ke daftar Admin & Viewer (beserta perannya), jadi penghapusan dan perubahan peran langsung berlaku. */
export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await one<Session & { idle: number }>(
    'SELECT id, kind, email::text AS email, csrf, EXTRACT(EPOCH FROM now() - last_seen)::int AS idle FROM sessions WHERE id = ?',
    [sha256(token)],
  );
  if (!row) return null;
  if (row.idle > IDLE_SECONDS) {
    await exec('DELETE FROM sessions WHERE id = ?', [row.id]);
    return null;
  }
  let role: Role = 'superadmin';
  if (row.kind === 'staff') {
    // Peran dibaca ulang setiap permintaan: perubahan peran atau penghapusan email langsung berlaku.
    const r = await value<string>('SELECT role FROM assistants WHERE email = ?', [row.email]);
    if (r === null) {
      await exec('DELETE FROM sessions WHERE id = ?', [row.id]);
      return null;
    }
    role = r === 'viewer' ? 'viewer' : 'admin';
  }
  if (row.idle > 30) await exec('UPDATE sessions SET last_seen = now() WHERE id = ?', [row.id]);
  return { id: row.id, kind: row.kind, role, email: row.email, csrf: row.csrf };
}

/** Pasang di awal halaman admin. */
export async function requireStaff(path?: string): Promise<Session> {
  const s = await getSession();
  if (!s) redirect('/admin/login');
  // Halaman (Server Component) tidak bisa menyetel cookie pesan, jadi pengalihan lewat /denied (route handler).
  if (s.role === 'viewer' && !(path && VIEWER_PAGES.includes(path))) {
    redirect(path === '/admin' ? VIEWER_PAGES[0] : '/denied?why=viewer');
  }
  if (path && s.kind !== 'pin' && PIN_ONLY_PAGES.includes(path)) redirect('/denied?why=pin');
  return s;
}

/** Nama pelaku untuk kolom "dicatat oleh". */
export function actorOf(s: Session | null): string {
  if (!s) return '';
  return s.kind === 'pin' ? PIN_ACTOR : s.email || '';
}

// ---------------------------------------------------------------- pesan sekali tampil

/** Pesan untuk halaman berikutnya (dibaca lalu dihapus oleh ipeka.js). Hanya bisa dipanggil di route handler. */
export async function setFlash(message: string, type = 'success'): Promise<void> {
  (await cookies()).set(FLASH_COOKIE, encodeURIComponent(JSON.stringify([message, type])), { path: '/', sameSite: 'lax', secure: secureCookies(), maxAge: 60 });
}

export async function readFlash(): Promise<[string, string] | null> {
  const raw = (await cookies()).get(FLASH_COOKIE)?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(decodeURIComponent(raw));
    return Array.isArray(v) && typeof v[0] === 'string' ? [v[0], String(v[1] || 'success')] : null;
  } catch {
    return null;
  }
}

/** Isian form yang gagal disimpan, untuk membuka modal lagi di halaman berikutnya. */
export async function setReopen(data: unknown): Promise<void> {
  (await cookies()).set(REOPEN_COOKIE, encodeURIComponent(JSON.stringify(data)), { path: '/', sameSite: 'lax', secure: secureCookies(), maxAge: 60 });
}

export async function readReopen<T = any>(): Promise<T | null> {
  const raw = (await cookies()).get(REOPEN_COOKIE)?.value;
  if (!raw) return null;
  try {
    return JSON.parse(decodeURIComponent(raw)) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- admin email (Google)

export async function googleConfig(): Promise<{ client_id: string; client_secret: string; domains: string[] }> {
  const [id, sec, dom] = await Promise.all([setting('google_client_id'), setting('google_client_secret'), setting('google_domains')]);
  return {
    client_id: id ?? '',
    client_secret: sec ?? '',
    domains: (dom ?? '').split(',').map((d) => d.trim().replace(/^@+/, '').toLowerCase()).filter(Boolean),
  };
}

export async function googleReady(): Promise<boolean> {
  const c = await googleConfig();
  return c.client_id !== '' && c.client_secret !== '' && c.domains.length > 0;
}

export function googleRedirectUri(): string {
  return appUrl() + '/auth/callback';
}
