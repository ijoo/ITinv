// Catatan log dari skrip server (itinv-backup, itinv-update), lewat 127.0.0.1 dengan kunci cron yang sama.
import { safeEqual } from '@/lib/auth';
import { cronKey } from '@/lib/drive';
import { LOG_SOURCES, logEvent, type LogLevel } from '@/lib/log';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!process.env.AUTH_SECRET || !safeEqual(req.headers.get('x-cron-key') ?? '', cronKey())) {
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const level: LogLevel = b.level === 'error' || b.level === 'warning' ? b.level : 'info';
  const source = typeof b.source === 'string' && LOG_SOURCES[b.source] ? b.source : 'system';
  const message = String(b.message ?? '').trim();
  if (!message) return Response.json({ ok: false, error: 'message kosong' }, { status: 400 });
  await logEvent(level, source, message, String(b.detail ?? ''), { actor: 'Sistem', ip: '' });
  return Response.json({ ok: true });
}
