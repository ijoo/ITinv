// Inventory: jenjang, guru, siswa, master, barang, peminjaman (serah terima), dan perbaikan (FPP).
// Port dari IT/app/inventory.php. Semua perubahan yang menyentuh lebih dari satu tabel berjalan di tx().
import { all, column, exec, insert, marks, one, tx, value } from './db';
import { actor } from './ctx';
import { setting } from './settings';
import { trashRecord } from './trash';
import {
  CATEGORIES, GRADES, HOLDERS, ITEM_STATUS, LAST_GRADE, MANUAL_STATUS, PER_PAGE, REPAIRABLE_STATUS, REPAIR_GROUPS,
  REPAIR_OTHER, RETURN_STATUS, SEARCH_LIMIT, HANDOVER_PRINT_LIMIT, ASSIGN_CATS, catCfg, catHas, typeLabel,
  type Cat, type HolderType, type RepairGroup,
} from './config';
import {
  InventoryError, clean, cleanCode, cleanCohort, cleanDate, cleanEmail, cleanGb, cleanLines, cleanRequired, cleanYear,
  fmtDate, int, isDate, len, likePrefix, likeWords, nameCase, now, own, specText, str, today,
} from './util';

export type Row = Record<string, any>;
export type Filters = Record<string, string | number>;

// ---------------------------------------------------------------- teks tampilan

/** "Nama (SH - Aktif)", "Nama (Resign)", "Nama (Keluar)", atau "Nama (dihapus)". */
export function holderText(name: string, status: string, level: string | null): string {
  const tail = status === 'resign' ? 'Resign' : status === 'left' ? 'Keluar' : status === 'deleted' ? 'dihapus'
    : ((level ?? '') + ' - Aktif').replace(/^[\s-]+|[\s-]+$/g, '');
  return name + ' (' + tail + ')';
}

/** Label status barang: "Tersedia" untuk barang pinjaman, "Aktif" untuk periferal. */
export function itemStatusLabel(status: string, cat = 'laptop'): string {
  if (status === 'available' && CATEGORIES[cat as Cat]?.kind === 'peripheral') return 'Aktif';
  return ITEM_STATUS[status]?.[0] ?? status;
}

export function studentClassText(grade: unknown, cohort: unknown): string {
  return [grade ? 'Kelas ' + int(grade) : '', cohort ? 'Angkatan ' + int(cohort) : ''].filter(Boolean).join(' · ');
}

export function cleanGrade(v: unknown): number | null {
  const s = str(v).trim();
  if (s === '') return null;
  if (!/^\d{1,2}$/.test(s) || !GRADES.includes(Number(s))) {
    throw new InventoryError('Kelas harus ' + GRADES[0] + '–' + LAST_GRADE + '.');
  }
  return Number(s);
}

// ---------------------------------------------------------------- jenjang

export async function levelsAll(): Promise<Row[]> {
  return all('SELECT l.*, l.name::text AS name, (SELECT COUNT(*) FROM teachers t WHERE t.level_id = l.id) AS teachers FROM levels l ORDER BY l.sort, l.name');
}

async function levelNextSort(): Promise<number> {
  return Number(await value('SELECT COALESCE(MAX(sort), 0) + 10 FROM levels'));
}

export async function levelSave(id: number, input: Row): Promise<void> {
  const name = cleanRequired(input.name, 30, 'Nama jenjang');
  const sort = Math.max(0, Math.min(9999, int(input.sort)));
  await tx(async () => {
    if (await value('SELECT 1 FROM levels WHERE name = ? AND id <> ?', [name, id])) {
      throw new InventoryError('Jenjang ' + name + ' sudah ada.');
    }
    if (id) {
      await exec('UPDATE levels SET name = ?, sort = ? WHERE id = ?', [name, sort, id]);
    } else {
      await exec('INSERT INTO levels (name, sort) VALUES (?, ?)', [name, sort || (await levelNextSort())]);
    }
  });
}

export async function levelDelete(id: number): Promise<void> {
  await tx(async () => {
    const n = Number(await value('SELECT COUNT(*) FROM teachers WHERE level_id = ?', [id]));
    if (n) throw new InventoryError('Jenjang masih dipakai ' + n + ' guru. Pindahkan ke jenjang lain dulu.');
    await trashRecord('level', id);
  });
}

/** id jenjang dari nama (dipakai impor); dibuat bila belum ada. */
export async function levelIdByName(name: string, create: boolean): Promise<number | null> {
  name = clean(name, 30);
  if (name === '') return null;
  const id = await value<number>('SELECT id FROM levels WHERE name = ?', [name]);
  if (id !== null) return id;
  if (!create) return null;
  return insert('INSERT INTO levels (name, sort) VALUES (?, ?)', [name, await levelNextSort()]);
}

/** Isi jenjang bawaan sekali (jenjang yang dihapus admin tidak muncul lagi). */
export async function seedLevels(): Promise<void> {
  await tx(async () => {
    if ((await setting('levels_seeded')) !== null) return;
    for (const [i, name] of DEFAULT_LEVELS_LIST.entries()) {
      await exec('INSERT INTO levels (name, sort) VALUES (?, ?) ON CONFLICT (name) DO NOTHING', [name, (i + 1) * 10]);
    }
    await exec("INSERT INTO settings (key, value) VALUES ('levels_seeded', '1') ON CONFLICT (key) DO NOTHING");
  });
}
const DEFAULT_LEVELS_LIST = ['KG', 'EL', 'JH', 'SH', 'Staff', 'Leader'];

// ---------------------------------------------------------------- guru dan siswa

export function holderCfg(type: string) {
  const h = HOLDERS[type as HolderType];
  if (!h) throw new InventoryError('Jenis pengguna tidak dikenal.');
  return h;
}

/** Join dan kolom "level": guru = nama jenjang; siswa = "Angkatan 2025". */
export function personLevel(type: string): [string, string] {
  return type === 'teacher'
    ? ['LEFT JOIN levels l ON l.id = p.level_id', 'l.name::text']
    : ['', "CASE WHEN p.cohort IS NOT NULL THEN 'Angkatan ' || p.cohort END"];
}

/** Ekspresi "level" pemegang di query barang/riwayat (alias t, s, l). */
const HOLDER_LEVEL = "COALESCE(l.name::text, CASE WHEN s.cohort IS NOT NULL THEN 'Angkatan ' || s.cohort END)";

export async function personGet(type: string, id: number): Promise<Row | null> {
  const h = holderCfg(type);
  const [join, level] = personLevel(type);
  return one(`SELECT p.*, p.name::text AS name, p.email::text AS email, ${level} AS level FROM ${h.table} p ${join} WHERE p.id = ?`, [id]);
}

/** Simpan guru/siswa. Mengembalikan id. Kolom yang tidak ada di input dipertahankan (untuk impor). */
export async function personSave(type: string, id: number, input: Row): Promise<number> {
  const h = holderCfg(type);
  return tx(async () => {
    const old = id ? await personGet(type, id) : null;
    if (id && !old) throw new InventoryError(h.label + ' tidak ditemukan.');
    const inp: Row = { ...(old ?? {}), ...input };
    const data: Row = {
      name: nameCase(cleanRequired(inp.name, 100, 'Nama lengkap')),
      [h.code]: cleanCode(inp[h.code], 30, h.code_label),
      email: cleanEmail(inp.email),
      status: own(h.status, inp.status) ? inp.status : 'active',
      note: clean(inp.note, 300),
    };
    if (type === 'student') {
      data.cohort = cleanCohort(inp.cohort);
      data.grade = cleanGrade(inp.grade);
    } else {
      data.level_id = int(inp.level_id);
      if (!data.level_id || !(await value('SELECT 1 FROM levels WHERE id = ?', [data.level_id]))) {
        throw new InventoryError('Pilih jenjang mengajar.');
      }
    }
    for (const [col, label] of [[h.code, h.code_label], ['email', 'Email']]) {
      if (data[col] === null) continue;
      const other = await value<string>(`SELECT name::text FROM ${h.table} WHERE ${col} = ? AND id <> ?`, [data[col], id]);
      if (other !== null) throw new InventoryError(label + ' ' + data[col] + ' sudah dipakai ' + other + '.');
    }
    data.updated_at = now();
    const cols = Object.keys(data);
    if (old) {
      await exec(`UPDATE ${h.table} SET ${cols.map((c) => c + ' = ?').join(', ')} WHERE id = ?`, [...Object.values(data), id]);
      return id;
    }
    data.created_at = now();
    return insert(`INSERT INTO ${h.table} (${Object.keys(data).join(', ')}) VALUES (${marks(Object.keys(data).length)})`, Object.values(data));
  });
}

