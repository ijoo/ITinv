import { describe, expect, it } from 'vitest';
import { isLongRepair, isLowStock, yearBuckets } from '../src/lib/dashboard';

describe('yearBuckets', () => {
  it('empat tahun terakhir satu per satu, yang lebih lama digabung, tanpa tahun terakhir', () => {
    const r = yearBuckets([{ year: 2026, n: 16 }, { year: 2024, n: 65 }, { year: 2022, n: 33 }, { year: 2019, n: 1 }, { year: null, n: 12 }], 2026);
    expect(r.bars).toEqual([
      { label: '2026', year: 2026, n: 16, old: false },
      { label: '2025', year: 2025, n: 0, old: false },
      { label: '2024', year: 2024, n: 65, old: false },
      { label: '2023', year: 2023, n: 0, old: false },
      { label: '≤ 2022', year: null, n: 34, old: true },
      { label: 'Belum diisi', year: null, n: 12, old: false },
    ]);
    expect(r.oldTotal).toBe(34);
    expect(r.oldYears).toEqual([{ year: 2022, n: 33 }, { year: 2019, n: 1 }]);
  });
  it('baris lama dan tanpa tahun tidak muncul bila kosong', () => {
    expect(yearBuckets([{ year: 2026, n: 2 }], 2026).bars.map((b) => b.label)).toEqual(['2026', '2025', '2024', '2023']);
  });
  it('tahun pengadaan mendatang dihitung di tahun ini', () => {
    expect(yearBuckets([{ year: 2027, n: 3 }, { year: 2026, n: 1 }], 2026).bars[0].n).toBe(4);
  });
});

describe('penanda perlu perhatian', () => {
  it('perbaikan lebih dari 14 hari', () => {
    expect(isLongRepair(14)).toBe(false);
    expect(isLongRepair(15)).toBe(true);
  });
  it('stok siap pinjam tinggal 2 atau kurang, kecuali belum ada barang', () => {
    expect(isLowStock(2, 10)).toBe(true);
    expect(isLowStock(3, 10)).toBe(false);
    expect(isLowStock(0, 0)).toBe(false);
  });
});
