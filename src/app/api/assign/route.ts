// Simpan peminjaman dari modal Pinjamkan. 409 + conflict bila perlu persetujuan (pindahkan / kembalikan barang lama).
import { actorOf, setFlash } from '@/lib/auth';
import { ASSIGN_CATS, type Cat } from '@/lib/config';
import { runAs } from '@/lib/ctx';
import { apiSession } from '@/lib/form';
import { inventoryAssign } from '@/lib/inventory';
import { InventoryError } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await apiSession(req);
  if (session instanceof Response) return session;
  const input = await req.json().catch(() => ({}));
  const cat = String(input?.cat ?? '');
  if (!ASSIGN_CATS.includes(cat as Cat)) return Response.json({ error: 'Kategori tidak dikenal.' }, { status: 422 });
  try {
    const result = await runAs(actorOf(session), () => inventoryAssign(cat, input));
    await setFlash(result.message);
    return Response.json({ ok: true, ...result });
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    return Response.json({ error: e.message, conflict: e.conflict, ...(e.data ?? {}) }, { status: e.conflict ? 409 : 422 });
  }
}
