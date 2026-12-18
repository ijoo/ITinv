// Pengaturan yang disimpan di tabel settings (diubah lewat wizard setup dan menu Pengaturan).
import { all, exec, value } from './db';
import { THEMES } from './theme';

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

/**
 * Tema tampilan (daftar dan atribut <html>-nya di lib/theme.ts). Varian Modern memakai css/popup.css, css/login.css,
 * css/dashboard.css, css/theme-dark.css, css/theme-compact.css, js/popup.js, components/login.tsx,
 * admin/dashboard-modern.tsx; 'classic' = tampilan sebelum v2.8.0.
 * Dulu dua pengaturan terpisah (ui_popup, ui_login); nilainya dipakai bila ui_theme belum pernah disimpan.
 */
export { THEMES };

export async function uiTheme(): Promise<string> {
  try {
    const s = await settings(['ui_theme', 'ui_popup', 'ui_login']);
    const v = s.ui_theme ?? (s.ui_popup === 'classic' && s.ui_login === 'classic' ? 'classic' : null);
    return v && Object.hasOwn(THEMES, v) ? v : 'modern';
  } catch {
    return 'classic';
  }
}

export async function setupDone(): Promise<boolean> {
  return (await setting('setup_done')) === '1';
}
