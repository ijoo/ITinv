import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // Halaman cetak dan unduhan CSV dibuat di server; tidak ada gambar yang perlu dioptimasi.
  images: { unoptimized: true },
  serverExternalPackages: ['postgres'],
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    }];
  },
};

export default config;