/** Hapus guru/siswa: hanya yang Resign/Keluar dan tidak sedang memegang barang. Riwayat menyimpan salinan nama. */
export async function personDelete(type: string, id: number): Promise<void> {
  const h = holderCfg(type);
  await tx(async () => {
    const p = await personGet(type, id);
    if (!p) return;
    if (p.status !== h.out) {
      throw new InventoryError(p.name + ' masih berstatus Aktif. Hanya ' + h.label.toLowerCase() + ' berstatus ' + h.status[h.out][0] + ' yang bisa dihapus.');
    }
    const open = await value<string>(`SELECT i.label::text FROM assignments a JOIN items i ON i.id = a.item_id WHERE a.${h.col} = ? AND a.returned_at IS NULL`, [id]);
    if (open) throw new InventoryError(p.name + ' masih tercatat memegang ' + open + '. Catat pengembaliannya dulu.');
    const history = await column<number>(`SELECT id FROM assignments WHERE ${h.col} = ?`, [id]);
    await exec(`UPDATE assignments SET deleted_name = ?, deleted_level = ?, ${h.col} = NULL WHERE ${h.col} = ?`, [p.name, p.level, id]);
    await trashRecord(type === 'teacher' ? 'teacher' : 'student', id, { assignments: history });
  });
}

/** FROM + WHERE daftar guru/siswa, dengan barang yang sedang dipegang (a, i). */
function peopleFrom(type: string, f: Filters, params: unknown[]): string {
  const h = holderCfg(type);
  const where = [likeWords(['p.name', 'p.' + h.code, 'p.email'], str(f.q), params)];
  if (type === 'teacher' && f.level) {
    where.push('p.level_id = ?');
    params.push(int(f.level));
  }
  if (h.status[str(f.status)]) {
    where.push('p.status = ?');
    params.push(f.status);
  }
  if (f.holding === '1') where.push('a.id IS NOT NULL');
  else if (f.holding === '0') where.push('a.id IS NULL');
  for (const col of ['grade', 'cohort'] as const) {
    if (type === 'student' && f[col]) {
      if (f[col] === 'none') {
        where.push(`p.${col} IS NULL`);
      } else {
        where.push(`p.${col} = ?`);
        params.push(int(f[col]));
      }
    }
  }
  return `FROM ${h.table} p
    ${personLevel(type)[0]}
    LEFT JOIN assignments a ON a.${h.col} = p.id AND a.returned_at IS NULL AND a.category = '${h.cat}'
    LEFT JOIN items i ON i.id = a.item_id
    WHERE ${where.join(' AND ')}`;
}

/** Daftar guru/siswa dengan barang yang sedang dipegang. [baris, total] */
export async function peoplePage(type: string, f: Filters, page: number): Promise<[Row[], number]> {
  const h = holderCfg(type);
  const params: unknown[] = [];
  const from = peopleFrom(type, f, params);
  const total = Number(await value('SELECT COUNT(*) ' + from, params));
  const rows = await all(
    `SELECT p.*, p.name::text AS name, p.email::text AS email, ${personLevel(type)[1]} AS level, a.id AS assignment_id, a.assigned_at AS since,
       i.id AS item_id, i.label::text AS item_label, (SELECT COUNT(*) FROM assignments x WHERE x.${h.col} = p.id) AS history ${from}
     ORDER BY p.name, p.id LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}`,
    params,
  );
  return [rows, total];
}

/** Semua id hasil filter (aksi massal "pilih semua hasil filter"). */
export async function peopleIds(type: string, f: Filters): Promise<number[]> {
  const params: unknown[] = [];
  return (await column<number>('SELECT p.id ' + peopleFrom(type, f, params), params)).map(Number);
}

/** Jumlah orang hasil filter yang masih memegang barang. */
export async function peopleHolding(type: string, f: Filters): Promise<number> {
  const params: unknown[] = [];
  return Number(await value('SELECT COUNT(*) ' + peopleFrom(type, f, params) + ' AND a.id IS NOT NULL', params));
}

export async function cohortsAll(): Promise<number[]> {
  return (await column<number>('SELECT DISTINCT cohort FROM students WHERE cohort IS NOT NULL ORDER BY cohort DESC')).map(Number);
}

function personLookupSql(type: string): string {
  const h = holderCfg(type);
  const [join, level] = personLevel(type);
  return `SELECT p.id, p.name::text AS name, p.${h.code} AS code, p.email::text AS email, p.status, ${level} AS level,
      ${type === 'student' ? 'p.cohort, p.grade' : 'NULL::int AS cohort, NULL::int AS grade'},
      i.id AS item_id, i.label::text AS item_label, a.assigned_at AS since
    FROM ${h.table} p
    ${join}
    LEFT JOIN assignments a ON a.${h.col} = p.id AND a.returned_at IS NULL AND a.category = '${h.cat}'
    LEFT JOIN items i ON i.id = a.item_id`;
}

export async function personLookup(type: string, id: number): Promise<Row | null> {
  return id ? one(personLookupSql(type) + ' WHERE p.id = ?', [id]) : null;
}

/** Untuk autocomplete dan Lacak: nama, NIP/NIS, atau email. */
export async function peopleSearch(type: string, q: string, limit = SEARCH_LIMIT): Promise<Row[]> {
  const h = holderCfg(type);
  q = clean(q, 100);
  if (q === '') return [];
  const params: unknown[] = [];
  const where = likeWords(['p.name', 'p.' + h.code, 'p.email'], q, params);
  params.push(q, q, q, likePrefix(q));
  return all(
    `${personLookupSql(type)} WHERE ${where}
     ORDER BY (p.name = ? OR p.${h.code} = ? OR p.email = ?) DESC, (p.name::text ILIKE ? ESCAPE '\\') DESC, p.status, p.name
     LIMIT ${limit}`,
    params,
  );
}

export interface BulkResult {
  done: number;
  skipped: number;
  returned: number;
  graduated?: number;
  reasons: string[];
}

/**
 * Aksi massal guru/siswa. op: out (Resign/Keluar), active, delete; siswa: promote, set_grade, return.
 * returnDevices: barang yang masih dipegang dicatat kembali hari ini (Tersedia) saat diset Resign/Keluar.
 */
export async function peopleBulk(type: string, idsIn: unknown[], op: string, returnDevices: boolean, opts: Row = {}): Promise<BulkResult> {
  const h = holderCfg(type);
  const ids = [...new Set(idsIn.map(int).filter(Boolean))];
  if (!ids.length) throw new InventoryError('Pilih minimal satu ' + h.label.toLowerCase() + '.');
  const studentOps = ['promote', 'set_grade', 'return'];
  if (!['out', 'active', 'delete', ...studentOps].includes(op) || (studentOps.includes(op) && type !== 'student')) {
    throw new InventoryError('Aksi tidak dikenal.');
  }
  if (op === 'promote') return studentsPromote(ids, returnDevices);
  if (op === 'set_grade') return studentsSetGrade(ids, cleanGrade(opts.grade));
  if (op === 'return') return studentsReturn(ids, opts);
  return tx(async () => {
    const result: BulkResult = { done: 0, skipped: 0, returned: 0, reasons: [] };
    const outLabel = h.status[h.out][0];
    for (const id of ids) {
      const p = await personGet(type, id);
      if (!p) continue;
      if (op === 'delete') {
        try {
          await personDelete(type, id);
          result.done++;
        } catch (e) {
          if (!(e instanceof InventoryError)) throw e;
          result.skipped++;
          if (result.reasons.length < 3) result.reasons.push(e.message);
        }
        continue;
      }
      const status = op === 'out' ? h.out : 'active';
      if (p.status !== status) {
        await exec(`UPDATE ${h.table} SET status = ?, updated_at = ? WHERE id = ?`, [status, now(), id]);
        result.done++;
      } else {
        result.skipped++;
      }
      if (op === 'out' && returnDevices) {
        const open = await openAssignment(h.col, id, h.cat);
        if (open) {
          await closeAssignment(open, today(), 'Dikembalikan karena ' + outLabel.toLowerCase(), 'available');
          result.returned++;
        }
      }
    }
    return result;
  });
}

/**
 * Naik kelas: kelas terakhir lulus (Keluar, kelas dikosongkan), lainnya +1. Kelas tujuan harus kosong dari siswa
 * Aktif yang tidak ikut dinaikkan; diproses dari kelas tertinggi. Bila ada yang masih terisi, tidak ada yang diubah.
 */
