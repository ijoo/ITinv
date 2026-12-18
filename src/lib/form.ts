// Membaca kiriman form (termasuk nama bersarang "item[label]") dan memeriksa CSRF + asal permintaan.
import { VIEWER_DENIED, appUrl, getSession, safeEqual, type Session } from './auth';
import type { Row } from './inventory';

/** FormData -> objek. "item[label]" menjadi { item: { label } }, "ids[]" menjadi array. */
export function formObject(fd: FormData): Row {
  const out: Row = {};
  for (const [key, val] of fd.entries()) {
    const v = typeof val === 'string' ? val : val;
    const m = key.match(/^([^[\]]+)\[([^[\]]*)\]$/);
    if (!m) {
      out[key] = v;
    } else if (m[2] === '') {
      (out[m[1]] ??= []).push(v);
    } else {
      (out[m[1]] ??= {})[m[2]] = v;
    }
  }
  return out;
}

/** Permintaan POST hanya diterima dari situs ini sendiri (Origin/Referer sama dengan Host). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin') || req.headers.get('referer');
  if (!origin) return true; // beberapa browser lama tidak mengirim Origin; token CSRF tetap dicek
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  try {
    const o = new URL(origin).host;
    // Di belakang reverse proxy, Host yang sampai ke sini bisa IP LAN server; alamat resmi aplikasi tetap sah.
    return o === host || o === new URL(appUrl()).host;
  } catch {
    return false;
  }
}

export function csrfOk(session: Session, sent: unknown): boolean {
  return typeof sent === 'string' && sent !== '' && safeEqual(sent, session.csrf);
}

/** Sesi admin untuk API JSON: null bila belum masuk atau token CSRF salah (jawaban galat dibuat pemanggil). */
export async function apiSession(req: Request): Promise<Session | Response> {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Sesi berakhir. Silakan masuk lagi.' }, { status: 401 });
  if (session.role === 'viewer') return Response.json({ error: VIEWER_DENIED }, { status: 403 });
  if (req.method !== 'GET' && (!sameOrigin(req) || !csrfOk(session, req.headers.get('x-csrf-token')))) {
    return Response.json({ error: 'Sesi berakhir. Muat ulang halaman lalu coba lagi.' }, { status: 419 });
  }
  return session;
}

export function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });
}
