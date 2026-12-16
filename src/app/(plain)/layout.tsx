// Root layout halaman tanpa menu: login dan setup awal.
import Script from 'next/script';
import { HeadLinks } from '@/components/head';
import { asset } from '@/lib/page';

export const dynamic = 'force-dynamic';

export default function PlainLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <HeadLinks />
      </head>
      <body>
        {children}
        <Script src={asset('vendor/app.js')} strategy="afterInteractive" />
      </body>
    </html>
  );
}
