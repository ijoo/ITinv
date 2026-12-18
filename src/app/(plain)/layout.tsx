// Root layout halaman tanpa menu: login dan setup awal.
import Script from 'next/script';
import { HeadLinks } from '@/components/head';
import { asset } from '@/lib/page';
import { uiTheme } from '@/lib/settings';
import { themeAttrs } from '@/lib/theme';

export const dynamic = 'force-dynamic';

export default async function PlainLayout({ children }: { children: React.ReactNode }) {
  const theme = await uiTheme();
  return (
    <html lang="id" {...themeAttrs(theme)} suppressHydrationWarning>
      <head>
        <HeadLinks theme={theme} />
      </head>
      <body>
        {children}
        <Script src={asset('vendor/app.js')} strategy="afterInteractive" />
      </body>
    </html>
  );
}
