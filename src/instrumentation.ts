// Error yang tidak tertangani di halaman / API dicatat ke Pengaturan > Log (selain ke journalctl).
import type { Instrumentation } from 'next';

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { logEvent, errorDetail } = await import('./lib/log');
  const e = err as Error & { digest?: string };
  await logEvent('error', 'server', (e.message || 'Error tanpa pesan').split('\n')[0],
    `${request.method} ${request.path}\nRute: ${context.routePath} (${context.routeType})` + (e.digest ? `\nDigest: ${e.digest}` : '') + '\n\n' + errorDetail(e),
    { actor: '', ip: String(request.headers['x-real-ip'] ?? '') });
};
