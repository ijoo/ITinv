// Backup database ke Google Drive (Pengaturan > Backup & Restore). Akun Drive dihubungkan sekali lewat OAuth
// (izin drive.file: aplikasi hanya bisa melihat file yang ia buat sendiri). Refresh token disimpan di settings.
// Jadwal: mingguan / bulanan / tidak otomatis; dicek setiap malam oleh timer backup harian (POST /api/cron/drive),
// plus tombol "Backup ke Google Drive sekarang". Backup lokal harian tetap berjalan seperti biasa.
import { createHmac } from 'node:crypto';
import { createReadStream, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { dumpToTemp } from './backup';
import { googleConfig } from './auth';
import { identity, settings, settingSet } from './settings';
import { InventoryError } from './util';
import { logEvent } from './log';

const TOKEN_URL = () => process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const REVOKE_URL = () => process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';
const API = () => process.env.GOOGLE_DRIVE_API || 'https://www.googleapis.com/drive/v3';
const UPLOAD = () => process.env.GOOGLE_DRIVE_UPLOAD || 'https://www.googleapis.com/upload/drive/v3';

export const DRIVE_SCHEDULES: Record<string, string> = { off: 'Tidak otomatis (hanya tombol)', weekly: 'Mingguan', monthly: 'Bulanan' };
export const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const KEYS = ['drive_refresh_token', 'drive_email', 'drive_folder_id', 'drive_schedule', 'drive_weekday', 'drive_monthday',
  'drive_keep', 'drive_last_at', 'drive_last_ok_at', 'drive_last_status', 'drive_last_message'] as const;

export type DriveState = {
  connected: boolean;
  email: string;
  folderId: string;
  schedule: 'off' | 'weekly' | 'monthly';
  weekday: number; // 0 = Minggu
  monthday: number; // 1..28
  keep: number;
  lastAt: string;
  lastOkAt: string;
  lastStatus: '' | 'ok' | 'error';
  lastMessage: string;
};

export async function driveState(): Promise<DriveState> {
  const s = await settings([...KEYS]);
  const schedule = s.drive_schedule === 'weekly' || s.drive_schedule === 'monthly' ? s.drive_schedule : 'off';
  return {
    connected: !!s.drive_refresh_token,
    email: s.drive_email ?? '',
    folderId: s.drive_folder_id ?? '',
    schedule,
    weekday: Math.min(6, Math.max(0, Number(s.drive_weekday ?? 0) || 0)),
    monthday: Math.min(28, Math.max(1, Number(s.drive_monthday ?? 1) || 1)),
    keep: Math.min(100, Math.max(1, Number(s.drive_keep ?? 12) || 12)),
    lastAt: s.drive_last_at ?? '',
    lastOkAt: s.drive_last_ok_at ?? '',
    lastStatus: s.drive_last_status === 'ok' || s.drive_last_status === 'error' ? s.drive_last_status : '',
    lastMessage: s.drive_last_message ?? '',
  };
}

export async function driveConnect(email: string, refreshToken: string): Promise<void> {
  if (!refreshToken) throw new InventoryError('Google tidak memberi izin akses offline. Coba hubungkan lagi.');
  const old = await driveState();
  await settingSet('drive_refresh_token', refreshToken);
  await settingSet('drive_email', email);
  if (old.email && old.email !== email) await settingSet('drive_folder_id', ''); // akun lain: buat folder baru
}

export async function driveDisconnect(): Promise<void> {
  const s = await settings(['drive_refresh_token']);
  if (s.drive_refresh_token) {
    await fetch(REVOKE_URL(), {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: s.drive_refresh_token }), signal: AbortSignal.timeout(10000),
    }).catch(() => null); // token tetap dihapus di sini walau Google tidak terjangkau
  }
  for (const k of ['drive_refresh_token', 'drive_email', 'drive_folder_id', 'drive_last_status', 'drive_last_message']) await settingSet(k, '');
}

export async function driveSaveSchedule(schedule: string, weekday: number, monthday: number, keep: number): Promise<void> {
  await settingSet('drive_schedule', DRIVE_SCHEDULES[schedule] ? schedule : 'off');
  await settingSet('drive_weekday', String(Math.min(6, Math.max(0, weekday | 0))));
  await settingSet('drive_monthday', String(Math.min(28, Math.max(1, monthday | 0))));
  await settingSet('drive_keep', String(Math.min(100, Math.max(1, keep | 0))));
}

