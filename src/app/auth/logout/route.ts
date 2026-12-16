import { destroySession, getSession } from '@/lib/auth';
import { csrfOk, sameOrigin, seeOther } from '@/lib/form';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await getSession();
  if (session) {
    const form = await req.formData().catch(() => null);
    if (!sameOrigin(req) || !csrfOk(session, form?.get('csrf'))) return seeOther('/admin');
    await destroySession();
  }
  return seeOther('/admin/login');
}

export function GET() {
  return seeOther('/admin');
}
