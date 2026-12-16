// Dipanggil timer backup harian (itinv-backup, dari server sendiri): jalankan backup Google Drive bila jadwalnya
// jatuh hari ini. Kunci: HMAC-SHA256(AUTH_SECRET, "itinv-cron") di header X-Cron-Key.
import { safeEqual } from '@/lib/auth';
import { cronKey, driveBackup, driveDue, driveState } from '@/lib/drive';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!process.env.AUTH_SECRET || !safeEqual(req.headers.get('x-cron-key') ?? '', cronKey())) {
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const s = await driveState();
  const force = new URL(req.url).searchParams.get('force') === '1';
  if (!s.connected) return Response.json({ ok: true, ran: false, reason: 'Google Drive belum dihubungkan' });
  if (!force && !driveDue(s)) return Response.json({ ok: true, ran: false, reason: 'belum jadwalnya' });
  try {
    const r = await driveBackup('jadwal');
    return Response.json({ ok: true, ran: true, ...r });
  } catch (e) {
    return Response.json({ ok: false, ran: true, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
