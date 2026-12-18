// Isi <head> bersama: ikon, CSS Bootstrap + Remix Icon + IPEKA, dan token CSRF untuk skrip.
import { asset } from '@/lib/page';

export function HeadLinks({ csrf }: { csrf?: string }) {
  return (
    <>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="theme-color" content="#034EA2" />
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
    </>
  );
}
