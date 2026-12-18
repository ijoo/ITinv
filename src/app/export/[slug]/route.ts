// Ekspor CSV sesuai filter halaman Data <barang> dan Serah Terima: /export/<halaman>?<filter>.
import { VIEWER_DENIED, getSession } from '@/lib/auth';
import { csvResponse, exportRows, importTypes } from '@/lib/csv';
import { assignmentFilters, isFiltered, itemFilters } from '@/lib/filters';
import { seeOther } from '@/lib/form';
import { pageRoute } from '@/lib/routes';
import { today } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const session = await getSession();
  if (!session) return seeOther('/admin/login');
  if (session.role === 'viewer') return new Response(VIEWER_DENIED, { status: 403 });
  const { slug } = await ctx.params;
  const route = pageRoute(slug);
  const q = new URL(req.url).searchParams;
  const stamp = today().replace(/-/g, '');
  if (route?.view === 'items') {
    const f = itemFilters(route.cat, q);
    const [head, rows] = await exportRows(route.cat, f);
    return csvResponse(`inventory-${route.cat}${isFiltered(f) ? '-filter' : ''}-${stamp}.csv`, head, rows);
  }
  if (route?.view === 'assignments') {
    const f = assignmentFilters(route.cat, q);
    const [head, rows] = await exportRows(route.cat + '-assignments', f);
    const suffix = f.tab === 'all' ? '-riwayat' : '-dipinjam';
    return csvResponse(`inventory-${route.cat}-assignments${suffix}${isFiltered(f, ['tab', 'sort']) ? '-filter' : ''}-${stamp}.csv`, head, rows);
  }
  // Halaman Impor / Ekspor: /export/data?type=<jenis> (semua data) dan /export/template?type=<jenis> (templat kosong).
  const type = q.get('type') ?? '';
  const t = importTypes()[type];
  if (t && slug === 'data') {
    const [head, rows] = await exportRows(type);
    return csvResponse(`inventory-${type}-${stamp}.csv`, head, rows);
  }
  if (t && slug === 'template') return csvResponse(`templat-${type}.csv`, t.cols, []);
  return new Response('Tidak ditemukan', { status: 404 });
}
