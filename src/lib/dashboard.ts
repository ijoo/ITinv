// Aturan tampilan Dashboard: pengelompokan tahun laptop dan batas "perlu perhatian". Fungsi murni, tanpa database.

/** Perbaikan yang belum selesai lebih dari sekian hari ditandai. */
export const LONG_REPAIR_DAYS = 14;
/** Stok siap dipinjamkan sebanyak ini atau kurang ditandai. */
export const LOW_STOCK = 2;
/** Laptop berumur sekian tahun atau lebih digabung menjadi satu kelompok "lama". */
export const OLD_YEARS = 4;

export function isLongRepair(days: number): boolean {
  return days > LONG_REPAIR_DAYS;
}

export function isLowStock(available: number, total: number): boolean {
  return total > 0 && available <= LOW_STOCK;
}

export interface YearBar {
  label: string;
  year: number | null; // null = gabungan, tidak bisa ditautkan ke satu filter tahun
  n: number;
  old: boolean;
}

/** Jumlah laptop per tahun: tahun-tahun terakhir satu per satu, sisanya digabung, lalu yang tahunnya belum diisi. */
export function yearBuckets(rows: { year: number | null; n: number }[], thisYear: number) {
  const limit = thisYear - OLD_YEARS;
  const sum = (f: (y: number) => boolean) => rows.reduce((a, r) => a + (r.year !== null && f(r.year) ? r.n : 0), 0);
  const bars: YearBar[] = [];
  for (let y = thisYear; y > limit; y--) {
    bars.push({ label: String(y), year: y, n: sum((x) => (y === thisYear ? x >= y : x === y)), old: false });
  }
  const oldTotal = sum((x) => x <= limit);
  if (oldTotal) bars.push({ label: '≤ ' + limit, year: null, n: oldTotal, old: true });
  const unknown = rows.reduce((a, r) => a + (r.year === null ? r.n : 0), 0);
  if (unknown) bars.push({ label: 'Belum diisi', year: null, n: unknown, old: false });
  const oldYears = rows.filter((r): r is { year: number; n: number } => r.year !== null && r.year <= limit && r.n > 0).sort((a, b) => b.year - a.year);
  return { bars, oldTotal, oldYears };
}
