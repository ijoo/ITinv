// Mulai menghubungkan Google Drive untuk backup (Pengaturan > Backup & Restore, khusus login PIN).
import { getSession, googleConfig, setFlash } from '@/lib/auth';
import { seeOther } from '@/lib/form';
import { googleAuthUrl } from '@/lib/google';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getSession();
  if (session?.kind !== 'pin') return seeOther('/admin/login');
  const cfg = await googleConfig();
  if (!cfg.client_id || !cfg.client_secret) {
    await setFlash('Isi Client ID dan Client Secret di Pengaturan > Login Google dulu.', 'danger');
    return seeOther('/admin/backup');
  }
  return seeOther(await googleAuthUrl('drive'));
}
