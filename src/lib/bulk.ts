// Pengaturan > Hapus Massal (khusus login PIN): batalkan impor CSV dan hapus banyak data sekaligus dengan filter.
// Data yang punya riwayat dilewati (dilaporkan), FPP tidak termasuk. Pratinjau = transaksi yang dibatalkan.
// Port dari IT/app/bulk.php. Sebelum menghapus, salinan database dibuat (pg_dump) oleh route handler.
import { all, exec, one, tx } from './db';
import { actor } from './ctx';
import { HOLDERS, ITEM_STATUS } from './config';
import { importType, importTypes } from './csv';
import { assignmentDelete, itemStatusLabel, type Row } from './inventory';
import { trashBatch, trashRecord } from './trash';
import { InventoryError, addDays, clean, fmtDate, int, isDate, likeWords, now, own, str } from './util';

const BULK_SAMPLE = 20;
const BULK_SKIP_SAMPLE = 50;

export interface BulkFilter {
  from: string;
  to: string;
  source: string;
  q: string;
  status: string;
  cohort: number | '';
  level: number | '';
  batch: number | '';
}

/** Urutan hapus: serah terima dulu (agar barang/orangnya bebas riwayat), lalu barang, master, orang. */
export function bulkOrder(): string[] {
  const types = importTypes();
  const rank: Record<string, number> = { assignments: 0, items: 1, models: 2, person: 3 };
  return Object.keys(types).sort((a, b) => rank[types[a].kind] - rank[types[b].kind]);
}

export function bulkFilter(input: Record<string, unknown>): BulkFilter {
  const date = (v: unknown) => (isDate(str(v).trim()) ? str(v).trim() : '');
  return {
    from: date(input.from),
    to: date(input.to),
    source: ['import', 'manual'].includes(str(input.source)) ? str(input.source) : '',
    q: clean(input.q, 100),
    status: clean(input.status, 20),
    cohort: int(input.cohort) || '',
    level: int(input.level) || '',
    batch: int(input.batch) || '',
  };
}

export function bulkStatusOptions(target: string): Record<string, string> {
  const t = importType(target);
  if (t.kind === 'person') return Object.fromEntries(Object.entries(HOLDERS[t.ptype!].status).map(([k, s]) => [k, s[0]]));
  if (t.kind === 'items') return Object.fromEntries(Object.keys(ITEM_STATUS).map((k) => [k, itemStatusLabel(k, t.cat!)]));
  if (t.kind === 'assignments') return { open: 'Masih dipegang', returned: 'Sudah kembali' };
  return {};
}

/** Data yang cocok dengan filter: [id, teks, alasan dilewati|null]. */
async function bulkRows(target: string, f: BulkFilter): Promise<[number, string, string | null][]> {
  const t = importType(target);
  const params: unknown[] = [];
  const where: string[] = [];
  let from: string, label: string, skip: string;
  if (t.kind === 'person') {
    const h = HOLDERS[t.ptype!];
    from = `FROM ${h.table} x`;
    label = `x.name::text || CASE WHEN x.${h.code} IS NOT NULL THEN ' (' || x.${h.code} || ')' ELSE '' END`;
    skip = `CASE WHEN EXISTS (SELECT 1 FROM assignments a WHERE a.${h.col} = x.id) THEN 'Punya riwayat peminjaman' END`;
    where.push(likeWords(['x.name', 'x.' + h.code, 'x.email'], f.q, params));
    if (h.status[f.status]) { where.push('x.status = ?'); params.push(f.status); }
    if (t.ptype === 'student' && f.cohort) { where.push('x.cohort = ?'); params.push(f.cohort); }
    if (t.ptype === 'teacher' && f.level) { where.push('x.level_id = ?'); params.push(f.level); }
  } else if (t.kind === 'items') {
    from = 'FROM items x';
    label = "x.label::text || ' · ' || TRIM(x.brand::text || ' ' || x.model::text)";
    skip = `CASE WHEN EXISTS (SELECT 1 FROM assignments a WHERE a.item_id = x.id) THEN 'Punya riwayat serah terima'
      WHEN EXISTS (SELECT 1 FROM repairs r WHERE r.item_id = x.id OR r.replacement_item_id = x.id) THEN 'Punya riwayat perbaikan (FPP)' END`;
    where.push('x.category = ?');
    params.push(t.cat);
    where.push(likeWords(['x.label', 'x.serial', 'x.brand', 'x.model', 'x.room'], f.q, params));
    if (own(ITEM_STATUS, f.status)) { where.push('x.status = ?'); params.push(f.status); }
  } else if (t.kind === 'models') {
    from = 'FROM item_models x';
    label = "TRIM(x.brand::text || ' ' || x.model::text) || CASE WHEN x.year IS NOT NULL THEN ' (' || x.year || ')' ELSE '' END";
    skip = 'NULL';
    where.push('x.category = ?');
    params.push(t.cat);
    where.push(likeWords(['x.brand', 'x.model', 'x.processor'], f.q, params));
  } else {
    from = 'FROM assignments x JOIN items i ON i.id = x.item_id LEFT JOIN teachers t ON t.id = x.teacher_id LEFT JOIN students s ON s.id = x.student_id';
    label = "i.label::text || ' → ' || COALESCE(t.name::text, s.name::text, x.deleted_name, '?') || ' (' || x.assigned_at || CASE WHEN x.returned_at IS NULL THEN ', masih dipegang' ELSE ' s.d. ' || x.returned_at END || ')'";
    skip = 'NULL';
    where.push('x.category = ?');
    params.push(t.cat);
    where.push(likeWords(['i.label', 'i.serial', 't.name', 's.name', 'x.deleted_name'], f.q, params));
    if (f.status === 'open') where.push('x.returned_at IS NULL');
    else if (f.status === 'returned') where.push('x.returned_at IS NOT NULL');
  }
  if (f.from) { where.push('x.created_at >= ?::date'); params.push(f.from); }
  if (f.to) { where.push('x.created_at < ?::date'); params.push(addDays(f.to, 1)); }
  if (f.batch) { where.push('x.import_batch_id = ?'); params.push(f.batch); }
  else if (f.source === 'import') where.push('x.import_batch_id IS NOT NULL');
  else if (f.source === 'manual') where.push('x.import_batch_id IS NULL');
  const rows = await all(`SELECT x.id, ${label} AS label, ${skip} AS skip ${from} WHERE ${where.join(' AND ')} ORDER BY x.id`, params);
  return rows.map((r) => [r.id, r.label, r.skip]);
}

