// Unduh log (sesuai filter halaman Log) sebagai CSV. Khusus login PIN.
import { getSession } from '@/lib/auth';
import { csvResponse } from '@/lib/csv';
import { seeOther } from '@/lib/form';
import { LOG_LEVELS, LOG_SOURCES, logAll, logFilter } from '@/lib/log';
import { today } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return seeOther('/admin/login');
  if (session.kind !== 'pin') return new Response('Hanya untuk login PIN admin.', { status: 403 });
  const f = logFilter(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await logAll(f);
  return csvResponse(`itinv-log-${today().replace(/-/g, '')}.csv`, ['waktu', 'level', 'sumber', 'pesan', 'detail', 'oleh', 'ip'],
    rows.map((r) => [r.at, LOG_LEVELS[r.level].label, LOG_SOURCES[r.source] ?? r.source, r.message, r.detail, r.actor, r.ip]));
}
