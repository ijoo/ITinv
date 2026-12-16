// Autocomplete di panel admin: ?type=holder|item|model&cat=laptop|chromebook&q=
import { ASSIGN_CATS, CATEGORIES, type Cat } from '@/lib/config';
import { apiSession } from '@/lib/form';
import { itemPublic, itemsSearch, modelsSearch, peopleSearch, personPublic } from '@/lib/inventory';
import { specText } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await apiSession(req);
  if (session instanceof Response) return session;
  const u = new URL(req.url).searchParams;
  const cat = u.get('cat') ?? '';
  if (!ASSIGN_CATS.includes(cat as Cat)) return Response.json({ error: 'Kategori tidak dikenal.' }, { status: 400 });
  const ptype = CATEGORIES[cat as Cat].holder!;
  const q = u.get('q') ?? '';
  let results: unknown[];
  switch (u.get('type')) {
    case 'holder': results = (await peopleSearch(ptype, q)).map((p) => personPublic(ptype, p)); break;
    case 'item': results = (await itemsSearch(cat, q)).map(itemPublic); break;
    case 'model':
      results = (await modelsSearch(cat, q)).map((m) => ({
        id: m.id, brand: m.brand, model: m.model, processor: m.processor, ram_gb: m.ram_gb, storage_gb: m.storage_gb, year: m.year, spec: specText(m),
      }));
      break;
    default: return Response.json({ error: 'Jenis pencarian tidak dikenal.' }, { status: 400 });
  }
  return Response.json({ results }, { headers: { 'Cache-Control': 'no-store' } });
}
