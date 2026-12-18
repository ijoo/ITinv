// Log aplikasi untuk admin (Pengaturan > Log): kenapa sesuatu gagal / perlu diperhatikan, tanpa membuka server.
// logEvent() tidak pernah melempar error dan selalu menulis lewat koneksi sendiri (di luar transaksi yang sedang
// berjalan), jadi catatan tetap tersimpan walau transaksi pemanggilnya dibatalkan.
import { actor } from './ctx';
import { numbered, pool } from './db';

export type LogLevel = 'info' | 'warning' | 'error';

export const LOG_LEVELS: Record<LogLevel, { label: string; badge: string }> = {
  error: { label: 'Error', badge: 'text-bg-danger' },
  warning: { label: 'Peringatan', badge: 'text-bg-warning' },
  info: { label: 'Info', badge: 'text-bg-light border' },
};

export const LOG_SOURCES: Record<string, string> = {
  server: 'Aplikasi',
  login: 'Login',
  backup: 'Backup',
  drive: 'Google Drive',
  restore: 'Restore',
  import: 'Impor',
  bulk: 'Hapus massal',
  trash: 'Trash',
  update: 'Update',
  ssl: 'SSL',
  system: 'Server',
};

export const LOG_KEEP_DAYS = 180;

async function requestIp(): Promise<string> {
  try {
    const { clientIp } = await import('./auth');
    return await clientIp();
  } catch {
    return ''; // di luar request (timer, skrip)
  }
}

export async function logEvent(level: LogLevel, source: string, message: string, detail = '', who?: { actor?: string; ip?: string }): Promise<void> {
  try {
    const sql = pool();
    await sql.unsafe(numbered('INSERT INTO app_logs (level, source, message, detail, actor, ip) VALUES (?, ?, ?, ?, ?, ?)'), [
      level, source.slice(0, 40), message.slice(0, 1000), detail.slice(0, 20000), (who?.actor ?? actor()).slice(0, 120), who?.ip ?? (await requestIp()),
    ]);
    if (Math.random() < 0.02) {
      await sql.unsafe(`DELETE FROM app_logs WHERE at < now() - interval '${LOG_KEEP_DAYS} days'`);
    }
  } catch (e) {
    console.error('[log] gagal menulis log:', e instanceof Error ? e.message : e, '|', level, source, message);
  }
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function errorDetail(e: unknown): string {
  if (e instanceof Error) return (e.stack || e.message) + (e.cause ? '\nCause: ' + String(e.cause) : '');
  return String(e);
}

export type LogFilter = { level: string; source: string; q: string; days: number };
export type LogRow = { id: number; at: string; level: LogLevel; source: string; message: string; detail: string; actor: string; ip: string };

export function logFilter(p: Record<string, string | undefined>): LogFilter {
  return {
    level: LOG_LEVELS[(p.level ?? '') as LogLevel] || p.level === 'problem' ? String(p.level) : '',
    source: LOG_SOURCES[p.source ?? ''] ? String(p.source) : '',
    q: String(p.q ?? '').trim().slice(0, 100),
    days: [1, 7, 30, 180].includes(Number(p.days)) ? Number(p.days) : 0,
  };
}

function where(f: LogFilter, params: unknown[], likeWords: (c: string[], q: string, p: unknown[]) => string): string {
  const w: string[] = [];
  if (f.level === 'problem') w.push("level IN ('warning', 'error')");
  else if (f.level) { w.push('level = ?'); params.push(f.level); }
  if (f.source) { w.push('source = ?'); params.push(f.source); }
  if (f.days) w.push(`at > now() - interval '${f.days} days'`);
  if (f.q) w.push(likeWords(['message', 'detail', 'actor', 'ip'], f.q, params));
  return w.length ? 'WHERE ' + w.join(' AND ') : '';
}

export async function logList(f: LogFilter, page: number, perPage: number): Promise<[LogRow[], number]> {
  const { all, value } = await import('./db');
  const { likeWords } = await import('./util');
  const params: unknown[] = [];
  const w = where(f, params, likeWords);
  const total = Number(await value(`SELECT count(*) FROM app_logs ${w}`, params));
  const rows = await all<LogRow>(`SELECT id, to_char(at AT TIME ZONE current_setting('TimeZone'), 'YYYY-MM-DD HH24:MI:SS') AS at, level, source, message, detail, actor, ip
    FROM app_logs ${w} ORDER BY at DESC, id DESC LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`, params);
  return [rows, total];
}

export async function logAll(f: LogFilter, limit = 50000): Promise<LogRow[]> {
  const { all } = await import('./db');
  const { likeWords } = await import('./util');
  const params: unknown[] = [];
  const w = where(f, params, likeWords);
  return all<LogRow>(`SELECT id, to_char(at AT TIME ZONE current_setting('TimeZone'), 'YYYY-MM-DD HH24:MI:SS') AS at, level, source, message, detail, actor, ip
    FROM app_logs ${w} ORDER BY at DESC, id DESC LIMIT ${limit}`, params);
}

/** Waktu terakhir admin menandai log "sudah dibaca" (pengaturan log_seen_at). Peringatan dashboard hanya menghitung yang lebih baru. */
const SEEN = "COALESCE((SELECT value::timestamptz FROM settings WHERE key = 'log_seen_at' AND value ~ '^[0-9]{4}-'), '-infinity'::timestamptz)";

/**
 * Jumlah error dan peringatan N hari terakhir (ringkasan di halaman Log dan dashboard).
 * unread: hanya yang muncul setelah terakhir ditandai sudah dibaca (peringatan di dashboard bisa ditutup).
 */
export async function logProblems(days = 7, unread = false): Promise<{ error: number; warning: number }> {
  const { one } = await import('./db');
  const r = await one(`SELECT count(*) FILTER (WHERE level = 'error') AS error, count(*) FILTER (WHERE level = 'warning') AS warning
    FROM app_logs WHERE at > now() - interval '${days | 0} days'${unread ? ' AND at > ' + SEEN : ''}`);
  return { error: Number(r?.error ?? 0), warning: Number(r?.warning ?? 0) };
}

/** Tandai semua log sampai sekarang sudah dibaca: peringatan di dashboard hilang sampai ada error baru. */
export async function logMarkSeen(): Promise<void> {
  const { settingSet } = await import('./settings');
  await settingSet('log_seen_at', new Date().toISOString());
}

/** Kosongkan log. Mengembalikan jumlah catatan yang dihapus. */
export async function logClear(): Promise<number> {
  const { exec } = await import('./db');
  return exec('DELETE FROM app_logs');
}
