// Simpan permintaan perbaikan (FPP): dari popup Perbaikan di daftar barang, atau Perbaikan > Lain-Lain
// (other = 1, barang di luar data; id > 0 = ubah). Jawaban berisi alamat halaman cetak A5.
import { actorOf } from '@/lib/auth';
import { runAs } from '@/lib/ctx';
import { apiSession } from '@/lib/form';
import { repairCreate, repairGet, repairOtherSave } from '@/lib/inventory';
import { InventoryError, int } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await apiSession(req);
  if (session instanceof Response) return session;
  const input = await req.json().catch(() => ({}));
  try {
    const other = !!input?.other;
    const edit = other && int(input.id) > 0;
    const id = await runAs(actorOf(session), () => (other ? repairOtherSave(int(input.id), input) : repairCreate(input)));
    const r = (await repairGet(id))!;
    return Response.json({ ok: true, id, url: '/admin/fpp?id=' + id, message: 'FPP ' + r.fpp_no + ' untuk ' + r.item_label + (edit ? ' diubah.' : ' disimpan.') });
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    return Response.json({ error: e.message }, { status: 422 });
  }
}
