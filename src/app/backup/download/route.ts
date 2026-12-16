// Unduh file backup database: /backup/download?file=<path dari daftar>. Khusus login PIN.
import { createReadStream, statSync } from 'node:fs';
import { basename } from 'node:path';
import { Readable } from 'node:stream';
import { getSession } from '@/lib/auth';
import { backupPath } from '@/lib/backup';
import { seeOther } from '@/lib/form';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return seeOther('/admin/login');
  if (session.kind !== 'pin') return new Response('Hanya untuk login PIN admin.', { status: 403 });
  const path = backupPath(new URL(req.url).searchParams.get('file') ?? '');
  if (!path) return new Response('File backup tidak ditemukan.', { status: 404 });
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(statSync(path).size),
      'Content-Disposition': `attachment; filename="${basename(path)}"`,
      'Cache-Control': 'no-store',
    },
  });
}
