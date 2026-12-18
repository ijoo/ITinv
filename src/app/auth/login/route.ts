// Mulai login Google untuk panel admin (pengguna didaftarkan di Pengaturan > Admin & Viewer).
import { googleReady, setFlash } from '@/lib/auth';
import { seeOther } from '@/lib/form';
import { googleAuthUrl } from '@/lib/google';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await googleReady())) {
    await setFlash('Login Google belum diatur oleh admin.', 'danger');
    return seeOther('/admin/login');
  }
  return seeOther(await googleAuthUrl());
}
