// Backup dan pemulihan database lewat panel admin (Pengaturan > Backup & Restore).
// File backup = pg_dump format custom (.dump), sama dengan buatan itinv-backup / timer harian, jadi bisa dipakai
// bolak-balik: unduh dari panel lalu `sudo bash install.sh --restore FILE` di VPS baru, atau sebaliknya.
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { numbered, pool, resetPool } from '@/lib/db';
import { InventoryError } from '@/lib/util';

const run = promisify(execFile);

export const RESTORE_MAX_BYTES = 60 * 1024 * 1024;

/** Jenis backup menurut folder / nama file. */
export const BACKUP_KINDS: Record<string, string> = {
  '': 'Harian / manual',
  'sebelum-hapus': 'Sebelum hapus massal',
  'sebelum-restore': 'Sebelum restore',
};

export type BackupFile = { path: string; name: string; kind: string; size: number; time: Date };

export function backupDir(): string {
  return process.env.BACKUP_DIR || join(/* turbopackIgnore: true */ process.cwd(), 'storage/backups');
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Semua file backup di server, terbaru dulu. path = relatif terhadap backupDir (dipakai untuk unduh / restore). */
export function listBackups(): BackupFile[] {
  const out: BackupFile[] = [];
  for (const sub of Object.keys(BACKUP_KINDS)) {
    const dir = join(backupDir(), sub);
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (!name.endsWith('.dump')) continue;
      try {
        const st = statSync(join(dir, name));
        if (st.isFile()) out.push({ path: sub ? sub + '/' + name : name, name, kind: sub, size: st.size, time: st.mtime });
      } catch { /* file hilang saat dibaca */ }
    }
  }
  return out.sort((a, b) => b.time.getTime() - a.time.getTime());
}

/** Path absolut file backup dari path relatif, hanya bila benar-benar ada di daftar (mencegah ../). */
export function backupPath(rel: string): string | null {
  const f = listBackups().find((b) => b.path === rel);
  return f ? join(backupDir(), f.path) : null;
}

/** Buat backup sekarang. kind '' = manual (folder utama, ikut retensi 30 hari timer harian). */
export async function createBackup(kind: '' | 'sebelum-hapus' | 'sebelum-restore' = '', keep = 10): Promise<string> {
  const dir = join(backupDir(), kind);
  mkdirSync(dir, { recursive: true, mode: 0o750 });
  const prefix = kind || 'itinv';
  const name = `${prefix}-${stamp()}-${kind ? randomBytes(2).toString('hex') : 'manual'}.dump`;
  try {
    await run('pg_dump', ['--format=custom', '--no-owner', '--file=' + join(dir, name), '--dbname=' + process.env.DATABASE_URL], { timeout: 300000 });
  } catch (e) {
    rmSync(join(dir, name), { force: true });
    throw new InventoryError('Backup gagal dibuat (' + (e instanceof Error ? e.message.split('\n')[0] : 'pg_dump') + ').');
  }
  if (kind) {
    const old = readdirSync(dir).filter((f) => f.startsWith(prefix + '-')).sort().reverse();
    for (const f of old.slice(keep)) rmSync(join(/* turbopackIgnore: true */ dir, f), { force: true });
  }
  return kind ? kind + '/' + name : name;
}

/** pg_dump ke folder sementara (untuk diunggah ke Google Drive). Pemanggil wajib menghapus file-nya. */
export async function dumpToTemp(tag: string): Promise<{ path: string; name: string }> {
  const name = `itinv-${stamp()}-${tag}.dump`;
  const path = join(tmpdir(), randomBytes(4).toString('hex') + '-' + name);
  try {
    await run('pg_dump', ['--format=custom', '--no-owner', '--file=' + path, '--dbname=' + process.env.DATABASE_URL], { timeout: 300000 });
  } catch (e) {
    rmSync(path, { force: true });
    throw new InventoryError('Backup gagal dibuat (' + (e instanceof Error ? e.message.split('\n')[0] : 'pg_dump') + ').');
  }
  return { path, name };
}

