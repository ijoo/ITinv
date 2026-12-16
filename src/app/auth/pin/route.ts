// Login dengan PIN admin. 5 kali salah dari satu IP = dikunci 15 menit.
import { checkPinLogin, createSession, setFlash } from '@/lib/auth';
import { sameOrigin, seeOther } from '@/lib/form';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return seeOther('/admin/login');
  const form = await req.formData().catch(() => null);
  const pin = String(form?.get('pin') ?? '').trim();
  const error = await checkPinLogin(pin);
  if (error) {
    await setFlash(error, 'danger');
    return seeOther('/admin/login?pin=1');
  }
  await createSession('pin');
  return seeOther('/admin');
}