async function studentsPromote(ids: number[], returnDevices: boolean): Promise<BulkResult> {
  const h = holderCfg('student');
  return tx(async () => {
    const result: BulkResult = { done: 0, graduated: 0, skipped: 0, returned: 0, reasons: [] };
    const byGrade = new Map<number, number[]>();
    const rows = await all<{ id: number; grade: number | null; status: string }>('SELECT id, grade, status FROM students WHERE id = ANY(?::int[])', [ids]);
    for (const r of rows) {
      if (r.status !== 'active' || r.grade === null) {
        result.skipped++;
        continue;
      }
      byGrade.set(r.grade, [...(byGrade.get(r.grade) ?? []), r.id]);
    }
    const t = now();
    for (const grade of [...byGrade.keys()].sort((a, b) => b - a)) {
      const list = byGrade.get(grade)!;
      if (grade >= LAST_GRADE) {
        for (const id of list) {
          await exec("UPDATE students SET status = 'left', grade = NULL, updated_at = ? WHERE id = ?", [t, id]);
          result.graduated!++;
          if (returnDevices) {
            const open = await openAssignment(h.col, id, h.cat);
            if (open) {
              await closeAssignment(open, today(), 'Dikembalikan karena lulus', 'available');
              result.returned++;
            }
          }
        }
        continue;
      }
      const target = grade + 1;
      const busy = Number(await value("SELECT COUNT(*) FROM students WHERE grade = ? AND status = 'active'", [target]));
      if (busy) {
        throw new InventoryError('Kelas ' + target + ' masih berisi ' + busy + ' siswa aktif. Naikkan' + (target === LAST_GRADE ? ' (luluskan)' : '')
          + ' kelas ' + target + ' dulu, baru kelas ' + grade + ' bisa naik. Tidak ada data yang diubah.');
      }
      await exec('UPDATE students SET grade = ?, updated_at = ? WHERE id = ANY(?::int[])', [target, t, list]);
      result.done += list.length;
    }
    return result;
  });
}

/** Ubah kelas (koreksi, isi awal, tinggal kelas). null = kosongkan. */
async function studentsSetGrade(ids: number[], grade: number | null): Promise<BulkResult> {
  return tx(async () => {
    const result: BulkResult = { done: 0, skipped: 0, returned: 0, reasons: [] };
    for (const id of ids) {
      const n = await exec('UPDATE students SET grade = ?::int, updated_at = ? WHERE id = ? AND grade IS DISTINCT FROM ?::int', [grade, now(), id, grade]);
      if (n) result.done++;
      else result.skipped++;
    }
    return result;
  });
}

/** Kembalikan Chromebook siswa terpilih: tanggal, status setelah kembali, kondisi sama untuk semua. */
async function studentsReturn(ids: number[], input: Row): Promise<BulkResult> {
  const h = holderCfg('student');
  const date = cleanDate(input.returned_at, 'Tanggal kembali');
  const inp = { returned_at: date, condition_in: input.condition_in ?? '', status_after: input.status_after ?? 'available' };
  return tx(async () => {
    const result: BulkResult = { done: 0, skipped: 0, returned: 0, reasons: [] };
    for (const id of ids) {
      const open = await openAssignment(h.col, id, h.cat);
      if (!open) {
        result.skipped++;
        continue;
      }
      if (date < open.assigned_at) {
        result.skipped++;
        if (result.reasons.length < 3) result.reasons.push(open.label + ': tanggal kembali sebelum tanggal serah (' + fmtDate(open.assigned_at) + ')');
        continue;
      }
      await inventoryReturn(open.id, inp);
      result.done++;
    }
    return result;
  });
}

/** Ringkasan untuk dialog naik kelas dengan "semua hasil filter". */
export async function studentsFilterSummary(f: Filters): Promise<Row> {
  const params: unknown[] = [];
  const from = peopleFrom('student', f, params);
  return (await one(
    `SELECT COUNT(*) FILTER (WHERE p.status = 'active' AND p.grade = ${LAST_GRADE}) AS graduate,
       COUNT(*) FILTER (WHERE p.status = 'active' AND p.grade = ${LAST_GRADE} AND a.id IS NOT NULL) AS graduate_holding,
       COUNT(*) FILTER (WHERE p.status <> 'active' OR p.grade IS NULL) AS no_promote ${from}`,
    params,
  )) ?? {};
}

// ---------------------------------------------------------------- master (laptop, Chromebook)

const MODEL_COLS = 'm.id, m.category, m.brand::text AS brand, m.model::text AS model, m.processor, m.ram_gb, m.storage_gb, m.year, m.note, m.created_at, m.updated_at, m.import_batch_id';

export async function modelGet(id: number): Promise<Row | null> {
  return one(`SELECT ${MODEL_COLS} FROM item_models m WHERE m.id = ?`, [id]);
}

/** Spesifikasi dari isian, sesuai kolom kategori. */
export function specInput(cat: string, input: Row) {
  const spec = catHas(cat, 'spec');
  return {
    brand: cleanRequired(input.brand, 60, 'Brand'),
    model: catHas(cat, 'model') ? cleanRequired(input.model, 80, typeLabel(cat)) : '',
    processor: spec ? clean(input.processor, 80) : '',
    ram_gb: spec ? cleanGb(input.ram_gb, 'RAM') : null,
    storage_gb: spec ? cleanGb(input.storage_gb, 'Storage') : null,
    year: cleanYear(input.year),
  };
}

export async function modelFind(cat: string, brand: string, model: string, year: number | null): Promise<Row | null> {
  return one(`SELECT ${MODEL_COLS} FROM item_models m WHERE m.category = ? AND m.brand = ? AND m.model = ? AND COALESCE(m.year, 0) = ?::int`, [cat, brand, model, year ?? 0]);
}

