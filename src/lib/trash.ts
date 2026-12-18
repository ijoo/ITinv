// Trash (Pengaturan > Trash): setiap data yang dihapus disalin utuh ke tabel trash di transaksi yang sama, lalu
// baru dihapus. Pulihkan = masukkan lagi baris itu dengan id yang sama dan sambungkan lagi tautannya. Disimpan
// TRASH_DAYS hari sejak dihapus, lalu dihapus permanen (kecuali Trash dikosongkan lebih dulu).
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { all, column, exec, one, tx, value } from './db';
import { actor } from './ctx';
import { CATEGORIES, REPAIRABLE_STATUS, type Cat } from './config';
import { InventoryError, now, own } from './util';

export const TRASH_DAYS = 30;

export type TrashKind = 'teacher' | 'student' | 'item' | 'model' | 'assignment' | 'repair' | 'level';

/** Jenis data: label, tabel, ekspresi label (alias x), dan urutan pulih (kecil dulu: induk sebelum anak). */
export const TRASH_KINDS: Record<TrashKind, { label: string; table: string; text: string; order: number }> = {
  level: { label: 'Jenjang', table: 'levels', order: 0, text: 'x.name::text' },
  model: { label: 'Master', table: 'item_models', order: 1, text: "TRIM(x.brand::text || ' ' || x.model::text) || COALESCE(' (' || x.year || ')', '')" },
  teacher: { label: 'Guru', table: 'teachers', order: 2, text: "x.name::text || COALESCE(' (' || x.nip || ')', '')" },
  student: { label: 'Siswa', table: 'students', order: 2, text: "x.name::text || COALESCE(' (' || x.nis || ')', '')" },
  item: { label: 'Barang', table: 'items', order: 3, text: "x.label::text || COALESCE(' · ' || NULLIF(TRIM(x.brand::text || ' ' || x.model::text), ''), '')" },
  assignment: {
    label: 'Serah terima', table: 'assignments', order: 4,
    text: `(SELECT i.label::text FROM items i WHERE i.id = x.item_id) || ' → ' || COALESCE((SELECT t.name::text FROM teachers t WHERE t.id = x.teacher_id),
      (SELECT s.name::text FROM students s WHERE s.id = x.student_id), x.deleted_name, '?') || ' (' || x.assigned_at ||
      CASE WHEN x.returned_at IS NULL THEN ', masih dipegang' ELSE ' s.d. ' || x.returned_at END || ')'`,
  },
  repair: { label: 'FPP', table: 'repairs', order: 5, text: "'FPP ' || x.fpp_no::text || ' · ' || x.item_label" },
};

/** Label jenis untuk tampilan, mis. "Laptop", "Master Chromebook", "Serah terima Laptop". */
export function trashKindLabel(kind: string, category: string): string {
  const k = own(TRASH_KINDS, kind) ? TRASH_KINDS[kind as TrashKind] : null;
  const cat = own(CATEGORIES, category) ? CATEGORIES[category as Cat].label : '';
  if (!k) return kind;
  if (kind === 'item') return cat || k.label;
  if (kind === 'repair') return k.label + (cat ? ' ' + cat : ' lain-lain');
  return cat ? k.label + ' ' + cat : k.label;
}

// ---------------------------------------------------------------- memindahkan ke trash

const batchStore = new AsyncLocalStorage<{ id: string; label: string }>();

/** Jalankan fn dengan semua penghapusan di dalamnya dikelompokkan (hapus massal / batal impor). */
export function trashBatch<T>(label: string, fn: () => Promise<T>): Promise<T> {
  return batchStore.run({ id: randomBytes(8).toString('hex'), label }, fn);
}

/**
 * Salin baris ke trash lalu hapus. Dipanggil di dalam tx() oleh fungsi hapus di inventory.ts / bulk.ts, setelah
 * aturan "boleh dihapus?" dicek. extra = tautan yang ikut diubah pemanggil (lihat trashRestore).
 */
