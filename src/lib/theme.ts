// Tema tampilan (pengaturan ui_theme). Fungsi murni, tanpa database, agar bisa dipakai layout dan diuji.
//
// Semua tema selain 'classic' adalah varian Modern: <html data-theme="modern"> sehingga popup.css, js/popup.js,
// login modern, dan dashboard modern aktif. Variannya ditandai atribut tambahan:
//   dark    → data-bs-theme="dark"     (mode gelap bawaan Bootstrap + css/theme-dark.css)
//   auto    → data-color="auto"        (skrip di <head> memasang data-bs-theme="dark" bila sistem gelap)
//   compact → data-density="compact"   (css/theme-compact.css)

export const THEMES: Record<string, string> = {
  modern: 'Modern',
  compact: 'Modern Kompak',
  dark: 'Modern Gelap',
  auto: 'Modern Otomatis (ikut terang/gelap perangkat)',
  classic: 'Klasik',
};

export function isModern(theme: string): boolean {
  return theme !== 'classic';
}

export type ThemeAttrs = {
  'data-theme': 'modern' | 'classic';
  'data-bs-theme'?: 'dark';
  'data-color'?: 'auto';
  'data-density'?: 'compact';
};

export function themeAttrs(theme: string): ThemeAttrs {
  if (!isModern(theme)) return { 'data-theme': 'classic' };
  const a: ThemeAttrs = { 'data-theme': 'modern' };
  if (theme === 'dark') a['data-bs-theme'] = 'dark';
  if (theme === 'auto') a['data-color'] = 'auto';
  if (theme === 'compact') a['data-density'] = 'compact';
  return a;
}

/** Skrip inline untuk tema Otomatis: dijalankan di <head> sebelum halaman tergambar agar tidak berkedip terang. */
export const AUTO_THEME_SCRIPT =
  "try{if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.setAttribute('data-bs-theme','dark')}catch(e){}";
