// Koneksi PostgreSQL dan transaksi. Query ditulis dengan placeholder "?" (seperti versi PHP) lalu diubah ke $1, $2, ...
// Semua perubahan data inventory berjalan di tx(): satu transaksi + advisory lock, jadi penulisan berurutan seperti
// BEGIN IMMEDIATE di SQLite (pengecekan "sudah ada?" lalu simpan tidak bisa saling mendahului).
import postgres from 'postgres';
import { AsyncLocalStorage } from 'node:async_hooks';

type Sql = postgres.Sql<Record<string, unknown>>;
type Row = Record<string, any>;

const identity = (x: string) => x;

function connect(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL belum diatur (lihat /etc/itinv/env atau .env.local).');
  }
  return postgres(url, {
    max: Number(process.env.DB_POOL || 10),
    idle_timeout: 60,
    onnotice: () => {},
    connection: { application_name: 'itinv', timezone: process.env.TZ || 'Asia/Jakarta' },
    types: {
      // COUNT(*) dan SUM() = bigint: dibaca sebagai number (tidak ada angka sebesar 2^53 di aplikasi ini).
      bigint: { to: 20, from: [20, 1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
      // Tanggal dan waktu dibiarkan sebagai teks "YYYY-MM-DD" / "YYYY-MM-DD HH:MM:SS" (zona waktu sekolah).
      date: { to: 1082, from: [1082], serialize: identity, parse: identity },
      timestamp: { to: 1114, from: [1114], serialize: identity, parse: identity },
    } as any,
  }) as unknown as Sql;
}

const g = globalThis as unknown as { __itinvSql?: Sql };
export function pool(): Sql {
  g.__itinvSql ??= connect();
  return g.__itinvSql;
}

/** Tutup semua koneksi (mis. setelah database dipulihkan dari backup); koneksi baru dibuat saat dipakai lagi. */
export async function resetPool(): Promise<void> {
  const old = g.__itinvSql;
  g.__itinvSql = undefined;
  if (old) await old.end({ timeout: 5 });
}

const current = new AsyncLocalStorage<Sql>();

function conn(): Sql {
  return current.getStore() ?? pool();
}

/** "a = ? AND b = ?" -> "a = $1 AND b = $2". Tanda tanya di dalam string literal ('...') dibiarkan. */
export function numbered(text: string): string {
  let n = 0;
  return text.replace(/'(?:[^']|'')*'|\?/g, (m) => (m === '?' ? '$' + ++n : m));
}

function clean(params: unknown[]): any[] {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

/** Semua baris. */
export async function all<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await conn().unsafe(numbered(text), clean(params))) as unknown as T[];
}

/** Baris pertama atau null. */
export async function one<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await all<T>(text, params);
  return rows[0] ?? null;
}

/** Kolom pertama dari baris pertama, atau null. */
export async function value<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const row = await one(text, params);
  return row ? (Object.values(row)[0] as T) : null;
}

/** Kolom pertama semua baris. */
export async function column<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await all(text, params)).map((r) => Object.values(r)[0] as T);
}

/** Jalankan perintah; mengembalikan jumlah baris yang berubah. */
export async function exec(text: string, params: unknown[] = []): Promise<number> {
  const res = (await conn().unsafe(numbered(text), clean(params))) as unknown as { count: number };
  return res.count ?? 0;
}

/** INSERT ... RETURNING id */
export async function insert(text: string, params: unknown[] = []): Promise<number> {
  const row = await one<{ id: number }>(text + ' RETURNING id', params);
  return Number(row!.id);
}

/** Daftar placeholder "?, ?, ?" untuk IN (...). */
export function marks(n: number): string {
  return Array.from({ length: n }, () => '?').join(', ');
}

/** Jalankan fn dalam satu transaksi tulis. Boleh bersarang: lapisan dalam ikut transaksi luar. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (current.getStore()) {
    return fn();
  }
  return (await pool().begin(async (t) => {
    await t`SELECT pg_advisory_xact_lock(727002)`;
    return current.run(t as unknown as Sql, fn);
  })) as T;
}

/** Bagian transaksi yang bisa dibatalkan sendiri (dipakai impor per baris). Harus di dalam tx(). */
export async function savepoint<T>(fn: () => Promise<T>): Promise<T> {
  const t = current.getStore() as unknown as postgres.TransactionSql | undefined;
  if (!t) {
    throw new Error('savepoint() harus dipanggil di dalam tx().');
  }
  return (await t.savepoint(async (sp) => current.run(sp as unknown as Sql, fn))) as T;
}
