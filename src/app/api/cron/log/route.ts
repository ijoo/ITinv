// Catatan log dari skrip server (itinv-backup, itinv-update), lewat 127.0.0.1 dengan kunci cron yang sama.
import { safeEqual } from '@/lib/auth';
import { cronKey } from '@/lib/drive';
import { LOG_SOURCES, logEvent, type LogLevel } from '@/lib/log';
import { own } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!process.env.AUTH_SECRET || !safeEqual(req.headers.get('x-cron-key') ?? '', cronKey())) {
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const level: LogLevel = b.level === 'error' || b.level === 'warning' ? b.level : 'info';
  const source = own(LOG_SOURCES, b.source) ? b.source as string : 'system';
  const message = String(b.message ?? '').trim();
  if (!message) return Response.json({ ok: false, error: 'message kosong' }, { status: 400 });
  await logEvent(level, source, message, String(b.detail ?? ''), { actor: 'Sistem', ip: '' });
  return Response.json({ ok: true });
}
