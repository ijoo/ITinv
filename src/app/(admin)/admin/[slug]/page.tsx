// Halaman daftar yang memakai tampilan bersama: guru/siswa, barang per kategori, master, serah terima, lacak, perbaikan.
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/auth';
import { readParams, type SearchParams } from '@/lib/page';
import { pageRoute } from '@/lib/routes';
import { AssignmentsView } from '@/views/assignments';
import { ItemsView } from '@/views/items';
import { ModelsView } from '@/views/models';
import { PeopleView } from '@/views/people';
import { RepairsView } from '@/views/repairs';
import { TrackView } from '@/views/track';

export default async function ListPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: SearchParams }) {
  const { slug } = await params;
  const route = pageRoute(slug);
  if (!route) notFound();
  const session = await requireStaff('/admin/' + slug);
  const p = await readParams(searchParams);
  switch (route.view) {
    case 'people': return <PeopleView ptype={route.ptype} params={p} session={session} />;
    case 'items': return <ItemsView cat={route.cat} params={p} session={session} />;
    case 'models': return <ModelsView cat={route.cat} session={session} />;
    case 'assignments': return <AssignmentsView cat={route.cat} params={p} session={session} />;
    case 'track': return <TrackView cat={route.cat} params={p} session={session} />;
    case 'repairs': return <RepairsView group={route.group} params={p} session={session} />;
  }
}
