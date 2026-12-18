// Data bersama untuk kartu Server di Dashboard (dashboard-modern.tsx): format tanggal, label status layanan, status backup.
import type { ServerInfo, ServiceState } from '@/lib/server-info';

export const fmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: process.env.TZ || 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const STATE: Record<ServiceState, [string, string]> = {
  running: ['Berjalan', 'text-bg-success'],
  off: ['Mati', 'text-bg-danger'],
  failed: ['Gagal', 'text-bg-danger'],
  missing: ['Tidak terpasang', 'text-bg-secondary'],
  active: ['Aktif', 'text-bg-success'],
  expiring: ['Segera habis', 'text-bg-warning'],
  expired: ['Kedaluwarsa', 'text-bg-danger'],
};

/** Status backup harian: [teks, kelas badge]. */
export function backupState(b: ServerInfo['backup']): [string, string] {
  const ageH = b.lastDaily ? (Date.now() - b.lastDaily.time.getTime()) / 3600_000 : Infinity;
  const failed = b.lastResult !== '' && b.lastResult !== 'success';
  return failed ? ['Gagal terakhir kali', 'text-bg-danger']
    : ageH <= 36 ? ['OK', 'text-bg-success']
    : b.lastDaily ? ['Terlambat', 'text-bg-warning'] : ['Belum ada', 'text-bg-secondary'];
}