export async function modelSave(cat: string, id: number, input: Row): Promise<number> {
  return tx(async () => {
    const old = id ? await modelGet(id) : null;
    if (id && (!old || old.category !== cat)) throw new InventoryError('Master tidak ditemukan.');
    const inp = { ...(old ?? {}), ...input };
    const spec = specInput(cat, inp);
    const note = clean(inp.note, 300);
    const same = await modelFind(cat, spec.brand, spec.model, spec.year);
    if (same && same.id !== id) {
      throw new InventoryError('Master ' + spec.brand + ' ' + spec.model + (spec.year ? ' tahun ' + spec.year : '') + ' sudah ada.');
    }
    const values = [spec.brand, spec.model, spec.processor, spec.ram_gb, spec.storage_gb, spec.year, note, now()];
    if (old) {
      await exec('UPDATE item_models SET brand = ?, model = ?, processor = ?, ram_gb = ?, storage_gb = ?, year = ?, note = ?, updated_at = ? WHERE id = ?', [...values, id]);
      return id;
    }
    return insert('INSERT INTO item_models (category, brand, model, processor, ram_gb, storage_gb, year, note, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [cat, ...values, now()]);
  });
}

export async function modelDelete(cat: string, id: number): Promise<void> {
  await tx(async () => {
    if (await value('SELECT 1 FROM item_models WHERE id = ? AND category = ?', [id, cat])) await trashRecord('model', id);
  });
}

export async function modelsAll(cat: string): Promise<Row[]> {
  return all(
    `SELECT ${MODEL_COLS}, (SELECT COUNT(*) FROM items i WHERE i.model_id = m.id) AS items
     FROM item_models m WHERE m.category = ? ORDER BY COALESCE(m.year, 0) DESC, m.brand, m.model`,
    [cat],
  );
}

export async function modelsSearch(cat: string, q: string, limit = SEARCH_LIMIT): Promise<Row[]> {
  q = clean(q, 100);
  const params: unknown[] = [cat];
  const where = likeWords(['brand', 'model', 'processor', "COALESCE(year::text, '')"], q, params);
  return all(
    `SELECT id, brand::text AS brand, model::text AS model, processor, ram_gb, storage_gb, year FROM item_models
     WHERE category = ? AND ${where} ORDER BY COALESCE(year, 0) DESC, brand, model LIMIT ${limit}`,
    params,
  );
}

// ---------------------------------------------------------------- barang

const ITEM_JOIN = `FROM items i
  LEFT JOIN assignments a ON a.item_id = i.id AND a.returned_at IS NULL
  LEFT JOIN teachers t ON t.id = a.teacher_id
  LEFT JOIN students s ON s.id = a.student_id
  LEFT JOIN levels l ON l.id = t.level_id`;
const ITEM_COLUMNS = `i.id, i.category, i.label::text AS label, i.serial::text AS serial, i.brand::text AS brand, i.model::text AS model,
  i.processor, i.ram_gb, i.storage_gb, i.year, i.room::text AS room, i.model_id, i.status, i.note, i.created_at, i.updated_at, i.import_batch_id,
  a.id AS assignment_id, a.assigned_at AS since, COALESCE(a.teacher_id, a.student_id) AS holder_id,
  COALESCE(t.name, s.name)::text AS holder_name, COALESCE(t.nip, s.nis) AS holder_code, COALESCE(t.status, s.status) AS holder_status,
  ${HOLDER_LEVEL} AS holder_level, s.cohort AS holder_cohort, s.grade AS holder_grade,
  (SELECT COUNT(*) FROM repairs rp WHERE rp.item_id = i.id) AS repair_count`;

export async function itemGet(id: number): Promise<Row | null> {
  return id ? one(`SELECT ${ITEM_COLUMNS} ${ITEM_JOIN} WHERE i.id = ?`, [id]) : null;
}

/** Simpan barang. Mengembalikan id. Kolom yang tidak ada di input dipertahankan (untuk impor). */
export async function itemSave(cat: string, id: number, input: Row): Promise<number> {
  const c = catCfg(cat);
  return tx(async () => {
    const old = id ? await itemGet(id) : null;
    if (id && (!old || old.category !== cat)) throw new InventoryError(c.label + ' tidak ditemukan.');
    const inp: Row = { ...(old ?? {}), ...input };
    const label = cleanCode(inp.label, 40, 'Label');
    if (label === null) throw new InventoryError('Label wajib diisi.');
    const serial = cleanCode(inp.serial, 60, 'Serial number');
    const spec = specInput(cat, inp);
    const room = catHas(cat, 'room') ? clean(inp.room, 60) : '';
    const note = clean(inp.note, 300);
    let modelId: number | null = c.kind === 'assign' ? int(inp.model_id) || null : null;
    if (modelId && (await modelGet(modelId))?.category !== cat) modelId = null;
    const status = str(inp.status ?? 'available') || 'available';
    if (old && old.status === 'repair') {
      if (status !== 'repair') {
        throw new InventoryError(c.label + ' ' + old.label + ' sedang diperbaiki. Statusnya berubah saat perbaikan diselesaikan di menu Perbaikan.');
      }
    } else if (old && old.status === 'assigned') {
      if (status !== 'assigned') {
        throw new InventoryError(c.label + ' ' + old.label + ' masih dipegang ' + old.holder_name + '. Catat pengembaliannya dulu di Serah Terima sebelum mengubah statusnya.');
      }
    } else if (!MANUAL_STATUS.includes(status)) {
      throw new InventoryError(status === 'repair' ? 'Status Perbaikan diatur lewat tombol Perbaikan.' : 'Status Dipinjam diatur lewat Serah Terima.');
    }
    for (const [col, v] of [['label', label], ['serial', serial]] as const) {
      if (v === null) continue;
      const other = await one(`SELECT label::text AS label, category FROM items WHERE ${col} = ? AND id <> ?`, [v, id]);
      if (other) {
        const owner = CATEGORIES[other.category as Cat]?.label ?? 'barang';
        throw new InventoryError(col === 'label'
          ? 'Label ' + other.label + ' sudah dipakai ' + owner + (other.category === cat ? ' lain' : '') + '.'
          : 'Serial number ' + v + ' sudah tercatat di ' + owner + ' ' + other.label + '.');
      }
    }
    const values = [label, serial, spec.brand, spec.model, spec.processor, spec.ram_gb, spec.storage_gb, spec.year, room, modelId, status, note, now()];
    if (old) {
      await exec('UPDATE items SET label = ?, serial = ?, brand = ?, model = ?, processor = ?, ram_gb = ?, storage_gb = ?, year = ?, room = ?, model_id = ?, status = ?, note = ?, updated_at = ? WHERE id = ?', [...values, id]);
      return id;
    }
    return insert('INSERT INTO items (category, label, serial, brand, model, processor, ram_gb, storage_gb, year, room, model_id, status, note, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [cat, ...values, now()]);
  });
}

export async function itemDelete(cat: string, id: number): Promise<void> {
  const c = catCfg(cat);
  await tx(async () => {
    if (await value('SELECT 1 FROM assignments WHERE item_id = ?', [id])) {
      throw new InventoryError(c.label + ' ini punya riwayat peminjaman, jadi tidak dihapus agar riwayatnya tetap utuh. Ubah statusnya menjadi Dihapuskan.');
    }
    if (await value('SELECT 1 FROM repairs WHERE item_id = ? OR replacement_item_id = ?', [id, id])) {
      throw new InventoryError(c.label + ' ini punya riwayat perbaikan (FPP), jadi tidak dihapus agar riwayatnya tetap utuh. Ubah statusnya menjadi Dihapuskan.');
    }
    if (await value('SELECT 1 FROM items WHERE id = ? AND category = ?', [id, cat])) await trashRecord('item', id);
  });
}

/** FROM + WHERE daftar barang satu kategori dengan filter halaman Data (dipakai daftar dan ekspor). */
export function itemsFrom(cat: string, f: Filters, params: unknown[]): string {
  params.push(cat);
  const where = ['i.category = ?', likeWords(['i.label', 'i.serial', 'i.brand', 'i.model', 'i.processor', 'i.room', 't.name', 's.name'], str(f.q), params)];
  if (own(ITEM_STATUS, str(f.status))) {
    where.push('i.status = ?');
    params.push(f.status);
  } else if (f.status === 'problem') {
    where.push("i.status IN ('broken', 'lost')");
  }
  if (f.year) {
    where.push('i.year = ?');
    params.push(int(f.year));
  }
  if (f.level) {
    where.push('t.level_id = ?');
    params.push(int(f.level));
  }
  for (const col of ['brand', 'room']) {
    if (str(f[col]) !== '') {
      where.push(`i.${col} = ?`);
      params.push(str(f[col]));
    }
  }
  return ITEM_JOIN + ' WHERE ' + where.join(' AND ');
}

export const ITEM_SORTS = ['label', 'brand', 'holder'];

export function itemsOrder(f: Filters): string {
  const sort = str(f.sort);
  const dir = sort.startsWith('-') ? ' DESC' : '';
  switch (sort.replace(/^-/, '')) {
    case 'brand': return `i.brand${dir}, i.model${dir}, i.label`;
    case 'holder': return `COALESCE(t.name, s.name) IS NULL, COALESCE(t.name, s.name)${dir}, i.label`;
    default: return `i.label${dir}`;
  }
}

/** Nilai ?sort= yang sah, atau '' bila tidak sah atau sama dengan urutan bawaan. */
export function sortParam(v: unknown, keys: string[], def: string): string {
  const s = str(v);
  return keys.includes(s.replace(/^-/, '')) && s !== def && (s.match(/-/g) ?? []).length <= 1 ? s : '';
}

export async function itemsPage(cat: string, f: Filters, page: number): Promise<[Row[], number]> {
  const params: unknown[] = [];
  const from = itemsFrom(cat, f, params);
  const total = Number(await value('SELECT COUNT(*) ' + from, params));
  const rows = await all(`SELECT ${ITEM_COLUMNS} ${from} ORDER BY ${itemsOrder(f)} LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}`, params);
  return [rows, total];
}

export async function itemsForExport(cat: string, f: Filters | null): Promise<Row[]> {
  const params: unknown[] = [];
  const from = f === null ? (params.push(cat), ITEM_JOIN + ' WHERE i.category = ?') : itemsFrom(cat, f, params);
  return all(`SELECT ${ITEM_COLUMNS} ${from} ORDER BY ${itemsOrder(f ?? {})}`, params);
}

export async function itemsSearch(cat: string, q: string, limit = SEARCH_LIMIT): Promise<Row[]> {
  q = clean(q, 100);
  if (q === '') return [];
  const params: unknown[] = [cat];
  const where = likeWords(['i.label', 'i.serial', 'i.brand', 'i.model'], q, params);
  params.push(q, q, likePrefix(q));
  return all(
    `SELECT ${ITEM_COLUMNS} ${ITEM_JOIN} WHERE i.category = ? AND ${where}
     ORDER BY (i.label = ? OR i.serial = ?) DESC, (i.label::text ILIKE ? ESCAPE '\\') DESC, i.label LIMIT ${limit}`,
    params,
  );
}

/** Pilihan filter di daftar barang. */
export async function itemFacets(cat: string): Promise<{ brands: string[]; years: number[]; rooms: string[] }> {
  const [brands, years, rooms] = await Promise.all([
    column<string>("SELECT DISTINCT brand::text FROM items WHERE category = ? AND brand <> '' ORDER BY 1", [cat]),
    column<number>('SELECT DISTINCT year FROM items WHERE category = ? AND year IS NOT NULL ORDER BY year DESC', [cat]),
    column<string>("SELECT DISTINCT room::text FROM items WHERE category = ? AND room <> '' ORDER BY 1", [cat]),
  ]);
  return { brands, years, rooms };
}

/** Semua ruangan yang pernah diisi (saran isian ruangan). */
export async function roomsAll(): Promise<string[]> {
  return column<string>("SELECT DISTINCT room::text FROM items WHERE room <> '' ORDER BY 1 LIMIT 500");
}

// ---------------------------------------------------------------- peminjaman (serah terima)

const ASSIGN_JOIN = `FROM assignments a
  JOIN items i ON i.id = a.item_id
  LEFT JOIN teachers t ON t.id = a.teacher_id
  LEFT JOIN students s ON s.id = a.student_id
  LEFT JOIN levels l ON l.id = t.level_id`;
const ASSIGN_COLUMNS = `a.*, i.label::text AS label, i.serial::text AS serial, i.brand::text AS brand, i.model::text AS model, i.processor,
  i.ram_gb, i.storage_gb, i.year, i.status AS item_status,
  COALESCE(a.teacher_id, a.student_id) AS holder_id, COALESCE(t.name::text, s.name::text, a.deleted_name) AS holder_name,
  COALESCE(t.nip, s.nis) AS holder_code, COALESCE(t.status, s.status, 'deleted') AS holder_status,
  COALESCE(${HOLDER_LEVEL}, a.deleted_level) AS level, s.cohort, s.grade`;

export async function assignmentGet(id: number): Promise<Row | null> {
  return one(`SELECT ${ASSIGN_COLUMNS} ${ASSIGN_JOIN} WHERE a.id = ?`, [id]);
}

function assignColumn(col: string): string {
  if (!['item_id', 'teacher_id', 'student_id'].includes(col)) throw new Error('Kolom tidak dikenal.');
  return col;
}

export async function openAssignment(col: string, id: number, category: string): Promise<Row | null> {
  return one(`SELECT ${ASSIGN_COLUMNS} ${ASSIGN_JOIN} WHERE a.${assignColumn(col)} = ? AND a.category = ? AND a.returned_at IS NULL`, [id, category]);
}

/** Riwayat lain milik barang yang bertumpuk dengan rentang [from, to). Bersentuhan di satu tanggal tidak dihitung. */
export async function assignmentOverlap(itemId: number, from: string, to: string | null, except: number[] = []): Promise<Row | null> {
  const skip = except.length ? ` AND a.id NOT IN (${except.map((x) => int(x)).join(',')})` : '';
  return one(
    `SELECT ${ASSIGN_COLUMNS} ${ASSIGN_JOIN} WHERE a.item_id = ?
       AND ?::date < COALESCE(a.returned_at, '9999-12-31') AND a.assigned_at < ?::date${skip} ORDER BY a.assigned_at DESC LIMIT 1`,
    [itemId, from, to ?? '9999-12-31'],
  );
}

export async function closeAssignment(a: Row, date: string, condition: string, returnStatus: string): Promise<void> {
  await exec('UPDATE assignments SET returned_at = ?, condition_in = ?, return_status = ?, returned_by = ? WHERE id = ? AND returned_at IS NULL', [date, condition, returnStatus, actor(), a.id]);
  if (!['transfer', 'replaced'].includes(returnStatus)) {
    // Barang yang sedang diperbaiki tetap berstatus Perbaikan walau peminjamannya ditutup.
    await exec("UPDATE items SET status = ?, updated_at = ? WHERE id = ? AND status <> 'repair'", [returnStatus, now(), a.item_id]);
  }
}

/** Guru/siswa dari id terpilih, atau orang baru dari isian holder{name,code,level_id,cohort,grade}. */
async function resolveHolder(type: string, input: Row): Promise<[Row, boolean]> {
  const h = holderCfg(type);
  const id = int(input.holder_id);
  if (id) {
    const person = await personGet(type, id);
    if (!person) throw new InventoryError(h.label + ' tidak ditemukan. Muat ulang halaman.');
    return [person, false];
  }
  const nw: Row = input.holder ?? {};
  const name = cleanRequired(nw.name, 100, 'Nama ' + h.label.toLowerCase());
  const code = cleanCode(nw.code, 30, h.code_label);
  if (code !== null) {
    const other = await value<string>(`SELECT name::text FROM ${h.table} WHERE ${h.code} = ?`, [code]);
    if (other !== null) throw new InventoryError(h.code_label + ' ' + code + ' sudah tercatat atas nama ' + other + '. Pilih dari daftar saran.');
  }
  if (code === null && (await value(`SELECT 1 FROM ${h.table} WHERE name = ?`, [name]))) {
    throw new InventoryError(h.label + ' bernama ' + name + ' sudah ada. Pilih dari daftar saran, atau isi ' + h.code_label + ' bila memang orang yang berbeda.');
  }
  const data: Row = { name, [h.code]: code, status: 'active', ...(type === 'student' ? { cohort: nw.cohort ?? '', grade: nw.grade ?? '' } : { level_id: nw.level_id ?? 0 }) };
  return [(await personGet(type, await personSave(type, 0, data)))!, true];
}

/** Barang dari id terpilih, atau barang baru dari isian item{...}. */
async function resolveItem(cat: string, input: Row): Promise<[Row, boolean]> {
  const c = catCfg(cat);
  const id = int(input.item_id);
  if (id) {
    const item = await itemGet(id);
    if (!item || item.category !== cat) throw new InventoryError(c.label + ' tidak ditemukan. Muat ulang halaman.');
    return [item, false];
  }
  const newId = await itemSave(cat, 0, { status: 'available', ...(input.item ?? {}) });
  return [(await itemGet(newId))!, true];
}

/**
 * Pinjamkan barang (laptop ke guru, Chromebook ke siswa). Melempar InventoryError dengan conflict 'item_held' /
 * 'holder_holds' bila perlu persetujuan (pindahkan dari pemegang lain / kembalikan barang lama orang itu).
 */
export async function inventoryAssign(cat: string, input: Row): Promise<{ id: number; message: string }> {
  const c = catCfg(cat);
  if (c.kind !== 'assign') throw new InventoryError(c.label + ' tidak dipinjamkan ke orang.');
  const type = c.holder!;
  const h = holderCfg(type);
  const date = cleanDate(input.assigned_at, 'Tanggal serah');
  const conditionOut = clean(input.condition_out, 200);
  const note = clean(input.note, 300);
  const transfer = !!input.transfer;
  const returnOld = !!input.return_old;
  const what = c.label;
  const who = h.label.toLowerCase();

  return tx(async () => {
    const [person, newPerson] = await resolveHolder(type, input);
    const [item, newItem] = await resolveItem(cat, input);
    if (person.status === h.out) {
      throw new InventoryError(person.name + ' berstatus ' + h.status[h.out][0] + '. Ubah statusnya di Data ' + h.label + ' bila memang aktif lagi.');
    }
    if (!['available', 'assigned'].includes(item.status)) {
      throw new InventoryError(what + ' ' + item.label + ' berstatus ' + ITEM_STATUS[item.status][0] + '. Ubah statusnya di Data ' + what + ' dulu bila sudah bisa dipakai.');
    }
    const held = await openAssignment('item_id', item.id, cat);
    if (held && held.holder_id === person.id) {
      throw new InventoryError(what + ' ' + item.label + ' sudah dipegang ' + person.name + ' sejak ' + fmtDate(held.assigned_at) + '.');
    }
    if (held && !transfer) {
      throw new InventoryError(
        what + ' ' + item.label + ' masih dipegang ' + holderText(held.holder_name, held.holder_status, held.level) + ' sejak ' + fmtDate(held.assigned_at) + '.',
        'item_held', { holder: held.holder_name, since: fmtDate(held.assigned_at) },
      );
    }
    const old = await openAssignment(h.col, person.id, cat);
    if (old && !returnOld) {
      throw new InventoryError(
        person.name + ' masih memegang ' + what + ' ' + old.label + '. Satu ' + who + ' hanya boleh memegang satu ' + what + '.',
        'holder_holds', { label: old.label, since: fmtDate(old.assigned_at) },
      );
    }
    for (const prev of [held, old]) {
      if (prev && date < prev.assigned_at) {
        throw new InventoryError('Tanggal serah tidak boleh sebelum ' + fmtDate(prev.assigned_at) + ', tanggal ' + prev.label + ' dipinjamkan ke ' + prev.holder_name + '.');
      }
    }
    const except = [held?.id, old?.id].filter(Boolean) as number[];
    const clash = await assignmentOverlap(item.id, date, null, except);
    if (clash) {
      throw new InventoryError('Tanggal serah bertumpuk dengan riwayat ' + what + ' ini: dipegang ' + clash.holder_name + ' sampai ' + fmtDate(clash.returned_at) + '.');
    }
    if (held) await closeAssignment(held, date, '', 'transfer');
    if (old) await closeAssignment(old, date, '', 'available');
    const id = await insert(
      `INSERT INTO assignments (item_id, ${h.col}, category, kind, assigned_at, condition_out, note, created_by, created_at) VALUES (?, ?, ?, 'pinjam', ?, ?, ?, ?, ?)`,
      [item.id, person.id, cat, date, conditionOut, note, actor(), now()],
    );
    await exec("UPDATE items SET status = 'assigned', updated_at = ? WHERE id = ?", [now(), item.id]);
    const notes = [
      newPerson ? who + ' baru ditambahkan' : '',
      newItem ? what + ' baru ditambahkan' : '',
      held ? 'dipindahkan dari ' + held.holder_name : '',
      old ? old.label + ' dikembalikan' : '',
    ].filter(Boolean);
    return { id, message: what + ' ' + item.label + ' dipinjamkan ke ' + person.name + '.' + (notes.length ? ' (' + notes.join(', ') + ')' : '') };
  });
}

/** Catat pengembalian: tanggal, kondisi, dan status barang setelahnya. */
export async function inventoryReturn(id: number, input: Row): Promise<Row> {
  const date = cleanDate(input.returned_at, 'Tanggal kembali');
  const condition = clean(input.condition_in, 200);
  const status = RETURN_STATUS.includes(str(input.status_after)) ? str(input.status_after) : 'available';
  return tx(async () => {
    const a = await assignmentGet(id);
    if (!a || a.returned_at !== null) throw new InventoryError('Peminjaman ini sudah selesai atau tidak ditemukan.');
    if (date < a.assigned_at) throw new InventoryError('Tanggal kembali tidak boleh sebelum tanggal serah (' + fmtDate(a.assigned_at) + ').');
    await closeAssignment(a, date, condition, status);
    return a;
  });
}

/** Hapus catatan peminjaman yang salah input. Bila masih berjalan, barang kembali Tersedia. */
export async function assignmentDelete(id: number): Promise<void> {
  await tx(async () => {
    const a = await assignmentGet(id);
    if (!a) return;
    const itemReset = a.returned_at === null && a.item_status === 'assigned';
    await trashRecord('assignment', id, { itemReset });
    if (itemReset) {
      await exec("UPDATE items SET status = 'available', updated_at = ? WHERE id = ?", [now(), a.item_id]);
    }
  });
}

/** FROM + WHERE daftar peminjaman satu kategori dengan filter halaman Serah Terima. */
export function assignmentsFrom(cat: string, f: Filters, params: unknown[]): string {
  const h = holderCfg(catCfg(cat).holder!);
  params.push(cat);
  const where = ['a.category = ?', likeWords(['i.label', 'i.serial', 'i.brand', 'i.model', 't.name', 's.name', 't.nip', 's.nis', 'a.deleted_name'], str(f.q), params)];
  if ((f.tab || 'open') === 'open') where.push('a.returned_at IS NULL');
  if (f.level) {
    where.push('t.level_id = ?');
    params.push(int(f.level));
  }
  if (own(h.status, str(f.hstatus))) {
    where.push('COALESCE(t.status, s.status) = ?');
    params.push(f.hstatus);
  }
  if (f.cohort) {
    where.push('s.cohort = ?');
    params.push(int(f.cohort));
  }
  return ASSIGN_JOIN + ' WHERE ' + where.join(' AND ');
}

export const ASSIGN_SORTS = ['date', 'label', 'holder'];

export function assignmentsOrder(f: Filters): string {
  const sort = str(f.sort) || '-date';
  const dir = sort.startsWith('-') ? ' DESC' : '';
  const name = 'COALESCE(t.name::text, s.name::text, a.deleted_name)';
  switch (sort.replace(/^-/, '')) {
    case 'label': return `i.label${dir}, a.assigned_at DESC, a.id DESC`;
    case 'holder': return `lower(${name})${dir}, a.assigned_at DESC, a.id DESC`;
    default: return `a.assigned_at${dir}, a.id${dir}`;
  }
}

export async function assignmentsPage(cat: string, f: Filters, page: number): Promise<[Row[], number]> {
  const params: unknown[] = [];
  const from = assignmentsFrom(cat, f, params);
  const total = Number(await value('SELECT COUNT(*) ' + from, params));
  const rows = await all(`SELECT ${ASSIGN_COLUMNS} ${from} ORDER BY ${assignmentsOrder(f)} LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}`, params);
  return [rows, total];
}

export async function assignmentsForExport(cat: string, f: Filters | null): Promise<Row[]> {
  const params: unknown[] = [];
  const from = f === null ? (params.push(cat), ASSIGN_JOIN + ' WHERE a.category = ?') : assignmentsFrom(cat, f, params);
  const order = f?.sort ? assignmentsOrder(f) : 'i.label, a.assigned_at, a.id';
  return all(`SELECT ${ASSIGN_COLUMNS} ${from} ORDER BY ${order}`, params);
}

const PRINT_ORDER = 'lower(COALESCE(t.name::text, s.name::text, a.deleted_name)), i.label, a.id';

/** Peminjaman untuk dicetak: hasil filter, urut nama peminjam lalu label; part = bagian ke-n (100 per bagian). */
export async function assignmentsForPrint(cat: string, f: Filters, part: number): Promise<[Row[], number]> {
  const params: unknown[] = [];
  const from = assignmentsFrom(cat, f, params);
  const total = Number(await value('SELECT COUNT(*) ' + from, params));
  const rows = await all(`SELECT ${ASSIGN_COLUMNS} ${from} ORDER BY ${PRINT_ORDER} LIMIT ${HANDOVER_PRINT_LIMIT} OFFSET ${Math.max(0, part - 1) * HANDOVER_PRINT_LIMIT}`, params);
  return [rows, Math.ceil(total / HANDOVER_PRINT_LIMIT)];
}

export async function assignmentsByIds(idsIn: unknown[]): Promise<Row[]> {
  const ids = [...new Set(idsIn.map(int).filter(Boolean))].slice(0, HANDOVER_PRINT_LIMIT);
  if (!ids.length) return [];
  return all(`SELECT ${ASSIGN_COLUMNS} ${ASSIGN_JOIN} WHERE a.id = ANY(?::int[]) ORDER BY ${PRINT_ORDER}`, [ids]);
}

/** Riwayat satu barang atau satu orang, terbaru di atas. */
export async function history(col: string, id: number): Promise<Row[]> {
  return all(`SELECT ${ASSIGN_COLUMNS} ${ASSIGN_JOIN} WHERE a.${assignColumn(col)} = ? ORDER BY a.assigned_at DESC, a.id DESC`, [id]);
}

/** Perbaikan yang belum selesai, terlama dulu (semua kelompok; untuk Dashboard). */
export async function repairsOldest(limit: number): Promise<Row[]> {
  return all(`SELECT ${REPAIR_COLUMNS} ${REPAIR_JOIN} WHERE r.finished_at IS NULL ORDER BY r.request_date, r.id LIMIT ${int(limit)}`);
}

/** Serah terima dan pengembalian terbaru: satu baris per kejadian (event 'out' = dipinjamkan, 'in' = kembali). */
export async function recentMovements(limit: number): Promise<Row[]> {
  return all(`SELECT ${ASSIGN_COLUMNS}, e.event, e.event_date ${ASSIGN_JOIN}
    CROSS JOIN LATERAL (VALUES ('out', a.assigned_at), ('in', a.returned_at)) AS e(event, event_date)
    WHERE e.event_date IS NOT NULL ORDER BY e.event_date DESC, a.id DESC, e.event LIMIT ${int(limit)}`);
}

/** Jumlah barang per tahun pengadaan, tanpa yang sudah dihapuskan. */
export async function itemYears(cat: string): Promise<{ year: number | null; n: number }[]> {
  return all<{ year: number | null; n: number }>("SELECT year, COUNT(*) AS n FROM items WHERE category = ? AND status <> 'disposed' GROUP BY year", [cat]);
}

export async function inventoryStats() {
  const cats: Record<string, Record<string, number>> = {};
  for (const k of Object.keys(CATEGORIES)) cats[k] = { total: 0, assigned: 0, available: 0, repair: 0, problem: 0, disposed: 0 };
  for (const r of await all('SELECT category, status, COUNT(*) AS n FROM items GROUP BY category, status')) {
    if (!cats[r.category]) continue;
    cats[r.category].total += r.n;
    const key = ['broken', 'lost'].includes(r.status) ? 'problem' : r.status;
    if (key in cats[r.category]) cats[r.category][key] += r.n;
  }
  const outHolding = async (type: HolderType) => {
    const h = HOLDERS[type];
    return Number(await value(`SELECT COUNT(*) FROM assignments a JOIN ${h.table} p ON p.id = a.${h.col} WHERE a.returned_at IS NULL AND p.status = ?`, [h.out]));
  };
  // Orang aktif yang belum memegang barang (sama dengan filter "belum memegang" di Data User).
  const without = async (type: HolderType) => {
    const params: unknown[] = [];
    return Number(await value('SELECT COUNT(*) ' + peopleFrom(type, { status: 'active', holding: '0' }, params), params));
  };
  return {
    cats,
    without: { teacher: await without('teacher'), student: await without('student') } as Record<HolderType, number>,
    teachers: Number(await value("SELECT COUNT(*) FROM teachers WHERE status = 'active'")),
    students: Number(await value("SELECT COUNT(*) FROM students WHERE status = 'active'")),
    out_holding: { teacher: await outHolding('teacher'), student: await outHolding('student') } as Record<HolderType, number>,
  };
}

// ---------------------------------------------------------------- perbaikan (FPP)

export function repairCatLabel(cat: string): string {
  return cat === REPAIR_OTHER ? 'Lain-Lain' : CATEGORIES[cat as Cat]?.label ?? cat;
}

/** Teks barang di FPP: "Chromebook ACER C734; SN: NX...; EL-25/26-101". */
export function repairItemText(i: Row): string {
  const c = catCfg(i.category);
  const name = [c.label, i.brand, i.model, catHas(i.category, 'model') ? '' : i.processor].filter(Boolean).join(' ').trim();
  return [name, i.serial ? 'SN: ' + i.serial : '', i.label].filter(Boolean).join('; ');
}

function repairDate(v: unknown, label: string): string {
  const s = str(v).trim();
  if (!isDate(s) || s < '2000-01-01' || s > '2100-12-31') throw new InventoryError(label + ' tidak valid.');
  return s;
}

async function repairFppFree(fpp: string, exceptId = 0): Promise<void> {
  const other = await value<string>('SELECT item_label FROM repairs WHERE fpp_no = ? AND id <> ?', [fpp, exceptId]);
  if (other !== null) throw new InventoryError('No FPP ' + fpp + ' sudah dipakai untuk ' + other + '.');
}

/** Simpan permintaan perbaikan; barangnya berstatus Perbaikan sampai diselesaikan. */
export async function repairCreate(input: Row): Promise<number> {
  const fpp = cleanRequired(input.fpp_no, 30, 'No FPP');
  const date = repairDate(input.request_date, 'Tanggal');
  const desc = cleanLines(input.description, 500, 'Keterangan');
  return tx(async () => {
    const item = await itemGet(int(input.item_id));
    if (!item) throw new InventoryError('Barang tidak ditemukan. Muat ulang halaman.');
    const open = await value<string>('SELECT fpp_no::text FROM repairs WHERE item_id = ? AND finished_at IS NULL', [item.id]);
    if (open) throw new InventoryError(item.label + ' sedang diperbaiki (FPP ' + open + '). Selesaikan dulu di menu Perbaikan.');
    if (!REPAIRABLE_STATUS.includes(item.status)) {
      throw new InventoryError(item.label + ' berstatus ' + itemStatusLabel(item.status, item.category) + ', jadi tidak bisa diajukan perbaikan.');
    }
    await repairFppFree(fpp);
    // Bidang / Jenjang: jenjang guru pemegang laptop; selain itu kosong (ditulis tangan bila perlu).
    const level = item.category === 'laptop' && item.holder_id ? str(item.holder_level) : '';
    const id = await insert(
      'INSERT INTO repairs (item_id, category, fpp_no, request_date, description, item_label, item_desc, level, created_by, created_at, prev_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [item.id, item.category, fpp, date, desc, item.label, repairItemText(item), level, actor(), now(), item.status],
    );
    await exec("UPDATE items SET status = 'repair', updated_at = ? WHERE id = ?", [now(), item.id]);
    return id;
  });
}

const REPAIR_OTHER_FIELDS: Record<string, [number, string]> = { spec: [80, 'Brand / Type'], serial: [60, 'Serial number'], room: [60, 'Ruangan / Pengguna'] };

/** Tambah (id 0) atau ubah FPP Lain-Lain: barang IT yang tidak ada di data, diketik langsung. */
export async function repairOtherSave(id: number, input: Row): Promise<number> {
  const name = cleanRequired(input.name, 80, 'Nama barang');
  const extra: Record<string, string> = {};
  for (const [k, [max, label]] of Object.entries(REPAIR_OTHER_FIELDS)) {
    const v = clean(input[k], 1000);
    if (len(v) > max) throw new InventoryError(label + ' maksimal ' + max + ' karakter.');
    extra[k] = v;
  }
  const qtyRaw = str(input.qty ?? '1').trim();
  const qty = /^\d+$/.test(qtyRaw) ? Number(qtyRaw) : 0;
  if (qty < 1 || qty > 99) throw new InventoryError('Jumlah harus 1 sampai 99.');
  const level = clean(input.level, 60);
  if (level !== '' && !(await value('SELECT 1 FROM levels WHERE name = ?', [level]))) throw new InventoryError('Bidang / Jenjang tidak ditemukan.');
  const fpp = cleanRequired(input.fpp_no, 30, 'No FPP');
  const date = repairDate(input.request_date, 'Tanggal');
  const desc = cleanLines(input.description, 500, 'Keterangan');
  const itemDesc = [name, extra.spec, extra.serial !== '' ? 'SN: ' + extra.serial : '', extra.room].filter(Boolean).join('; ');
  const extraJson = JSON.stringify(extra);
  return tx(async () => {
    if (id) {
      const r = await repairGet(id);
      if (!r || r.category !== REPAIR_OTHER) throw new InventoryError('Permintaan perbaikan tidak ditemukan.');
    }
    await repairFppFree(fpp, id);
    if (id) {
      await exec('UPDATE repairs SET fpp_no = ?, request_date = ?, description = ?, item_label = ?, item_desc = ?, level = ?, qty = ?, extra = ? WHERE id = ?',
        [fpp, date, desc, name, itemDesc, level, qty, extraJson, id]);
      return id;
    }
    return insert(
      'INSERT INTO repairs (item_id, category, fpp_no, request_date, description, item_label, item_desc, level, created_by, created_at, qty, extra) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [REPAIR_OTHER, fpp, date, desc, name, itemDesc, level, actor(), now(), qty, extraJson],
    );
  });
}

/** Isian awal popup ubah FPP Lain-Lain. */
export function repairOtherForm(r: Row): Row {
  let extra: Row = {};
  try {
    extra = JSON.parse(r.extra || '{}') || {};
  } catch { /* data lama */ }
  return {
    id: r.id, name: r.item_label, spec: str(extra.spec), serial: str(extra.serial), room: str(extra.room), level: r.level,
    qty: r.qty, fpp_no: r.fpp_no, request_date: r.request_date, description: r.description,
  };
}

/** Status barang setelah keluar dari Perbaikan: Dipinjam bila masih ada peminjaman terbuka, selain itu Tersedia. */
async function statusAfterRepair(itemId: number, fallback: string | null = 'available'): Promise<string> {
  if (await value('SELECT 1 FROM assignments WHERE item_id = ? AND returned_at IS NULL', [itemId])) return 'assigned';
  return fallback === 'available' || fallback === 'broken' ? fallback : 'available';
}

/**
 * Selesaikan perbaikan. outcome repaired: barang kembali Dipinjam/Tersedia. replaced: barang baru dibuat dari
 * input.item, barang lama Dihapuskan; bila barang lama sedang dipinjam, peminjamannya pindah ke barang baru.
 */
export async function repairFinish(id: number, input: Row): Promise<{ message: string; new_item_id: number | null }> {
  const outcome = str(input.outcome);
  if (!['repaired', 'replaced'].includes(outcome)) throw new InventoryError('Pilih hasil perbaikan: diperbaiki atau diganti baru.');
  return tx(async () => {
    const r = await repairGet(id);
    if (!r) throw new InventoryError('Permintaan perbaikan tidak ditemukan.');
    if (r.finished_at !== null) throw new InventoryError('FPP ' + r.fpp_no + ' sudah selesai.');
    const t = today();
    const old = r.item_id ? await itemGet(r.item_id) : null;
    let newId: number | null = null;
    let finishNote = '';
    let message: string;
    if (r.category === REPAIR_OTHER) {
      if (outcome === 'replaced') {
        finishNote = clean(input.finish_note, 1000);
        if (len(finishNote) > 200) throw new InventoryError('Catatan pengganti maksimal 200 karakter.');
      }
      message = r.item_label + (outcome === 'replaced' ? ' diganti baru' : ' selesai diperbaiki') + ' (' + fmtDate(t) + ').';
    } else if (outcome === 'repaired') {
      if (old && old.status === 'repair') {
        await exec('UPDATE items SET status = ?, updated_at = ? WHERE id = ?', [await statusAfterRepair(old.id), now(), old.id]);
      }
      message = r.item_label + ' selesai diperbaiki (' + fmtDate(t) + ').';
    } else {
      if (!old) {
        throw new InventoryError('Barang asal sudah dihapus, jadi tidak bisa diganti baru. Pilih "Berhasil diperbaiki" atau tambahkan barang baru di daftar barang.');
      }
      const cat = old.category;
      const src: Row = input.item ?? {};
      const data: Row = {};
      for (const k of ['label', 'serial', 'brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'room']) {
        if (k in src) data[k] = src[k];
      }
      data.note = 'Pengganti ' + old.label + ' (FPP ' + r.fpp_no + ')';
      data.status = 'available';
      if (catHas(cat, 'model') && str(data.brand).toLowerCase() === str(old.brand).toLowerCase() && str(data.model).toLowerCase() === str(old.model).toLowerCase()) {
        data.model_id = old.model_id;
      }
      newId = await itemSave(cat, 0, data);
      const nw = (await itemGet(newId))!;
      const open = await one('SELECT * FROM assignments WHERE item_id = ? AND returned_at IS NULL', [old.id]);
      if (open) {
        const col = open.teacher_id ? 'teacher_id' : 'student_id';
        await closeAssignment(open, t > open.assigned_at ? t : open.assigned_at, 'Diganti baru: ' + nw.label, 'replaced');
        await exec(
          `INSERT INTO assignments (item_id, ${col}, category, kind, assigned_at, condition_out, note, created_by, created_at) VALUES (?, ?, ?, 'pinjam', ?, 'Baru', ?, ?, ?)`,
          [newId, open[col], cat, t, 'Pengganti ' + old.label + ' (FPP ' + r.fpp_no + ')', actor(), now()],
        );
        await exec("UPDATE items SET status = 'assigned', updated_at = ? WHERE id = ?", [now(), newId]);
      }
      const note = (old.note + ' · Diganti baru oleh ' + nw.label + ' (FPP ' + r.fpp_no + ')').replace(/^[\s·]+|[\s·]+$/g, '');
      await exec("UPDATE items SET status = 'disposed', note = ?, updated_at = ? WHERE id = ?", [Array.from(note).slice(0, 300).join(''), now(), old.id]);
      message = old.label + ' diganti baru dengan ' + nw.label + (open ? ', langsung dipinjamkan ke ' + old.holder_name : '') + '.';
    }
    await exec('UPDATE repairs SET finished_at = ?, outcome = ?, replacement_item_id = ?, finished_by = ?, finish_note = ? WHERE id = ?', [t, outcome, newId, actor(), finishNote, id]);
    return { message, new_item_id: newId };
  });
}

export async function repairGet(id: number): Promise<Row | null> {
  return id ? one('SELECT r.*, r.fpp_no::text AS fpp_no FROM repairs r WHERE r.id = ?', [id]) : null;
}

const REPAIR_COLUMNS = `r.*, r.fpp_no::text AS fpp_no, i.status AS item_status, i.brand::text AS brand, i.model::text AS model, i.processor,
  i.ram_gb, i.storage_gb, i.year, i.room::text AS room, i.serial::text AS serial,
  COALESCE(t.name, s.name)::text AS holder_name, COALESCE(t.status, s.status) AS holder_status, ${HOLDER_LEVEL} AS holder_level,
  n.label::text AS new_label, n.category AS new_category,
  (SELECT COUNT(*) FROM repairs x WHERE x.item_id = r.item_id AND (x.request_date < r.request_date OR (x.request_date = r.request_date AND x.id <= r.id))) AS nth,
  (SELECT COUNT(*) FROM repairs x WHERE x.item_id = r.item_id) AS item_repairs`;
const REPAIR_JOIN = `FROM repairs r
  LEFT JOIN items i ON i.id = r.item_id
  LEFT JOIN assignments a ON a.item_id = i.id AND a.returned_at IS NULL
  LEFT JOIN teachers t ON t.id = a.teacher_id
  LEFT JOIN students s ON s.id = a.student_id
  LEFT JOIN levels l ON l.id = t.level_id
  LEFT JOIN items n ON n.id = r.replacement_item_id`;

/** Daftar FPP untuk menu Perbaikan. f: tab open|done|all, q, item. */
export async function repairsPage(cats: string[], f: Filters, page: number): Promise<[Row[], number]> {
  const params: unknown[] = [cats];
  const where = ['r.category = ANY(?::text[])',
    likeWords(['r.fpp_no', 'r.item_label', 'r.item_desc', 'r.description', 'r.finish_note', 't.name', 's.name', 'n.label'], str(f.q), params)];
  if (f.item) {
    where.push('(r.item_id = ? OR r.replacement_item_id = ?)');
    params.push(int(f.item), int(f.item));
  } else if ((f.tab || 'open') === 'open') {
    where.push('r.finished_at IS NULL');
  } else if (f.tab === 'done') {
    where.push('r.finished_at IS NOT NULL');
  }
  const from = REPAIR_JOIN + ' WHERE ' + where.join(' AND ');
  const total = Number(await value('SELECT COUNT(*) ' + from, params));
  const order = (f.tab || 'open') === 'open' && !f.item ? 'r.request_date, r.id' : 'r.request_date DESC, r.id DESC';
  const rows = await all(`SELECT ${REPAIR_COLUMNS} ${from} ORDER BY ${order} LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}`, params);
  return [rows, total];
}

/** Riwayat perbaikan satu barang (terbaru di atas) dan asal barang bila ia pengganti barang lain. */
export async function repairHistory(itemId: number): Promise<[Row[], Row | null]> {
  return [
    await all(`SELECT ${REPAIR_COLUMNS} ${REPAIR_JOIN} WHERE r.item_id = ? ORDER BY r.request_date DESC, r.id DESC`, [itemId]),
    await one('SELECT r.*, r.fpp_no::text AS fpp_no FROM repairs r WHERE r.replacement_item_id = ? ORDER BY r.id DESC LIMIT 1', [itemId]),
  ];
}

export async function repairReplacedBy(itemId: number): Promise<Row | null> {
  return one("SELECT r.fpp_no::text AS fpp_no, n.label::text AS label FROM repairs r JOIN items n ON n.id = r.replacement_item_id WHERE r.item_id = ? AND r.outcome = 'replaced'", [itemId]);
}

/** Hapus FPP yang salah input. Bila masih terbuka, status barang dikembalikan. */
export async function repairDelete(id: number): Promise<void> {
  await tx(async () => {
    const r = await repairGet(id);
    if (!r) return;
    await trashRecord('repair', id, { itemReset: r.finished_at === null && !!r.item_id });
    if (r.finished_at === null && r.item_id) {
      await exec("UPDATE items SET status = ?, updated_at = ? WHERE id = ? AND status = 'repair'", [await statusAfterRepair(r.item_id, r.prev_status), now(), r.item_id]);
    }
  });
}

/** Jumlah barang yang sedang diperbaiki per kelompok menu Perbaikan. */
export async function repairsOpenCounts(): Promise<Record<RepairGroup, number>> {
  const byCat: Record<string, number> = {};
  for (const r of await all('SELECT category, COUNT(*) AS n FROM repairs WHERE finished_at IS NULL GROUP BY category')) byCat[r.category] = r.n;
  const out = {} as Record<RepairGroup, number>;
  for (const [k, [, cats]] of Object.entries(REPAIR_GROUPS) as [RepairGroup, [string, string[], string]][]) {
    out[k] = cats.reduce((sum, c) => sum + (byCat[c] ?? 0), 0);
  }
  return out;
}

/** Tanggal yang dicetak di form serah terima (Y-m-d) atau null bila dikosongkan. */
export async function handoverDate(assignedAt: string): Promise<string | null> {
  const mode = (await setting('handover_date_mode')) ?? 'assigned';
  if (mode === 'fixed') return (await setting('handover_date')) || assignedAt;
  if (mode === 'blank') return null;
  return assignedAt;
}

// ---------------------------------------------------------------- bentuk ringkas untuk JS

export function itemPublic(i: Row): Row {
  return {
    id: i.id, label: i.label, serial: str(i.serial), brand: i.brand, model: i.model, spec: specText(i), status: i.status,
    status_label: itemStatusLabel(i.status, i.category),
    holder: i.holder_name ? holderText(i.holder_name, i.holder_status, i.holder_level) : null,
    holder_id: i.holder_id || null,
    since: i.since ? fmtDate(i.since) : null,
  };
}

export function personPublic(type: string, p: Row): Row {
  const h = holderCfg(type);
  return {
    id: p.id, name: p.name, code: str(p.code), email: str(p.email), level: str(p.level),
    cohort: p.cohort ? int(p.cohort) : null, grade: p.grade ? int(p.grade) : null,
    status: p.status, status_label: h.status[p.status]?.[0] ?? p.status, out: p.status === h.out,
    item_id: p.item_id || null, item_label: p.item_label,
  };
}

export { ASSIGN_CATS };
