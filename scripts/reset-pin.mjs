// Atur ulang PIN admin dari server: node scripts/reset-pin.mjs [PIN]. Dipanggil lewat `sudo itinv-reset-pin`.
// Tanpa argumen: PIN ditanyakan (tidak tampil di layar). Semua sesi PIN dikeluarkan dan kunci percobaan dihapus.
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { existsSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const scrypt = promisify(scryptCb);

if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
    rl.question(question, (a) => { rl.close(); process.stdout.write('\n'); resolve(a.trim()); });
  });
}

let pin = process.argv[2];
if (!pin) {
  pin = await ask('PIN baru (6 digit): ');
  if ((await ask('Ulangi PIN: ')) !== pin) {
    console.error('PIN tidak sama.');
    process.exit(1);
  }
}
if (!/^\d{6}$/.test(pin)) {
  console.error('PIN harus 6 digit angka.');
  process.exit(1);
}
const salt = randomBytes(16);
const hash = await scrypt(pin, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const stored = ['scrypt', 32768, 8, 1, salt.toString('base64url'), hash.toString('base64url')].join('$');
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
await sql`INSERT INTO settings (key, value) VALUES ('admin_pin', ${stored}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
await sql`DELETE FROM sessions WHERE kind = 'pin'`;
await sql`DELETE FROM login_attempts`;
await sql.end();
console.log('PIN admin diganti. Semua sesi PIN dikeluarkan.');