export async function trashRecord(kind: TrashKind, id: number, extra: Record<string, unknown> = {}): Promise<boolean> {
  const k = TRASH_KINDS[kind];
  if (kind === 'model') {
    // items.model_id ikut kosong (ON DELETE SET NULL): ingat barangnya untuk disambungkan lagi.
    extra = { ...extra, items: await column<number>('SELECT id FROM items WHERE model_id = ?', [id]) };
  }
  const batch = batchStore.getStore();
  const n = await exec(
    `INSERT INTO trash (kind, category, record_id, label, data, extra, batch, batch_label, deleted_by)
     SELECT ?, ${['item', 'model', 'assignment', 'repair'].includes(kind) ? 'x.category' : "''"}, x.id, ${k.text}, to_jsonb(x), ?::text::jsonb, ?, ?, ?
     FROM ${k.table} x WHERE x.id = ?`,
    [kind, JSON.stringify(extra), batch?.id ?? null, batch?.label ?? '', actor(), id],
  );
  if (!n) return false;
  await exec(`DELETE FROM ${k.table} WHERE id = ?`, [id]);
  return true;
}

// ---------------------------------------------------------------- daftar

export interface TrashRow {
  id: number;
  kind: TrashKind;
  category: string;
  record_id: number;
  label: string;
  data: Record<string, unknown>;
  batch: string | null;
  batch_label: string;
  deleted_at: string;
  deleted_by: string;
  restored_at: string | null;
  restored_by: string;
  days_left: number;
}

export interface TrashFilter {
  state: 'deleted' | 'restored' | 'all';
  kind: string;
  q: string;
}

export function trashFilter(p: Record<string, string | undefined>): TrashFilter {
  const state = p.state === 'restored' || p.state === 'all' ? p.state : 'deleted';
  return { state, kind: own(TRASH_KINDS, p.kind) ? p.kind! : '', q: (p.q ?? '').trim().slice(0, 100) };
}

const LIVE = `deleted_at > now() - interval '${TRASH_DAYS} days'`;
const TIME = (col: string) => `to_char(${col} AT TIME ZONE current_setting('TimeZone'), 'YYYY-MM-DD HH24:MI')`;

/** Hapus permanen yang sudah lewat TRASH_DAYS hari. */
export async function trashPurge(): Promise<number> {
  return exec(`DELETE FROM trash WHERE NOT (${LIVE})`);
}

export async function trashList(f: TrashFilter, page: number, perPage: number): Promise<[TrashRow[], number]> {
  const params: unknown[] = [];
  const where = [LIVE];
  if (f.state === 'deleted') where.push('restored_at IS NULL');
  if (f.state === 'restored') where.push('restored_at IS NOT NULL');
  if (f.kind) { where.push('kind = ?'); params.push(f.kind); }
  if (f.q) { where.push("(label ILIKE ? OR batch_label ILIKE ? OR deleted_by ILIKE ?)"); const q = '%' + f.q.replace(/[\\%_]/g, '\\$&') + '%'; params.push(q, q, q); }
  const w = where.join(' AND ');
  const total = Number(await value(`SELECT COUNT(*) FROM trash WHERE ${w}`, params));
  const rows = await all<TrashRow>(
    `SELECT id, kind, category, record_id, label, data, batch, batch_label, deleted_by, restored_by,
       ${TIME('deleted_at')} AS deleted_at, ${TIME('restored_at')} AS restored_at,
       GREATEST(0, ${TRASH_DAYS} - FLOOR(EXTRACT(EPOCH FROM now() - deleted_at) / 86400))::int AS days_left
     FROM trash WHERE ${w} ORDER BY deleted_at DESC, id DESC LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`,
    params,
  );
  return [rows.map((r) => ({ ...r, data: obj(r.data) })), total];
}

/** Kelompok hapus massal / batal impor yang masih punya data belum dipulihkan. */
export async function trashBatches(): Promise<{ batch: string; batch_label: string; n: number; deleted_at: string; deleted_by: string }[]> {
  return all(`SELECT batch, MAX(batch_label) AS batch_label, COUNT(*)::int AS n, ${TIME('MAX(deleted_at)')} AS deleted_at, MAX(deleted_by) AS deleted_by
    FROM trash WHERE batch IS NOT NULL AND restored_at IS NULL AND ${LIVE} GROUP BY batch ORDER BY MAX(deleted_at) DESC LIMIT 20`);
}

