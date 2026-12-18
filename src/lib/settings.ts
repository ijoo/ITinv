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

/** Tema tampilan (pengaturan ui_theme); daftar dan atribut <html>-nya di lib/theme.ts. Nilai tak dikenal → Modern. */
export { THEMES };

export async function uiTheme(): Promise<string> {
  try {
    const v = await setting('ui_theme');
    return v && Object.hasOwn(THEMES, v) ? v : 'modern';
  } catch {
    return 'modern';
  }
}

export async function setupDone(): Promise<boolean> {
  return (await setting('setup_done')) === '1';
}
