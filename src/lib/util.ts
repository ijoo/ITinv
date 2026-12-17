// Pembersih isian, format tampilan, dan galat yang pesannya boleh ditampilkan ke pengguna.

export class InventoryError extends Error {
  constructor(message: string, public readonly conflict = '', public readonly data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'InventoryError';
  }
}

/** Waktu sekarang "YYYY-MM-DD HH:MM:SS" di zona waktu aplikasi (env TZ). */
export function now(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function today(): string {
  return now().slice(0, 10);
}

export function thisYear(): number {
  return Number(today().slice(0, 4));
}

/** Kunci milik objek itu sendiri (bukan warisan seperti "constructor" / "__proto__"); untuk memvalidasi input. */
export function own(obj: object, key: unknown): boolean {
  return typeof key === 'string' && Object.hasOwn(obj, key);
}

export function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

export function int(v: unknown): number {
  const n = parseInt(str(v), 10);
  return Number.isFinite(n) ? n : 0;
}

function squash(v: unknown): string {
  return str(v).replace(/\s+/gu, ' ').trim();
}

/** Teks satu baris: spasi dirapikan, dipotong ke max karakter. */
export function clean(v: unknown, max: number): string {
  return Array.from(squash(v)).slice(0, max).join('');
}

export function len(s: string): number {
  return Array.from(s).length;
}

export function cleanRequired(v: unknown, max: number, label: string): string {
  const s = squash(v);
  if (s === '') throw new InventoryError(label + ' wajib diisi.');
  if (len(s) > max) throw new InventoryError(label + ' maksimal ' + max + ' karakter.');
  return s;
}

/** Kode (label, serial, NIP, NIS): karakter umum saja. Kosong = null. */
export function cleanCode(v: unknown, max: number, label: string): string | null {
  const s = squash(v);
  if (s === '') return null;
  if (/^\d(\.\d+)?E\+?\d+$/i.test(s)) {
    throw new InventoryError(label + ' "' + s + '" rusak karena dibuka Excel sebagai angka. Format kolomnya sebagai Text lalu salin ulang.');
  }
  if (len(s) > max) throw new InventoryError(label + ' maksimal ' + max + ' karakter.');
  if (!/^[\p{L}\p{N} ._/\-()]+$/u.test(s)) {
    throw new InventoryError(label + ' hanya boleh berisi huruf, angka, spasi, titik, garis miring, dan tanda hubung.');
  }
  return s;
}

/**
 * Rapikan nama orang: kata yang seluruhnya huruf besar atau seluruhnya huruf kecil diubah menjadi huruf pertama
 * besar ("CHINDY valentina" -> "Chindy Valentina", "S.PD." -> "S.Pd."). Kata campuran ("McKenzie") dibiarkan.
 */
export function nameCase(name: string): string {
  return name.split(' ').map((word) => {
    if (word === '' || (word.toUpperCase() !== word && word.toLowerCase() !== word)) return word;
    return word.toLowerCase().replace(/(^|[.'’\-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  }).join(' ');
}

const EMAIL_RE = /^[^\s@]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/** Email: huruf kecil, format valid. Kosong = null. */
export function cleanEmail(v: unknown): string | null {
  const s = str(v).trim().toLowerCase();
  if (s === '') return null;
  if (s.length > 120 || !EMAIL_RE.test(s)) throw new InventoryError('Email "' + s + '" tidak valid.');
  return s;
}

export function validEmail(s: string): boolean {
  return s.length <= 120 && EMAIL_RE.test(s);
}

/** Angka GB (boleh "16 GB", "1 TB"). Kosong = null. */
export function cleanGb(v: unknown, label: string): number | null {
  const s = str(v).trim().toLowerCase();
  if (s === '') return null;
  const m = s.match(/^(\d{1,6})\s*(gb|tb)?$/);
  if (!m) throw new InventoryError(label + ' harus angka dalam GB, misalnya 8 atau 512.');
  const gb = Number(m[1]) * (m[2] === 'tb' ? 1024 : 1);
  if (gb < 1 || gb > 1048576) throw new InventoryError(label + ' tidak masuk akal.');
  return gb;
}

export function cleanYear(v: unknown): number | null {
  const s = str(v).trim();
  if (s === '') return null;
  const max = thisYear() + 1;
  if (!/^\d{4}$/.test(s) || Number(s) < 1990 || Number(s) > max) {
    throw new InventoryError('Tahun perolehan harus tahun 1990–' + max + '.');
  }
  return Number(s);
}

/** Angkatan siswa: tahun 2000–2100. Kosong = null. */
export function cleanCohort(v: unknown): number | null {
  const s = str(v).trim();
  if (s === '') return null;
  if (!/^\d{4}$/.test(s) || Number(s) < 2000 || Number(s) > 2100) {
    throw new InventoryError('Angkatan harus tahun, misalnya ' + thisYear() + '.');
  }
  return Number(s);
}

/** Tanggal Y-m-d yang benar-benar ada di kalender. */
export function isDate(s: string): boolean {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Tanggal Y-m-d yang valid dan tidak di masa depan. */
export function cleanDate(v: unknown, label: string): string {
  const s = str(v).trim();
  if (!isDate(s)) throw new InventoryError(label + ' tidak valid.');
  if (s > today()) throw new InventoryError(label + ' tidak boleh setelah hari ini.');
  if (s < '1990-01-01') throw new InventoryError(label + ' terlalu lama.');
  return s;
}

/** Teks banyak baris: spasi dirapikan per baris, baris kosong berurutan diringkas. */
export function cleanLines(v: unknown, max: number, label: string): string {
  const lines = str(v).split(/\r\n|\r|\n/).map((l) => l.replace(/[ \t]+/g, ' ').trim());
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text === '') throw new InventoryError(label + ' wajib diisi.');
  if (len(text) > max) throw new InventoryError(label + ' maksimal ' + max + ' karakter.');
  return text;
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to.slice(0, 10) + 'T00:00:00Z') - Date.parse(from.slice(0, 10) + 'T00:00:00Z')) / 86400000);
}

/** Pola pencarian: setiap kata harus cocok dengan salah satu kolom (ILIKE). */
export function likeWords(columns: string[], q: string, params: unknown[]): string {
  const words = q.trim().split(/\s+/u).filter(Boolean).slice(0, 6);
  if (!words.length) return '1 = 1';
  return words.map((word) => {
    const pattern = '%' + word.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    return '(' + columns.map((c) => {
      params.push(pattern);
      return `${c}::text ILIKE ? ESCAPE '\\'`;
    }).join(' OR ') + ')';
  }).join(' AND ');
}

export function likePrefix(q: string): string {
  return q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}

// ---------------------------------------------------------------- tampilan

export function fmtDate(date: string | null | undefined): string {
  if (!date) return '';
  const [y, m, d] = date.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function fmtDateTime(ts: string | null | undefined): string {
  if (!ts) return '';
  return fmtDate(ts) + ' ' + ts.slice(11, 16);
}

export function num(n: number | string | null | undefined): string {
  return Number(n || 0).toLocaleString('id-ID');
}

export function gbText(gb: number | null | undefined): string {
  if (!gb) return '';
  return gb >= 1024 && gb % 1024 === 0 ? gb / 1024 + ' TB' : gb + ' GB';
}

/** "Core i5-1235U · RAM 8 GB · 512 GB · 2024" */
export function specText(row: { processor?: string | null; ram_gb?: number | null; storage_gb?: number | null; year?: number | null }): string {
  return [
    row.processor || '',
    row.ram_gb ? 'RAM ' + gbText(row.ram_gb) : '',
    row.storage_gb ? gbText(row.storage_gb) : '',
    row.year ? String(row.year) : '',
  ].filter(Boolean).join(' · ');
}

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MONTHS_EN = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Senin, 16 November 2026" */
export function tanggalId(date: string | null | undefined, withDay = true): string {
  if (!date) return '';
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (withDay ? DAYS[dow] + ', ' : '') + d + ' ' + MONTHS[m] + ' ' + y;
}

/** "31 March 2026" (format FPP) */
export function dateEn(date: string): string {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return d + ' ' + MONTHS_EN[m] + ' ' + y;
}