async function bulkDeleteRow(target: string, id: number): Promise<void> {
  const t = importType(target);
  if (t.kind === 'assignments') await assignmentDelete(id);
  else if (t.kind === 'items') await trashRecord('item', id);
  else if (t.kind === 'models') await trashRecord('model', id);
  else await trashRecord(t.ptype === 'teacher' ? 'teacher' : 'student', id);
}

export interface BulkTargetResult {
  deleted: number;
  skipped: number;
  sample: string[];
  skips: [string, string][];
}
export interface BulkResult {
  targets: Record<string, BulkTargetResult>;
  deleted: number;
  skipped: number;
}

class BulkPreview extends Error {}

/**
 * Hapus massal beberapa jenis (urut bulkOrder()) dalam satu transaksi. apply false = pratinjau.
 * expect = jumlah dari pratinjau; bila berbeda, dibatalkan.
 */
export async function bulkDelete(targets: string[], f: BulkFilter, apply: boolean, expect: number | null = null, after?: (r: BulkResult) => Promise<void>): Promise<BulkResult> {
  const result: BulkResult = { targets: {}, deleted: 0, skipped: 0 };
  const ordered = bulkOrder().filter((t) => targets.includes(t));
  try {
    await tx(async () => {
      for (const target of ordered) {
        const r: BulkTargetResult = { deleted: 0, skipped: 0, sample: [], skips: [] };
        for (const [id, label, skip] of await bulkRows(target, f)) {
          if (skip !== null) {
            r.skipped++;
            if (r.skips.length < BULK_SKIP_SAMPLE) r.skips.push([label, skip]);
            continue;
          }
          await bulkDeleteRow(target, id);
          r.deleted++;
          if (r.sample.length < BULK_SAMPLE) r.sample.push(label);
        }
        if (r.deleted || r.skipped) result.targets[target] = r;
        result.deleted += r.deleted;
        result.skipped += r.skipped;
      }
      if (!apply) throw new BulkPreview();
      if (expect !== null && expect !== result.deleted) {
        throw new InventoryError('Data berubah sejak pratinjau (' + expect + ' menjadi ' + result.deleted + '). Tidak ada yang dihapus; periksa pratinjau lagi.');
      }
      if (after) await after(result);
    });
  } catch (e) {
    if (!(e instanceof BulkPreview)) throw e;
  }
  return result;
}

// ---------------------------------------------------------------- riwayat impor

export async function importBatchGet(id: number): Promise<Row | null> {
  return id ? one('SELECT * FROM import_batches WHERE id = ?', [id]) : null;
}

/** Impor terbaru, dengan jumlah baris yang masih ada dari impor itu. */
export async function importBatchesRecent(limit = 50): Promise<Row[]> {
  const left = ['teachers', 'students', 'item_models', 'items', 'assignments'].map((t) => `(SELECT COUNT(*) FROM ${t} WHERE import_batch_id = b.id)`).join(' + ');
  return all(`SELECT b.*, (${left}) AS remaining FROM import_batches b ORDER BY b.id DESC LIMIT ${limit}`);
}

/** Batalkan impor: hapus semua baris yang dibuat impor itu (semua jenis), dengan aturan lewati yang sama. */
export async function importUndo(batchId: number, apply: boolean, expect: number | null = null): Promise<BulkResult> {
  const batch = await importBatchGet(batchId);
  if (!batch) throw new InventoryError('Riwayat impor tidak ditemukan.');
  if (apply && batch.undone_at !== null) throw new InventoryError('Impor ini sudah dibatalkan pada ' + fmtDate(batch.undone_at) + '.');
  const f = bulkFilter({ batch: batchId });
  return bulkDelete(bulkOrder(), f, apply, expect, async (r) => {
    await exec('UPDATE import_batches SET undone_at = ?, undone_by = ?, undo_note = ? WHERE id = ?',
      [now(), actor(), r.deleted + ' dihapus' + (r.skipped ? ', ' + r.skipped + ' dilewati karena punya riwayat' : ''), batchId]);
  });
}
