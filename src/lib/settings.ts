// Pengaturan yang disimpan di tabel settings (diubah lewat wizard setup dan menu Pengaturan).
import { all, exec, value } from './db';

export async function setting(key: string): Promise<string | null> {
  return value<string>('SELECT value FROM settings WHERE key = ?', [key]);
}

export async function settings(keys: string[]): Promise<Record<string, string | null>> {
  const rows = await all<{ key: string; value: string }>('SELECT key, value FROM settings WHERE key = ANY(?::text[])', [keys]);
  const out: Record<string, string | null> = Object.fromEntries(keys.map((k) => [k, null]));
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export async function settingSet(key: string, val: string): Promise<void> {
  await exec('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, val]);
}

export interface Identity {
  appName: string;
  school: string;
  location: string;
}

/** Nama aplikasi dan sekolah (tampil di judul, sidebar, dan form cetak). */
export async function identity(): Promise<Identity> {
  const s = await settings(['app_name', 'school_name', 'school_location']);
  return {
    appName: s.app_name || 'Inventory IT',
    school: s.school_name || 'IPEKA BSD',
    location: s.school_location || 'BSD',
  };
}

/** Gaya popup (modal, konfirmasi, toast). 'modern' = css/popup.css + js/popup.js; 'classic' = tampilan sebelum v2.8.0. */
export const POPUP_STYLES: Record<string, string> = { modern: 'Modern', classic: 'Klasik' };

export async function popupStyle(): Promise<string> {
  const v = await setting('ui_popup');
  return v && Object.hasOwn(POPUP_STYLES, v) ? v : 'modern';
}

/** Gaya halaman login. 'modern' = components/login.tsx + css/login.css; 'classic' = tampilan sebelum v2.9.0. */
export const LOGIN_STYLES: Record<string, string> = { modern: 'Modern', classic: 'Klasik' };

export async function loginStyle(): Promise<string> {
  const v = await setting('ui_login').catch(() => null);
  return v && Object.hasOwn(LOGIN_STYLES, v) ? v : 'modern';
}

export async function setupDone(): Promise<boolean> {
  return (await setting('setup_done')) === '1';
}
