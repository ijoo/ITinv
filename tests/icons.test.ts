// Semua kelas ikon "ri-..." yang dipakai di kode harus ada di Remix Icon. Nama yang salah tampil sebagai ruang kosong
// tanpa error apa pun (pernah terjadi: ri-google-drive-line).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const root = join(__dirname, '..');
const css = readFileSync(join(root, 'node_modules/remixicon/fonts/remixicon.css'), 'utf8');
const known = new Set([...css.matchAll(/\.(ri-[a-z0-9-]+):before/g)].map((m) => m[1]));
const SIZE = /^ri-(fw|xxs|xs|sm|lg|xl|\d+x)$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === 'vendor' ? [] : files(p);
    return /\.(tsx?|js|css)$/.test(f) ? [p] : [];
  });
}

it('semua ikon Remix Icon yang dipakai ada', () => {
  const missing: string[] = [];
  for (const f of [...files(join(root, 'src')), ...files(join(root, 'public/assets'))]) {
    for (const [c] of readFileSync(f, 'utf8').matchAll(/\bri-[a-z0-9]+(?:-[a-z0-9]+)*/g)) {
      if (!known.has(c) && !SIZE.test(c)) missing.push(c + ' (' + f.slice(root.length + 1) + ')');
    }
  }
  expect([...new Set(missing)]).toEqual([]);
});
