// Google mengarahkan pengguna kembali ke sini setelah memilih akun.
import { createSession, getSession, setFlash } from '@/lib/auth';
import { driveConnect } from '@/lib/drive';
import { InventoryError } from '@/lib/util';
import { logEvent } from '@/lib/log';
import { exec, one } from '@/lib/db';
import { seeOther } from '@/lib/form';
import { GoogleAuthError, googleCallback } from '@/lib/google';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await googleCallback(new URL(req.url).searchParams);
    if (user.purpose === 'drive') {
      // Menghubungkan Google Drive untuk backup: hanya admin yang sedang login PIN.
      const session = await getSession();
      if (session?.kind !== 'pin') {
        await setFlash('Sesi berakhir. Masuk dengan PIN admin, lalu hubungkan Google Drive lagi.', 'danger');
        return seeOther('/admin/login');
      }
      try {
        await driveConnect(user.email, user.refreshToken);
        await logEvent('info', 'drive', 'Google Drive dihubungkan: ' + user.email, '', { actor: 'Admin (PIN)' });
        await setFlash('Google Drive terhubung: ' + user.email + '. Atur jadwal backup di bawah, atau klik "Backup ke Google Drive sekarang".');
      } catch (e) {
        if (!(e instanceof InventoryError)) throw e;
        await logEvent('error', 'drive', 'Gagal menghubungkan Google Drive: ' + e.message, '', { actor: 'Admin (PIN)' });
        await setFlash(e.message, 'danger');
      }
      return seeOther('/admin/backup');
    }
    const row = await one('SELECT id, email::text AS email FROM assistants WHERE email = ?', [user.email]);
    if (row) {
      await createSession('staff', row.email);
      await exec('UPDATE assistants SET last_login_at = localtimestamp(0) WHERE id = ?', [row.id]);
      await logEvent('info', 'login', 'Login Google: ' + user.email, '', { actor: user.email });
      await setFlash('Masuk sebagai admin: ' + user.email + '.');
      return seeOther('/admin');
    }
    await logEvent('warning', 'login', 'Login Google ditolak: ' + user.email + ' belum terdaftar di Admin Email', '', { actor: user.email });
    await setFlash('Akun ' + user.email + ' belum terdaftar untuk panel admin. Minta admin mendaftarkannya.', 'danger');
  } catch (e) {
    if (!(e instanceof GoogleAuthError)) throw e;
    await logEvent('warning', 'login', 'Login Google gagal: ' + e.message, '', { actor: '' });
    await setFlash(e.message, 'danger');
    if ((await getSession())?.kind === 'pin') return seeOther('/admin/backup'); // gagal saat menghubungkan Drive
  }
  return seeOther('/admin/login');
}
