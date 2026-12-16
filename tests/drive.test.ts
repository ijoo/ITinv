import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth', () => ({ googleConfig: async () => ({}) }));
const { driveDue } = await import('@/lib/drive');

// Jam 23.00 WIB = 16.00 UTC.
const at = (date: string) => new Date(date + 'T16:00:00Z');
const base = { connected: true, email: 'a@b.c', folderId: 'f', weekday: 0, monthday: 1, keep: 12, lastAt: '', lastOkAt: '', lastStatus: '' as const, lastMessage: '' };

describe('driveDue', () => {
  it('mingguan: hanya pada hari yang dipilih', () => {
    const s = { ...base, schedule: 'weekly' as const, weekday: 3 }; // Rabu
    expect(driveDue(s, at('2026-12-16'))).toBe(true); // Rabu
    expect(driveDue(s, at('2026-12-17'))).toBe(false);
  });
  it('bulanan: hanya pada tanggal yang dipilih', () => {
    const s = { ...base, schedule: 'monthly' as const, monthday: 1, lastOkAt: '2026-12-01T16:00:00Z', lastAt: '2026-12-01T16:00:00Z' };
    expect(driveDue(s, at('2027-01-01'))).toBe(true);
    expect(driveDue(s, at('2026-12-20'))).toBe(false);
  });
  it('tidak dua kali sehari, dan tidak jalan bila tidak terhubung / off', () => {
    expect(driveDue({ ...base, schedule: 'weekly', weekday: 3, lastAt: '2026-12-16T15:00:00Z' }, at('2026-12-16'))).toBe(false);
    expect(driveDue({ ...base, schedule: 'weekly', weekday: 3, connected: false }, at('2026-12-16'))).toBe(false);
    expect(driveDue({ ...base, schedule: 'off' }, at('2026-12-16'))).toBe(false);
  });
  it('mengejar jadwal yang terlewat (server mati di hari itu)', () => {
    const s = { ...base, schedule: 'weekly' as const, weekday: 0, lastOkAt: '2026-12-05T16:00:00Z', lastAt: '2026-12-05T16:00:00Z' };
    expect(driveDue(s, at('2026-12-15'))).toBe(true); // 10 hari sejak sukses terakhir
    expect(driveDue({ ...s, lastOkAt: '2026-12-13T16:00:00Z', lastAt: '2026-12-13T16:00:00Z' }, at('2026-12-15'))).toBe(false);
  });
  it('hari dihitung menurut zona waktu sekolah, bukan UTC', () => {
    // Rabu 16 Des 2026 pukul 01.00 WIB = Selasa 15 Des 18.00 UTC.
    expect(driveDue({ ...base, schedule: 'weekly', weekday: 3 }, new Date('2026-12-15T18:00:00Z'))).toBe(true);
  });
});
