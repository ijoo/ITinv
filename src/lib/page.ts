// Bantuan halaman: parameter URL, alamat kembali setelah POST, dan versi aset.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { int, str } from './util';

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export type Params = Record<string, string | undefined>;

export async function readParams(sp: SearchParams): Promise<Params> {
  const raw = await sp;
  const out: Params = {};
  for (const [k, v] of Object.entries(raw)) out[k] = Array.isArray(v) ? v[0] : v;
  return out;
}

export function pageNumber(p: Params): number {
  return Math.max(1, Math.min(100000, int(p.page) || 1));
}

/** "?a=1&b=2" dari nilai yang tidak kosong; "" bila semuanya kosong. */
export function qs(obj: Record<string, unknown>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v === '' || v === null || v === undefined || v === false) continue;
    u.append(k, String(v));
  }
  const s = u.toString();
  return s ? '?' + s : '';
}

/** Alamat halaman ini dengan filter yang sedang dipakai (untuk redirect setelah POST). */
export function backUrl(path: string, f: Record<string, unknown>, page: number, skip: unknown[] = []): string {
  const q: Record<string, unknown> = {};
  for (const [k, v] of Object.entries({ ...f, page }) as [string, unknown][]) {
    if (v === '' || (k === 'page' && v === 1) || skip.includes(v)) continue;
    q[k] = v;
  }
  return path + qs(q);
}

/** Alamat POST untuk form di halaman path: route handler /do/... lalu kembali ke path (303). */
export function doUrl(back: string): string {
  return '/do' + back;
}

const versions = new Map<string, number>();

/** URL aset dengan versi file agar cache browser ikut berubah. */
export function asset(path: string): string {
  let v = versions.get(path);
  if (v === undefined) {
    try {
      v = Math.floor(statSync(join(process.cwd(), 'public/assets', path)).mtimeMs / 1000);
    } catch {
      v = 0;
    }
    versions.set(path, v);
  }
  return '/assets/' + path + '?v=' + v;
}

export function s(v: unknown): string {
  return str(v);
}
