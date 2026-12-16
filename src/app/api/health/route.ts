// Dipakai installer, itinv-update, dan pemantauan: 200 bila aplikasi dan database siap.
import { value } from '@/lib/db';
import { APP_VERSION } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const migrations = Number(await value('SELECT COUNT(*) FROM schema_migrations'));
    return Response.json({ ok: true, version: APP_VERSION, migrations }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ ok: false, error: 'database' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
