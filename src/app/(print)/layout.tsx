// Root layout halaman cetak (form serah terima, FPP).
import Script from 'next/script';
import { HeadLinks } from '@/components/head';
import { asset } from '@/lib/page';

export const dynamic = 'force-dynamic';

export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <HeadLinks />
      </head>
      <body className="hv-body">
        {children}
        <Script src={asset('vendor/print.js')} strategy="afterInteractive" />
      </body>
    </html>
  );
}