/** Teks jadwal untuk ditampilkan, mis. "Mingguan, setiap Minggu malam". */
export function scheduleText(s: DriveState): string {
  if (s.schedule === 'weekly') return 'Mingguan, setiap ' + WEEKDAYS[s.weekday] + ' malam';
  if (s.schedule === 'monthly') return 'Bulanan, setiap tanggal ' + s.monthday + ' malam';
  return 'Tidak otomatis';
}

/** Tanggal lokal (zona waktu sekolah) "YYYY-MM-DD". */
function localDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TZ || 'Asia/Jakarta' }).format(d);
}

/**
 * Apakah backup terjadwal harus berjalan sekarang. Berjalan pada hari yang dipilih; bila server mati pada hari itu,
 * dikejar pada pengecekan berikutnya (terakhir sukses lebih dari 7 / 31 hari lalu). Sekali saja per hari.
 */
export function driveDue(s: DriveState, now = new Date()): boolean {
  if (!s.connected || s.schedule === 'off') return false;
  const today = localDate(now);
  if (s.lastAt && localDate(new Date(s.lastAt)) === today) return false; // sudah dicoba hari ini (sukses atau gagal)
  const local = new Date(today + 'T12:00:00Z');
  const onDay = s.schedule === 'weekly' ? local.getUTCDay() === s.weekday : local.getUTCDate() === s.monthday;
  if (onDay) return true;
  if (!s.lastOkAt) return false; // belum pernah sukses: tunggu hari terjadwal atau tombol manual
  const days = (now.getTime() - new Date(s.lastOkAt).getTime()) / 86400000;
  return days > (s.schedule === 'weekly' ? 7.5 : 31.5);
}

async function accessToken(refreshToken: string): Promise<string> {
  const cfg = await googleConfig();
  if (!cfg.client_id || !cfg.client_secret) throw new InventoryError('Client ID / Secret Google belum diisi (Pengaturan > Login Google).');
  const res = await fetch(TOKEN_URL(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: cfg.client_id, client_secret: cfg.client_secret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  const json = res ? await res.json().catch(() => ({})) : {};
  if (res?.ok && typeof json.access_token === 'string') return json.access_token;
  if (json.error === 'invalid_grant') throw new InventoryError('Izin Google Drive sudah dicabut atau kedaluwarsa. Klik "Hubungkan ulang".');
  throw new InventoryError('Tidak bisa terhubung ke Google (' + (res ? res.status + ' ' + (json.error ?? '') : 'jaringan') + ').');
}

async function api(token: string, path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(API() + path, {
    ...init,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message ?? res.statusText;
    if (res.status === 403 && /has not been used|disabled/i.test(msg)) {
      throw new InventoryError('Google Drive API belum diaktifkan di project Google Cloud. Aktifkan "Google Drive API", lalu coba lagi.');
    }
    const err = new InventoryError('Google Drive: ' + msg) as InventoryError & { status?: number };
    err.status = res.status;
    throw err;
  }
  return json;
}

/** Folder tujuan di Drive; dibuat bila belum ada / terhapus. */
async function folder(token: string, s: DriveState): Promise<string> {
  if (s.folderId) {
    const f = await api(token, '/files/' + encodeURIComponent(s.folderId) + '?fields=id,trashed').catch(() => null);
    if (f && !f.trashed) return s.folderId;
  }
  const school = (await identity()).school;
  const created = await api(token, '/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Backup ITinv - ' + school, mimeType: 'application/vnd.google-apps.folder' }),
  });
  await settingSet('drive_folder_id', created.id);
  return created.id;
}

export type DriveFile = { id: string; name: string; size: number; createdTime: string };

async function listIn(token: string, folderId: string, pageSize = 100): Promise<DriveFile[]> {
  const q = `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`;
  const r = await api(token, '/files?' + new URLSearchParams({ q, orderBy: 'createdTime desc', pageSize: String(pageSize), fields: 'files(id,name,size,createdTime)' }));
  return (r.files ?? []).map((f: any) => ({ id: f.id, name: f.name, size: Number(f.size ?? 0), createdTime: f.createdTime }));
}

