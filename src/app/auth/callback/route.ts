// Google mengarahkan pengguna kembali ke sini setelah memilih akun.
import { createSession, setFlash } from '@/lib/auth';
import { exec, one } from '@/lib/db';
import { seeOther } from '@/lib/form';
import { GoogleAuthError, googleCallback } from '@/lib/google';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await googleCallback(new URL(req.url).searchParams);
    const row = await one('SELECT id, email::text AS email FROM assistants WHERE email = ?', [user.email]);
    if (row) {
      await createSession('staff', row.email);
      await exec('UPDATE assistants SET last_login_at = localtimestamp(0) WHERE id = ?', [row.id]);
      await setFlash('Masuk sebagai admin: ' + user.email + '.');
      return seeOther('/admin');
    }
    await setFlash('Akun ' + user.email + ' belum terdaftar untuk panel admin. Minta admin mendaftarkannya.', 'danger');
  } catch (e) {
    if (!(e instanceof GoogleAuthError)) throw e;
    await setFlash(e.message, 'danger');
  }
  return seeOther('/admin/login');
}
