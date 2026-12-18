// Tujuan pengalihan requireStaff() saat halaman tidak boleh dibuka peran ini: pasang pesan, lalu ke halaman awal.
// (Halaman/Server Component tidak bisa menyetel cookie, route handler bisa.) Tujuan tetap, bukan dari query.
import { PIN_DENIED, VIEWER_DENIED, getSession, setFlash } from '@/lib/auth';
import { VIEWER_PAGES } from '@/lib/config';
import { seeOther } from '@/lib/form';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return seeOther('/admin/login');
  const viewer = session.role === 'viewer';
  if (viewer || new URL(req.url).searchParams.get('why') === 'pin') await setFlash(viewer ? VIEWER_DENIED : PIN_DENIED, 'danger');
  return seeOther(viewer ? VIEWER_PAGES[0] : '/admin');
}