/** File backup di Drive (terbaru dulu), untuk ditampilkan di panel. */
export async function driveFiles(limit = 10): Promise<DriveFile[]> {
  const s = await driveState();
  if (!s.connected || !s.folderId) return [];
  const token = await accessToken((await settings(['drive_refresh_token'])).drive_refresh_token ?? '');
  return listIn(token, s.folderId, limit);
}

let running = false;

/**
 * Buat backup baru (pg_dump) dan unggah ke Drive, lalu hapus backup lama di Drive di luar jumlah yang disimpan.
 * Hasil (sukses / gagal) dicatat di settings untuk ditampilkan di panel.
 */
export async function driveBackup(trigger: 'manual' | 'jadwal'): Promise<{ name: string; size: number; removed: number }> {
  if (running) throw new InventoryError('Backup ke Google Drive sedang berjalan. Tunggu sebentar.');
  running = true;
  const startedAt = new Date().toISOString();
  let tmp = '';
  try {
    const s = await driveState();
    if (!s.connected) throw new InventoryError('Google Drive belum dihubungkan.');
    const token = await accessToken((await settings(['drive_refresh_token'])).drive_refresh_token ?? '');
    const folderId = await folder(token, s);
    const { path, name } = await dumpToTemp(trigger === 'jadwal' ? 'drive' : 'drive-manual');
    tmp = path;
    const size = statSync(path).size;
    // Unggah resumable: satu sesi, lalu isi file dikirim sekaligus (aman untuk file besar).
    const init = await fetch(UPLOAD() + '/files?uploadType=resumable&fields=id', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(size),
      },
      body: JSON.stringify({ name, parents: [folderId], description: 'Backup database ITinv (pg_dump). Pulihkan di Pengaturan > Backup & Restore.' }),
      signal: AbortSignal.timeout(30000),
    });
    const session = init.headers.get('location');
    if (!init.ok || !session) throw new InventoryError('Google Drive menolak unggahan (' + init.status + ').');
    const put = await fetch(session, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
      body: Readable.toWeb(createReadStream(path)) as ReadableStream,
      duplex: 'half',
      signal: AbortSignal.timeout(30 * 60000),
    } as RequestInit);
    if (!put.ok) throw new InventoryError('Unggah ke Google Drive gagal (' + put.status + ').');
    // Retensi: hanya file buatan aplikasi ini di folder backup yang dihapus.
    let removed = 0;
    for (const f of (await listIn(token, folderId)).slice(s.keep)) {
      await api(token, '/files/' + encodeURIComponent(f.id), { method: 'DELETE' }).then(() => removed++, () => null);
    }
    await settingSet('drive_last_at', startedAt);
    await settingSet('drive_last_ok_at', startedAt);
    await settingSet('drive_last_status', 'ok');
    await settingSet('drive_last_message', name);
    await logEvent('info', 'drive', `Backup ${trigger === 'jadwal' ? 'terjadwal' : 'manual'} terunggah ke Google Drive: ${name} (${Math.round(size / 1024)} KB)` + (removed ? `; ${removed} backup lama dihapus` : ''),
      '', trigger === 'jadwal' ? { actor: 'Sistem (jadwal)', ip: '' } : undefined);
    return { name, size, removed };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await settingSet('drive_last_at', startedAt);
    await settingSet('drive_last_status', 'error');
    await settingSet('drive_last_message', msg.slice(0, 300));
    await logEvent('error', 'drive', `Backup ${trigger === 'jadwal' ? 'terjadwal' : 'manual'} ke Google Drive gagal: ${msg}`,
      e instanceof InventoryError ? '' : (e instanceof Error ? e.stack ?? '' : ''), trigger === 'jadwal' ? { actor: 'Sistem (jadwal)', ip: '' } : undefined);
    if (e instanceof InventoryError) throw e;
    throw new InventoryError('Backup ke Google Drive gagal: ' + msg);
  } finally {
    if (tmp) rmSync(tmp, { force: true });
    running = false;
  }
}

export function driveFolderUrl(id: string): string {
  return 'https://drive.google.com/drive/folders/' + encodeURIComponent(id);
}

/** Kunci endpoint /api/cron/drive. Skrip itinv-backup menghitung nilai yang sama dari AUTH_SECRET di /etc/itinv/env. */
export function cronKey(): string {
  return createHmac('sha256', process.env.AUTH_SECRET || '').update('itinv-cron').digest('hex');
}