export async function trashCount(): Promise<number> {
  return Number(await value(`SELECT COUNT(*) FROM trash WHERE restored_at IS NULL AND ${LIVE}`));
}

// ---------------------------------------------------------------- memulihkan

/** Pesan untuk bentrok unique saat memulihkan (nama constraint PostgreSQL → penjelasan). */
const CONFLICT: Record<string, string> = {
  items_label_key: 'labelnya sudah dipakai barang lain',
  items_serial: 'serial number-nya sudah dipakai barang lain',
  teachers_nip: 'NIP-nya sudah dipakai guru lain',
  teachers_email: 'emailnya sudah dipakai guru lain',
  students_nis: 'NIS-nya sudah dipakai siswa lain',
  students_email: 'emailnya sudah dipakai siswa lain',
  item_models_key: 'master yang sama sudah ada',
  repairs_fpp_no_key: 'No FPP-nya sudah dipakai FPP lain',
  levels_name_key: 'jenjang dengan nama sama sudah ada',
  assignments_open_item: 'barangnya sekarang sedang dipegang orang lain',
  assignments_open_teacher: 'gurunya sekarang sedang memegang barang lain di kategori ini',
  assignments_open_student: 'siswanya sekarang sedang memegang barang lain di kategori ini',
};

async function exists(table: string, id: unknown): Promise<boolean> {
  return id !== null && id !== undefined && !!(await value(`SELECT 1 FROM ${table} WHERE id = ?`, [id]));
}

async function restoreOne(t: TrashRow & { extra: Record<string, any> }): Promise<void> {
  const k = TRASH_KINDS[t.kind];
  const d = { ...t.data };
  const what = trashKindLabel(t.kind, t.category) + ' ' + t.label;
  if (await exists(k.table, t.record_id)) throw new InventoryError(what + ' sudah ada lagi (id sama).');
  let itemRepair: number | null = null;
  let itemAssign: number | null = null;
  if (t.kind === 'teacher' && !(await exists('levels', d.level_id))) {
    throw new InventoryError(what + ': jenjangnya sudah dihapus. Pulihkan jenjangnya dulu, atau buat lagi lalu coba ulang.');
  }
  if (t.kind === 'item' && !(await exists('item_models', d.model_id))) d.model_id = null;
  if (t.kind === 'assignment') {
    if (!(await exists('items', d.item_id))) throw new InventoryError(what + ': barangnya sudah dihapus. Pulihkan barangnya dulu.');
    for (const [col, table, label] of [['teacher_id', 'teachers', 'guru'], ['student_id', 'students', 'siswa']] as const) {
      if (d[col] !== null && !(await exists(table, d[col]))) throw new InventoryError(what + ': ' + label + ' pemegangnya sudah dihapus. Pulihkan dulu dari Trash.');
    }
    if (d.returned_at === null && t.extra.itemReset) {
      const status = await value<string>('SELECT status FROM items WHERE id = ?', [d.item_id]);
      if (status !== 'available') throw new InventoryError(what + ': barangnya sekarang tidak berstatus Tersedia, jadi peminjaman yang masih berjalan tidak bisa dipulihkan.');
      itemAssign = Number(d.item_id);
    }
  }
  if (t.kind === 'repair') {
    if (!(await exists('items', d.replacement_item_id))) d.replacement_item_id = null;
    if (!(await exists('items', d.item_id))) d.item_id = null;
    else if (d.finished_at === null) {
      const open = await value<string>('SELECT fpp_no::text FROM repairs WHERE item_id = ? AND finished_at IS NULL', [d.item_id]);
      if (open) throw new InventoryError(what + ': barangnya sedang diperbaiki dengan FPP ' + open + '.');
      const status = await value<string>('SELECT status FROM items WHERE id = ?', [d.item_id]);
      if (!REPAIRABLE_STATUS.includes(status ?? '')) throw new InventoryError(what + ': status barangnya sekarang tidak bisa diajukan perbaikan.');
      d.prev_status = status;
      itemRepair = Number(d.item_id);
    }
  }
  try {
    await exec(`INSERT INTO ${k.table} SELECT * FROM jsonb_populate_record(NULL::${k.table}, ?::text::jsonb)`, [JSON.stringify(d)]);
  } catch (e: any) {
    if (e?.code === '23505') throw new InventoryError(what + ' tidak bisa dipulihkan: ' + (CONFLICT[e.constraint_name] ?? 'bentrok dengan data yang sudah ada') + '.');
    if (e?.code === '23503') throw new InventoryError(what + ' tidak bisa dipulihkan: data terkaitnya sudah tidak ada.');
    throw e;
  }
  const ids = (x: unknown) => (Array.isArray(x) ? x.map(Number).filter(Number.isInteger) : []);
  if (t.kind === 'teacher' || t.kind === 'student') {
    const col = t.kind + '_id';
    await exec(`UPDATE assignments SET ${col} = ?, deleted_name = NULL, deleted_level = NULL WHERE id = ANY(?::int[]) AND teacher_id IS NULL AND student_id IS NULL`,
      [t.record_id, ids(t.extra.assignments)]);
  }
  if (t.kind === 'model') {
    await exec('UPDATE items SET model_id = ? WHERE id = ANY(?::int[]) AND model_id IS NULL', [t.record_id, ids(t.extra.items)]);
  }
  if (itemAssign) await exec("UPDATE items SET status = 'assigned', updated_at = ? WHERE id = ?", [now(), itemAssign]);
  if (itemRepair) await exec("UPDATE items SET status = 'repair', updated_at = ? WHERE id = ?", [now(), itemRepair]);
  await exec('UPDATE trash SET restored_at = now(), restored_by = ? WHERE id = ?', [actor(), t.id]);
}

