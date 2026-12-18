// Root layout panel admin. Skrip (Bootstrap, SweetAlert2, ipeka.js, inventory.js) dimuat setelah React selesai
// hydrate, supaya perubahan DOM oleh skrip tidak bentrok dengan React.
import Script from 'next/script';
import { HeadLinks } from '@/components/head';
import { getSession } from '@/lib/auth';
import { uiTheme } from '@/lib/settings';
import { asset } from '@/lib/page';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [session, theme] = await Promise.all([getSession(), uiTheme()]);
  return (
    <html lang="id" className="ip-admin-page" data-theme={theme}>
      <head>
        <HeadLinks csrf={session?.csrf} />
      </head>
      <body>
        {children}
        <Script src={asset('vendor/app.js')} strategy="afterInteractive" />
      </body>
    </html>
  );
}
