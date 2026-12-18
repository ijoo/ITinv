// Semua form panel admin dikirim ke /do/<alamat halaman>?<query halaman>. Setelah diproses, kembali ke halaman (303).
import { VIEWER_DENIED, getSession, actorOf, setFlash } from '@/lib/auth';
import { runAction } from '@/lib/actions';
import { PIN_ONLY_PAGES } from '@/lib/config';
import { runAs } from '@/lib/ctx';
import { csrfOk, formObject, sameOrigin, seeOther } from '@/lib/form';
import { InventoryError } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await ctx.params;
  // Segmen kosong dibuang: "/do//situs-lain" tidak boleh menjadi redirect "//situs-lain" (protocol-relative).
  const path = '/' + parts.map((p) => p.replace(/[^\w-]/g, '')).filter(Boolean).join('/');
  const url = new URL(req.url);
  const back = path + url.search;
  const session = await getSession();
  if (!session) return seeOther('/admin/login');
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    await setFlash('Kiriman form tidak terbaca. Coba lagi.', 'danger');
    return seeOther(back);
  }
  if (!sameOrigin(req) || !csrfOk(session, fd.get('csrf'))) {
    await setFlash('Sesi formulir berakhir. Silakan coba lagi.', 'danger');
    return seeOther(back);
  }
  if (session.role === 'viewer') {
    // Viewer hanya melihat: semua kiriman form (tambah, ubah, hapus, pulihkan, impor) ditolak.
    await setFlash(VIEWER_DENIED, 'danger');
    return seeOther(back);
  }
  if (session.kind !== 'pin' && PIN_ONLY_PAGES.includes(path)) {
    await setFlash('Halaman itu hanya bisa dibuka dengan login PIN admin.', 'danger');
    return seeOther('/admin');
  }
  const file = fd.get('file');
  try {
    const to = await runAs(actorOf(session), () => runAction({
      path, back, query: url.searchParams, form: formObject(fd), file: file instanceof File ? file : null, session,
    }));
    return seeOther(to);
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    await setFlash(e.message, 'danger');
    return seeOther(back);
  }
}

export function GET(req: Request) {
  const url = new URL(req.url);
  return seeOther(url.pathname.replace(/^\/do/, '').replace(/^\/+/, '/') + url.search);
}