/** Daftar isi backup (pg_restore --list). Melempar InventoryError bila bukan backup ITinv. */
async function backupToc(file: string): Promise<string> {
  let toc = '';
  try {
    toc = (await run('pg_restore', ['--list', file], { timeout: 60000, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch {
    throw new InventoryError('File ini bukan backup database ITinv (.dump dari menu Backup atau itinv-backup).');
  }
  if (!/ TABLE public items /.test(toc) || !/ TABLE public settings /.test(toc)) {
    throw new InventoryError('File ini backup PostgreSQL, tetapi bukan database ITinv.');
  }
  return toc;
}

function pipeRestore(file: string, list: string): Promise<void> {
  // pg_restore menulis SQL; psql menjalankannya dalam SATU transaksi bersama penghapusan isi lama.
  // Gagal di tengah = rollback, database lama tetap utuh.
  return new Promise((resolve, reject) => {
    const dump = spawn('pg_restore', ['--no-owner', '--no-privileges', '--use-list=' + list, '--file=-', file]);
    const psql = spawn('psql', ['-X', '-q', '--single-transaction', '-v', 'ON_ERROR_STOP=1', '--dbname=' + process.env.DATABASE_URL]);
    let err = '';
    dump.stderr.on('data', (d) => { err += d; });
    psql.stderr.on('data', (d) => { err += d; });
    psql.stdout.resume();
    // psql bisa berhenti lebih dulu (ON_ERROR_STOP): tulisan pg_restore berikutnya kena EPIPE. Tanpa penanganan
    // ini, error stream itu tidak tertangkap dan menjatuhkan seluruh proses aplikasi.
    psql.stdin.on('error', () => {});
    dump.stdout.on('error', () => {});
    // psql gagal: hentikan pg_restore (kalau tidak, ia menunggu pembaca selamanya) dan tutup stdin psql supaya
    // event 'close' di bawah terpicu.
    psql.on('exit', (code) => {
      if (code !== 0) { dump.kill(); psql.stdin.destroy(); }
    });
    psql.stdin.write("SET lock_timeout = '30s';\nDROP OWNED BY CURRENT_USER;\nCREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;\n");
    dump.stdout.pipe(psql.stdin);
    let dumpCode: number | null = null;
    dump.on('close', (code) => { dumpCode = code; });
    psql.on('close', (code) => {
      if (code === 0 && dumpCode === 0) resolve();
      else reject(new Error(err.split('\n').find((l) => /ERROR|error/.test(l)) || err.trim().split('\n')[0] || 'psql ' + code));
    });
    dump.on('error', reject);
    psql.on('error', reject);
  });
}

async function migrate(): Promise<void> {
  try {
    await run(process.execPath, [join(/* turbopackIgnore: true */ process.cwd(), 'scripts/migrate.mjs')], { timeout: 300000, env: process.env });
  } catch (e) {
    const msg = e && typeof e === 'object' && 'stderr' in e ? String((e as { stderr: string }).stderr).trim() : String(e);
    throw new InventoryError('Data sudah dipulihkan, tetapi migrasi skema gagal: ' + msg + ' Hubungi admin server (npm run migrate).');
  }
}

/**
 * Pulihkan database dari file .dump: cek isi file → backup kondisi sekarang (sebelum-restore) → ganti seluruh isi
 * database dalam satu transaksi → jalankan migrasi (backup dari versi lama) → buka koneksi baru.
 * Mengembalikan nama backup "sebelum-restore".
 */
export async function restoreBackup(file: string): Promise<string> {
  const toc = await backupToc(file);
  // Ekstensi (citext) milik superuser dan sudah dibuat installer: dilewati.
  const list = join(tmpdir(), `itinv-restore-${randomBytes(6).toString('hex')}.list`);
  writeFileSync(list, toc.split('\n').filter((l) => !/ EXTENSION | COMMENT - EXTENSION /.test(l)).join('\n'));
  const before = await createBackup('sebelum-restore');
  // Log aplikasi adalah riwayat server ini, bukan bagian dari data: disalin dulu, dikembalikan setelah restore.
  const logs = await pool().unsafe(`SELECT coalesce(json_agg(l ORDER BY id), '[]')::text AS j FROM app_logs l`)
    .then((r) => String(r[0]?.j ?? '[]'), () => '[]');
  try {
    await pipeRestore(file, list);
  } catch (e) {
    throw new InventoryError('Restore gagal, database tidak diubah. (' + (e instanceof Error ? e.message : e) + ')');
  } finally {
    rmSync(list, { force: true });
    await resetPool();
  }
  await migrate();
  try {
    await pool().unsafe('DELETE FROM app_logs');
    await pool().unsafe(numbered(`INSERT INTO app_logs (at, level, source, message, detail, actor, ip)
      SELECT at, level, source, message, detail, actor, ip FROM json_populate_recordset(NULL::app_logs, (?::text)::json) ORDER BY id`), [logs]);
  } catch (e) {
    console.error('[restore] log lama tidak bisa dikembalikan:', e);
  }
  return before;
}

/** Simpan file unggahan ke folder sementara. Pemanggil wajib menghapusnya. */
export async function saveUpload(f: File): Promise<string> {
  if (!f || f.size === 0) throw new InventoryError('Pilih file backup (.dump atau app.sqlite) dulu.');
  if (f.size > RESTORE_MAX_BYTES) throw new InventoryError('File lebih dari 60 MB. Pulihkan dari server: sudo itinv-restore FILE');
  const path = join(tmpdir(), `itinv-upload-${randomBytes(6).toString('hex')}.dump`);
  writeFileSync(path, new Uint8Array(await f.arrayBuffer()), { mode: 0o600 });
  return path;
}

export function formatBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 ** 3).toFixed(1) + ' GB';
}
