// Login dengan PIN admin. 5 kali salah dari satu IP = dikunci 15 menit.
import { PIN_ACTOR, checkPinLogin, createSession, setFlash } from '@/lib/auth';
import { sameOrigin, seeOther } from '@/lib/form';
import { logEvent } from '@/lib/log';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return seeOther('/admin/login');
  const form = await req.formData().catch(() => null);
  const pin = String(form?.get('pin') ?? '').trim();
  const error = await checkPinLogin(pin);
  if (error) {
    await logEvent('warning', 'login', error.startsWith('Terlalu') ? 'Login PIN diblokir sementara (terlalu banyak PIN salah)' : 'PIN salah', '', { actor: '' });
    await setFlash(error, 'danger');
    return seeOther('/admin/login?pin=1');
  }
  await createSession('pin');
  await logEvent('info', 'login', 'Login dengan PIN', '', { actor: PIN_ACTOR });
  return seeOther('/admin');
}
