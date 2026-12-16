// Simpan setup awal. Hanya bisa sekali (setup_done) dan hanya dengan SETUP_TOKEN dari installer.
import { createSession, pinSet, pinValidFormat, safeEqual, setFlash, setReopen } from '@/lib/auth';
import { tx, value } from '@/lib/db';
import { sameOrigin, seeOther } from '@/lib/form';
import { seedLevels } from '@/lib/inventory';
import { settingSet, setupDone } from '@/lib/settings';
import { clean } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (await setupDone()) return seeOther('/admin/login');
  if (!sameOrigin(req)) return seeOther('/setup');
  const fd = await req.formData().catch(() => new FormData());
  const v = (k: string) => String(fd.get(k) ?? '').trim();
  const typed = {
    token: v('token'), app_name: v('app_name'), school_name: v('school_name'), school_location: v('school_location'),
  };
  const fail = async (message: string) => {
    await setFlash(message, 'danger');
    await setReopen({ setup: typed });
    return seeOther('/setup');
  };

  const expected = process.env.SETUP_TOKEN || '';
  if (!expected) return fail('SETUP_TOKEN belum diatur di server (/etc/itinv/env).');
  if (!safeEqual(typed.token.toUpperCase(), expected.toUpperCase())) {
    await new Promise((r) => setTimeout(r, 1000)); // perlambat tebakan
    return fail('Token setup salah.');
  }
  const appName = clean(typed.app_name, 60);
  const school = clean(typed.school_name, 80);
  if (!appName || !school) return fail('Nama aplikasi dan nama sekolah wajib diisi.');
  const pin = v('pin');
  if (!pinValidFormat(pin)) return fail('PIN harus 6 digit angka.');
  if (pin !== v('pin_confirm')) return fail('Ulangi PIN tidak sama.');

  const ok = await tx(async () => {
    if ((await value("SELECT value FROM settings WHERE key = 'setup_done'")) === '1') return false;
    await settingSet('app_name', appName);
    await settingSet('school_name', school);
    await settingSet('school_location', clean(typed.school_location, 60));
    await pinSet(pin);
    await seedLevels(); // jenjang bawaan; bisa diubah di Pengaturan > Jenjang
    await settingSet('setup_done', '1');
    return true;
  });
  if (!ok) return seeOther('/admin/login');
  await createSession('pin');
  await setFlash('Setup selesai. Selamat datang! Mulai dengan impor data guru/siswa/barang di Pengaturan > Impor / Ekspor.');
  return seeOther('/admin');
}
