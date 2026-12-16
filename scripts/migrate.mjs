// Jalankan migrasi SQL di folder migrations/ yang belum pernah dijalankan, berurutan, masing-masing dalam satu
// transaksi. Dipanggil oleh install.sh dan update.sh (npm run migrate). Aman dijalankan bersamaan (advisory lock).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Development: baca .env.local bila DATABASE_URL belum ada di environment.
if (!process.env.DATABASE_URL && existsSync(join(root, '.env.local'))) {
  for (const line of readFileSync(join(root, '.env.local'), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL belum diatur.');
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const dir = join(root, 'migrations');
try {
  await sql`SELECT pg_advisory_lock(727001)`;
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const done = new Set((await sql`SELECT name FROM schema_migrations`).map((r) => r.name));
  const files = readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  let applied = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(join(dir, file), 'utf8'));
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
    });
    console.log('migrasi: ' + file);
    applied++;
  }
  console.log(applied ? `${applied} migrasi dijalankan.` : 'Skema database sudah terbaru.');
} catch (e) {
  console.error('Migrasi gagal: ' + (e instanceof Error ? e.message : e));
  process.exitCode = 1;
} finally {
  await sql.end();
}
