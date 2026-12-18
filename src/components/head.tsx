// Isi <head> bersama: ikon, CSS Bootstrap + Remix Icon + IPEKA, token CSRF untuk skrip, dan skrip tema Otomatis.
import { asset } from '@/lib/page';
import { AUTO_THEME_SCRIPT } from '@/lib/theme';

export function HeadLinks({ csrf, theme }: { csrf?: string; theme?: string }) {
  return (
    <>
      {theme === 'auto' ? <script dangerouslySetInnerHTML={{ __html: AUTO_THEME_SCRIPT }} /> : null}
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="theme-color" content={theme === 'dark' ? '#0B1220' : '#034EA2'} />
      <meta name="robots" content="noindex, nofollow" />
      {csrf ? <meta name="csrf-token" content={csrf} /> : null}
      <link rel="icon" href={asset('images/favicon-192.png')} />
      <link rel="stylesheet" href={asset('vendor/bootstrap/bootstrap.min.css')} />
      <link rel="stylesheet" href={asset('vendor/remixicon/remixicon.css')} />
      <link rel="stylesheet" href={asset('css/ipeka.css')} />
      <link rel="stylesheet" href={asset('css/site.css')} />
      <link rel="stylesheet" href={asset('css/popup.css')} />
      <link rel="stylesheet" href={asset('css/login.css')} />
      <link rel="stylesheet" href={asset('css/dashboard.css')} />
      <link rel="stylesheet" href={asset('css/theme-dark.css')} />
      <link rel="stylesheet" href={asset('css/theme-compact.css')} />
    </>
  );
}