/** Kolom jsonb dibaca driver sebagai teks: ubah ke objek. */
function obj(v: unknown): Record<string, any> {
  return typeof v === 'string' ? JSON.parse(v) : ((v as Record<string, any>) ?? {});
}

async function trashGet(where: string, params: unknown[]): Promise<(TrashRow & { extra: Record<string, any> })[]> {
  const rows = await all(`SELECT * FROM trash WHERE ${where} AND restored_at IS NULL AND ${LIVE}`, params);
  return rows.map((r) => ({ ...r, data: obj(r.data), extra: obj(r.extra) }) as TrashRow & { extra: Record<string, any> });
}

/** Pulihkan satu data. Mengembalikan teksnya untuk pesan. */
export async function trashRestore(id: number): Promise<string> {
  return tx(async () => {
    const [t] = await trashGet('id = ?', [id]);
    if (!t) throw new InventoryError('Data ini sudah dipulihkan, sudah dihapus permanen, atau lewat ' + TRASH_DAYS + ' hari.');
    await restoreOne(t);
    return trashKindLabel(t.kind, t.category) + ' ' + t.label;
  });
}

/** Pulihkan semua data satu kelompok hapus massal. Yang gagal dilewati dan dilaporkan. */
export async function trashRestoreBatch(batch: string): Promise<{ done: number; failed: string[] }> {
  const rows = (await trashGet('batch = ?', [batch])).sort((a, b) => TRASH_KINDS[a.kind].order - TRASH_KINDS[b.kind].order || Number(a.id) - Number(b.id));
  if (!rows.length) throw new InventoryError('Kelompok ini sudah dipulihkan atau sudah tidak ada di Trash.');
  const r = { done: 0, failed: [] as string[] };
  for (const t of rows) {
    try {
      await tx(() => restoreOne(t));
      r.done++;
    } catch (e) {
      if (!(e instanceof InventoryError)) throw e;
      r.failed.push(e.message);
    }
  }
  return r;
}

/** Hapus permanen satu data dari Trash. */
export async function trashForget(id: number): Promise<string | null> {
  const row = await one<{ label: string; kind: string; category: string }>('DELETE FROM trash WHERE id = ? RETURNING label, kind, category', [id]);
  return row ? trashKindLabel(row.kind, row.category) + ' ' + row.label : null;
}

/** Kosongkan Trash: semua data terhapus dan riwayat pulihnya dihapus permanen. */
export async function trashEmpty(): Promise<number> {
  return exec('DELETE FROM trash');
}
