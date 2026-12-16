// Impor dan ekspor CSV. Impor berjalan dalam satu transaksi: pratinjau = jalankan lalu batalkan (rollback),
// simpan = jalankan lalu commit, jadi hasil pratinjau selalu sama persis dengan yang disimpan. Port dari IT/app/csv.php.
import { all, exec, insert, one, savepoint, tx, value } from './db';
import { actor } from './ctx';
import { CATEGORIES, HOLDERS, ITEM_STATUS, MANUAL_STATUS, RETURN_LABELS, catCfg, catHas, type Cat, type HolderType } from './config';
import {
  assignmentOverlap, assignmentsForExport, holderCfg, inventoryAssign, itemGet, itemSave, itemStatusLabel, itemsForExport,
  levelIdByName, modelFind, modelGet, modelSave, modelsAll, personGet, personLevel, personSave, specInput, type Filters, type Row,
} from './inventory';
import { InventoryError, clean, cleanCode, cleanDate, cleanEmail, cleanYear, fmtDate, isDate, now, str, today } from './util';

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 10000;

type Kind = 'person' | 'items' | 'models' | 'assignments';

/** Nama kolom (huruf kecil, tanpa spasi/tanda baca) => kunci isian, per jenis impor. Header lain diabaikan. */
const IMPORT_HEADERS: Record<Kind, Record<string, string>> = {
  person: {
    namalengkap: 'name', nama: 'name', namaguru: 'name', namasiswa: 'name', nip: 'code', nis: 'code',
    jenjang: 'level', jenjangmengajar: 'level', angkatan: 'cohort', tahunangkatan: 'cohort', kelas: 'grade', tingkat: 'grade',
    status: 'status', statusguru: 'status', statussiswa: 'status', catatan: 'note', keterangan: 'note',
    email: 'email', emailsekolah: 'email',
  },
  items: {
    label: 'label', labelaset: 'label', kodeaset: 'label', serialnumber: 'serial', serial: 'serial', sn: 'serial',
    brand: 'brand', merek: 'brand', merktype: 'model', merk: 'model', type: 'model', tipe: 'model', model: 'model',
    processor: 'processor', prosesor: 'processor', cpu: 'processor', ramgb: 'ram_gb', ram: 'ram_gb',
    storagegb: 'storage_gb', storage: 'storage_gb', penyimpanan: 'storage_gb', tahunperolehan: 'year', tahun: 'year',
    ruangan: 'room', ruang: 'room', lokasi: 'room', status: 'status', catatan: 'note', keterangan: 'note',
  },
  models: {
    brand: 'brand', merek: 'brand', merktype: 'model', merk: 'model', type: 'model', tipe: 'model', model: 'model',
    processor: 'processor', prosesor: 'processor', cpu: 'processor', ramgb: 'ram_gb', ram: 'ram_gb',
    storagegb: 'storage_gb', storage: 'storage_gb', penyimpanan: 'storage_gb', tahunperolehan: 'year', tahun: 'year',
    catatan: 'note', keterangan: 'note',
  },
  assignments: {
    label: 'label', labelaset: 'label', kodeaset: 'label', namaguru: 'name', namasiswa: 'name', nama: 'name',
    namalengkap: 'name', guru: 'name', siswa: 'name', nip: 'code', nis: 'code', jenjang: 'level',
    angkatan: 'cohort', kelas: 'grade', tingkat: 'grade', tanggalserah: 'assigned_at', tglserah: 'assigned_at',
    tanggalkembali: 'returned_at', tglkembali: 'returned_at', kondisiserah: 'condition_out', kondisikembali: 'condition_in',
    catatan: 'note', keterangan: 'note',
  },
};

/** Nama status yang diterima saat impor. Yang pertama dipakai di pesan galat. */
const IMPORT_STATUS: Record<string, Record<string, string[]>> = {
  teacher: { active: ['aktif', 'active'], resign: ['resign', 'keluar'] },
  student: { active: ['aktif', 'active'], left: ['keluar', 'lulus', 'left', 'graduated'] },
  items: {
    available: ['tersedia', 'aktif', 'available'], assigned: ['dipinjam', 'dipakai', 'assigned'], repair: ['perbaikan', 'repair'],
    broken: ['rusak', 'broken'], lost: ['hilang', 'lost'], disposed: ['dihapuskan', 'disposed'],
  },
};

export interface ImportType {
  title: string;
  kind: Kind;
  ptype?: HolderType;
  cat?: Cat;
  group: string;
  cols: string[];
  required: string[];
}

let typesCache: Record<string, ImportType> | null = null;

/**
 * Jenis impor/ekspor. Kunci barang = kategori (laptop, printer, ...), master = <kategori>-models,
 * serah terima = <kategori>-assignments.
 */
export function importTypes(): Record<string, ImportType> {
  if (typesCache) return typesCache;
  const types: Record<string, ImportType> = {
    teachers: { title: 'Data Guru', kind: 'person', ptype: 'teacher', group: 'Pengguna', cols: ['Nama Lengkap', 'NIP', 'Email', 'Jenjang', 'Status', 'Catatan'], required: ['name'] },
    students: { title: 'Data Siswa', kind: 'person', ptype: 'student', group: 'Pengguna', cols: ['Nama Lengkap', 'NIS', 'Email', 'Angkatan', 'Kelas', 'Status', 'Catatan'], required: ['name'] },
  };
  for (const [cat, c] of Object.entries(CATEGORIES) as [Cat, (typeof CATEGORIES)[Cat]][]) {
    if (c.kind === 'assign') {
      const h = HOLDERS[c.holder!];
      const student = c.holder === 'student';
      types[cat] = { title: 'Data ' + c.label, kind: 'items', cat, group: c.label,
        cols: ['Label', 'Serial Number', 'Brand', 'Merk/Type', 'Processor', 'RAM (GB)', 'Storage (GB)', 'Tahun Perolehan', 'Status', 'Catatan'], required: ['label'] };
      types[cat + '-models'] = { title: 'Master ' + c.label, kind: 'models', cat, group: c.label,
        cols: ['Brand', 'Merk/Type', 'Processor', 'RAM (GB)', 'Storage (GB)', 'Tahun Perolehan', 'Catatan'], required: ['brand', 'model'] };
      types[cat + '-assignments'] = { title: 'Serah Terima ' + c.label, kind: 'assignments', cat, group: c.label,
        cols: ['Label', 'Nama ' + h.label, h.code_label, student ? 'Angkatan' : 'Jenjang', student ? 'Kelas' : '', 'Tanggal Serah', 'Tanggal Kembali', 'Kondisi Serah', 'Kondisi Kembali', 'Catatan'].filter(Boolean),
        required: ['label', 'assigned_at'] };
    } else {
      types[cat] = { title: c.label, kind: 'items', cat, group: 'Periferal',
        cols: ['Label', 'Serial Number', 'Brand', ...(catHas(cat, 'model') ? ['Type'] : []), ...(catHas(cat, 'spec') ? ['Processor', 'RAM (GB)', 'Storage (GB)'] : []), 'Ruangan', 'Tahun Perolehan', 'Status', 'Catatan'],
        required: ['label'] };
    }
  }
  typesCache = types;
  return types;
}

export function importType(type: string): ImportType {
  const t = importTypes()[type];
  if (!t) throw new InventoryError('Jenis impor tidak dikenal.');
  return t;
}

// ---------------------------------------------------------------- CSV

/** Cegah formula di Excel. */
function neutralize(v: unknown): string {
  const s = str(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function csvCell(v: unknown): string {
  const s = neutralize(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Isi CSV dengan BOM agar Excel membaca UTF-8. */
export function csvText(head: unknown[], rows: unknown[][]): string {
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function csvResponse(filename: string, head: unknown[], rows: unknown[][]): Response {
  return new Response(csvText(head, rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.\-]/g, '_')}"`,
      'Cache-Control': 'no-store',
    },
  });
}

export interface ParsedCsv {
  header: string[];
  rows: { line: number; cells: string[] }[];
}

/** Baca isi CSV. Pemisah , ; atau tab dideteksi dari baris pertama. UTF-8, atau Windows-1252 (Excel lama). */
export function csvParse(bytes: Uint8Array): ParsedCsv {
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    raw = new TextDecoder('windows-1252').decode(bytes);
  }
  raw = raw.replace(/^﻿/, '');
  const first = raw.split(/\r\n|\r|\n/, 1)[0] ?? '';
  const counts: [string, number][] = [[',', first.split(',').length], [';', first.split(';').length], ['\t', first.split('\t').length]];
  counts.sort((a, b) => b[1] - a[1]);
  const sep = counts[0][0];

  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startLine = 1;
  const endCell = () => { cells.push(cell); cell = ''; };
  const endRow = () => { endCell(); records.push({ line: startLine, cells }); cells = []; };
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === '"') {
        if (raw[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === sep) {
      endCell();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      endRow();
      line++;
      startLine = line;
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || cells.length) endRow();

  let header: string[] | null = null;
  const rows: ParsedCsv['rows'] = [];
  for (const rec of records) {
    const vals = rec.cells.map((v) => v.trim().replace(/^'(?=[=+\-@\t\r])/, ''));
    if (vals.join('') === '') continue;
    if (header === null) {
      header = vals;
      continue;
    }
    if (rows.length >= IMPORT_MAX_ROWS) throw new InventoryError('File berisi lebih dari ' + IMPORT_MAX_ROWS + ' baris. Pecah menjadi beberapa file.');
    rows.push({ line: rec.line, cells: vals });
  }
  if (header === null) throw new InventoryError('File kosong.');
  return { header, rows };
}

function norm(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Pemetaan indeks kolom => kunci isian, plus pengecekan kolom wajib. */
export function importColumns(type: string, header: string[]): Map<number, string> {
  const t = importType(type);
  const aliases = IMPORT_HEADERS[t.kind];
  const allowed = t.cols.map((c) => aliases[norm(c)]);
  const map = new Map<number, string>();
  header.forEach((name, index) => {
    const key = aliases[norm(name)];
    if (key && allowed.includes(key) && ![...map.values()].includes(key)) map.set(index, key);
  });
  const missing = t.required.filter((k) => ![...map.values()].includes(k));
  if (missing.length) {
    throw new InventoryError('Kolom ' + missing.map((k) => importColumnName(type, k)).join(', ') + ' tidak ditemukan di baris pertama. Pakai templat sebagai contoh.');
  }
  return map;
}

function importColumnName(type: string, key: string): string {
  const t = importType(type);
  return t.cols.find((c) => IMPORT_HEADERS[t.kind][norm(c)] === key) ?? key;
}

/** Tanggal dari CSV: 2026-11-15, 15/11/2026, 15-11-2026, 15.11.2026 (hari dulu). */
function importDate(v: string, label: string): string | null {
  v = v.trim();
  if (v === '') return null;
  let y: number, mo: number, d: number;
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    [y, mo, d] = [+m[1], +m[2], +m[3]];
  } else if ((m = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/))) {
    [d, mo, y] = [+m[1], +m[2], +m[3]];
    if (y < 100) y += 2000;
  } else {
    throw new InventoryError(label + ' "' + v + '" tidak dikenali. Pakai format 15/11/2026 atau 2026-11-15.');
  }
  const iso = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (!isDate(iso)) throw new InventoryError(label + ' "' + v + '" bukan tanggal yang valid.');
  return cleanDate(iso, label);
}

function importStatus(v: string, set: string): string | null {
  v = v.trim().toLowerCase();
  if (v === '') return null;
  for (const [key, names] of Object.entries(IMPORT_STATUS[set])) {
    if (names.includes(v)) return key;
  }
  const names = Object.values(IMPORT_STATUS[set]).map((n) => n[0][0].toUpperCase() + n[0].slice(1));
  throw new InventoryError('Status "' + v + '" tidak dikenal. Pilihan: ' + names.join(', ') + '.');
}

function importGrade(v: unknown): string {
  return str(v).trim().replace(/^kelas\s*/i, '').trim();
}

class ImportPreview extends Error {}

type Action = 'new' | 'update' | 'same' | 'error';
export interface ImportResult {
  rows: [number, Action, string, string][];
  counts: Record<Action, number>;
  batch_id: number | null;
}

const BATCH_TABLES = ['teachers', 'students', 'item_models', 'items', 'assignments'];

/**
 * Jalankan impor. apply false = pratinjau (semua perubahan dibatalkan di akhir). Saat disimpan, impor dicatat di
 * import_batches dan semua baris baru ditandai import_batch_id, supaya bisa dibatalkan dari Hapus Massal.
 */
export async function importRun(type: string, parsed: ParsedCsv, apply: boolean, fileName = ''): Promise<ImportResult> {
  const t = importType(type);
  const map = importColumns(type, parsed.header);
  const result: ImportResult = { rows: [], counts: { new: 0, update: 0, same: 0, error: 0 }, batch_id: null };
  try {
    await tx(async () => {
      // Penulisan berurutan (advisory lock di tx), jadi semua id di atas nilai ini dibuat oleh impor ini.
      const maxIds: Record<string, number> = {};
      for (const table of BATCH_TABLES) maxIds[table] = Number(await value(`SELECT COALESCE(MAX(id), 0) FROM ${table}`));
      const seen = new Map<string, number>();
      for (const row of parsed.rows) {
        const input: Record<string, string> = {};
        for (const [index, key] of map) input[key] = row.cells[index] ?? '';
        let out: [Action, string, string];
        try {
          out = await savepoint(async () => {
            switch (t.kind) {
              case 'person': return importPerson(t.ptype!, input, seen, row.line);
              case 'items': return importItem(t.cat!, input, seen, row.line);
              case 'models': return importModel(t.cat!, input, seen, row.line);
              default: return importAssignment(t.cat!, input);
            }
          });
        } catch (e) {
          if (!(e instanceof InventoryError)) throw e;
          out = ['error', input.label ?? input.name ?? input.brand ?? '', e.message];
        }
        result.counts[out[0]]++;
        result.rows.push([row.line, ...out]);
      }
      if (!apply) throw new ImportPreview();
      if (result.counts.new + result.counts.update > 0) {
        const batch = await insert('INSERT INTO import_batches (type, file_name, created_by, created_at, rows_new, rows_update) VALUES (?, ?, ?, ?, ?, ?)',
          [type, Array.from(fileName).slice(0, 120).join(''), actor(), now(), result.counts.new, result.counts.update]);
        for (const [table, max] of Object.entries(maxIds)) {
          await exec(`UPDATE ${table} SET import_batch_id = ? WHERE id > ?`, [batch, max]);
        }
        result.batch_id = batch;
      }
    });
  } catch (e) {
    if (!(e instanceof ImportPreview)) throw e;
  }
  return result;
}

function once(seen: Map<string, number>, key: string, what: string, line: number): void {
  key = key.toLowerCase();
  if (seen.has(key)) throw new InventoryError(what + ' sama dengan baris ' + seen.get(key) + ' di file ini.');
  seen.set(key, line);
}

function changed(before: Row, after: Row, keys: string[]): boolean {
  return keys.some((k) => str(before[k]) !== str(after[k]));
}

/** Guru atau siswa: dicocokkan dengan NIP/NIS, lalu email, lalu nama. Jenjang yang belum ada dibuat. */
async function importPerson(ptype: HolderType, input: Record<string, string>, seen: Map<string, number>, line: number): Promise<[Action, string, string]> {
  const h = holderCfg(ptype);
  const what = h.label.toLowerCase();
  const name = clean(input.name, 100);
  const code = cleanCode(input.code, 30, h.code_label);
  const email = cleanEmail(input.email);
  if (name === '' && code === null && email === null) throw new InventoryError('Nama lengkap kosong.');
  const keys: [string, string][] = [];
  if (code !== null) keys.push(['code:' + code, h.code_label + ' ' + code]);
  if (email !== null) keys.push(['email:' + email, 'Email ' + email]);
  if (!keys.length) keys.push(['name:' + name, 'Nama ' + name]);
  for (const [key, label] of keys) {
    if (seen.has(key.toLowerCase())) throw new InventoryError(label + ' sama dengan baris ' + seen.get(key.toLowerCase()) + ' di file ini.');
  }
  for (const [key] of keys) seen.set(key.toLowerCase(), line);

  const data: Row = {};
  if (name !== '') data.name = name;
  if (code !== null) data[h.code] = code;
  if (email !== null) data.email = email;
  if (ptype === 'teacher' && str(input.level) !== '') data.level_id = await levelIdByName(input.level, true);
  if (ptype === 'student' && str(input.cohort).trim() !== '') data.cohort = input.cohort;
  const grade = importGrade(input.grade);
  if (ptype === 'student' && grade !== '') data.grade = grade;
  const status = importStatus(str(input.status), ptype);
  if (status !== null) data.status = status;
  if ('note' in input) data.note = input.note;

  let id = code !== null ? await value<number>(`SELECT id FROM ${h.table} WHERE ${h.code} = ?`, [code]) : null;
  if (id === null && email !== null) id = await value<number>(`SELECT id FROM ${h.table} WHERE email = ?`, [email]);
  if (id === null && name !== '') {
    const ids = (await all(`SELECT id FROM ${h.table} WHERE name = ?${code !== null ? ` AND ${h.code} IS NULL` : ''}`, [name])).map((r) => r.id as number);
    if (ids.length > 1) throw new InventoryError('Ada ' + ids.length + ' ' + what + ' bernama ' + name + '. Isi ' + h.code_label + ' atau email agar jelas yang dimaksud.');
    id = ids[0] ?? null;
  }
  if (id === null) {
    if (ptype === 'teacher' && !data.level_id) throw new InventoryError('Jenjang wajib diisi untuk ' + what + ' baru.');
    if (name === '') throw new InventoryError('Nama lengkap wajib diisi untuk ' + what + ' baru.');
    await personSave(ptype, 0, data);
    return ['new', name, h.label + ' baru'];
  }
  const before = (await personGet(ptype, id))!;
  await personSave(ptype, id, data);
  const after = (await personGet(ptype, id))!;
  return changed(before, after, ['name', h.code, 'email', 'level_id', 'status', 'note', 'cohort', 'grade'])
    ? ['update', after.name, 'Data ' + what + ' diperbarui']
    : ['same', after.name, 'Sudah sama'];
}

/** Isian spesifikasi dari CSV: hanya kolom yang ada di file. Brand dan Type kosong = tidak diubah. */
function importSpec(input: Record<string, string>): Row {
  const data: Row = {};
  for (const k of ['brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'room', 'note']) {
    if (k in input && !(['brand', 'model'].includes(k) && input[k].trim() === '')) data[k] = input[k];
  }
  return data;
}

async function importItem(cat: Cat, input: Record<string, string>, seen: Map<string, number>, line: number): Promise<[Action, string, string]> {
  const c = catCfg(cat);
  const what = c.label;
  const label = cleanCode(input.label, 40, 'Label');
  if (label === null) throw new InventoryError('Label kosong.');
  once(seen, label, 'Label ' + label, line);
  const data: Row = { label, ...importSpec(input) };
  if ('serial' in input) data.serial = input.serial;
  let status = importStatus(str(input.status), 'items');
  const existing = await one('SELECT id, category FROM items WHERE label = ?', [label]);
  if (existing && existing.category !== cat) {
    throw new InventoryError('Label ' + label + ' sudah dipakai ' + (CATEGORIES[existing.category as Cat]?.label ?? 'barang lain') + '.');
  }
  const id = existing ? Number(existing.id) : 0;
  const before = id ? await itemGet(id) : null;
  let message = '';
  if (status === 'repair' || before?.status === 'repair') {
    if (status !== null && status !== (before?.status ?? '')) throw new InventoryError('Status Perbaikan diatur lewat menu Perbaikan.');
    status = null;
  }
  if (status !== null) {
    if (status === 'assigned' && c.kind !== 'assign') throw new InventoryError('Status Dipinjam tidak berlaku untuk ' + what + '.');
    if (status === 'assigned' && before?.status !== 'assigned') {
      message = 'Status Dipinjam diabaikan; pemegang diisi lewat impor Serah Terima. ';
    } else if (status !== 'assigned' && before?.status === 'assigned') {
      throw new InventoryError(what + ' masih dipegang ' + before.holder_name + '; status ' + ITEM_STATUS[status][0] + ' hanya bisa setelah dikembalikan.');
    } else {
      data.status = status;
    }
  }
  const spec: Row = { ...(before ?? {}), ...data };
  if (c.kind === 'assign' && spec.brand && spec.model) {
    try {
      const master = await modelFind(cat, clean(spec.brand, 60), clean(spec.model, 80), cleanYear(spec.year));
      if (master) data.model_id = master.id;
    } catch (e) {
      if (!(e instanceof InventoryError)) throw e; // tahun tidak valid: dilaporkan oleh itemSave
    }
  }
  if (!before) {
    await itemSave(cat, 0, { ...data, status: data.status ?? 'available' });
    return ['new', label, (message + what + ' baru').trim()];
  }
  await itemSave(cat, id, data);
  const after = (await itemGet(id))!;
  return changed(before, after, ['label', 'serial', 'brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'room', 'status', 'note', 'model_id'])
    ? ['update', label, (message + 'Data ' + what + ' diperbarui').trim()]
    : ['same', label, (message + 'Sudah sama').trim()];
}

async function importModel(cat: Cat, input: Record<string, string>, seen: Map<string, number>, line: number): Promise<[Action, string, string]> {
  const data = importSpec(input);
  const spec = specInput(cat, data);
  const label = spec.brand + ' ' + spec.model + (spec.year ? ' (' + spec.year + ')' : '');
  once(seen, label, 'Master ' + label, line);
  const before = await modelFind(cat, spec.brand, spec.model, spec.year);
  if (!before) {
    await modelSave(cat, 0, data);
    return ['new', label, 'Master baru'];
  }
  await modelSave(cat, before.id, data);
  const after = (await modelGet(before.id))!;
  return changed(before, after, ['brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'note'])
    ? ['update', label, 'Master diperbarui']
    : ['same', label, 'Sudah sama'];
}

/**
 * Satu baris riwayat. Tanpa tanggal kembali = pemegang sekarang (aturan sama dengan form). Dengan tanggal kembali =
 * riwayat lama. Baris yang sudah ada dilewati.
 */
async function importAssignment(cat: Cat, input: Record<string, string>): Promise<[Action, string, string]> {
  const c = catCfg(cat);
  const ptype = c.holder!;
  const h = holderCfg(ptype);
  const what = c.label;
  const label = cleanCode(input.label, 40, 'Label');
  if (label === null) throw new InventoryError('Label kosong.');
  const itemId = await value<number>('SELECT id FROM items WHERE label = ? AND category = ?', [label, cat]);
  if (itemId === null) throw new InventoryError(what + ' ' + label + ' belum ada. Impor Data ' + what + ' dulu.');
  const assigned = importDate(str(input.assigned_at), 'Tanggal serah');
  if (assigned === null) throw new InventoryError('Tanggal serah kosong.');
  const returned = importDate(str(input.returned_at), 'Tanggal kembali');
  if (returned !== null && returned < assigned) throw new InventoryError('Tanggal kembali sebelum tanggal serah.');

  const name = clean(input.name, 100);
  const code = cleanCode(input.code, 30, h.code_label);
  let personId = code !== null ? await value<number>(`SELECT id FROM ${h.table} WHERE ${h.code} = ?`, [code]) : null;
  if (personId === null) {
    if (name === '') {
      throw new InventoryError(code !== null ? h.code_label + ' ' + code + ' belum ada dan Nama ' + h.label + ' kosong.' : 'Nama ' + h.label + ' kosong.');
    }
    const ids = (await all(`SELECT id FROM ${h.table} WHERE name = ?${code !== null ? ` AND ${h.code} IS NULL` : ''}`, [name])).map((r) => r.id as number);
    if (ids.length > 1) throw new InventoryError('Ada ' + ids.length + ' ' + h.label.toLowerCase() + ' bernama ' + name + '. Isi ' + h.code_label + ' agar jelas yang dimaksud.');
    personId = ids[0] ?? null;
  }
  let newPerson = false;
  if (personId === null) {
    const data: Row = { name, [h.code]: code };
    if (ptype === 'student') {
      data.cohort = input.cohort ?? '';
      data.grade = importGrade(input.grade);
    } else {
      data.level_id = await levelIdByName(str(input.level), true);
      if (!data.level_id) throw new InventoryError(h.label + ' ' + name + ' belum ada; isi Jenjang agar bisa ditambahkan.');
    }
    personId = await personSave(ptype, 0, data);
    newPerson = true;
  }
  const person = (await personGet(ptype, personId))!;
  const title = label + ' → ' + person.name;
  const suffix = newPerson ? ' (' + h.label.toLowerCase() + ' baru)' : '';
  if (await value(`SELECT 1 FROM assignments WHERE item_id = ? AND ${h.col} = ? AND assigned_at = ?`, [itemId, personId, assigned])) {
    return ['same', title, 'Sudah tercatat'];
  }
  const base = { condition_out: input.condition_out ?? '', note: input.note ?? '' };
  if (returned === null) {
    await inventoryAssign(cat, { ...base, holder_id: personId, item_id: itemId, assigned_at: assigned });
    return ['new', title, 'Pemegang sekarang' + suffix];
  }
  const clash = await assignmentOverlap(itemId, assigned, returned);
  if (clash) {
    throw new InventoryError('Bertumpuk dengan riwayat ' + label + ': dipegang ' + clash.holder_name + ' ' + fmtDate(clash.assigned_at) + '–' + (clash.returned_at ? fmtDate(clash.returned_at) : 'sekarang') + '.');
  }
  const by = actor() + ' · impor';
  await exec(
    `INSERT INTO assignments (item_id, ${h.col}, category, kind, assigned_at, returned_at, return_status, condition_out, condition_in, note, created_by, returned_by, created_at)
     VALUES (?, ?, ?, 'pinjam', ?, ?, 'available', ?, ?, ?, ?, ?, ?)`,
    [itemId, personId, cat, assigned, returned, clean(base.condition_out, 200), clean(input.condition_in, 200), clean(base.note, 300), by, by, now()],
  );
  return ['new', title, 'Riwayat ' + fmtDate(assigned) + '–' + fmtDate(returned) + suffix];
}

// ---------------------------------------------------------------- ekspor

function holderStatusText(ptype: HolderType, status: string | null): string {
  if (!status) return '';
  return status === 'deleted' ? 'Dihapus' : HOLDERS[ptype].status[status]?.[0] ?? status;
}

/** Kolom dan baris CSV untuk satu jenis. f (opsional) = filter halaman Data / Serah Terima; null = semua data. */
export async function exportRows(type: string, f: Filters | null = null): Promise<[string[], unknown[][]]> {
  const t = importType(type);
  const cols = t.cols;
  if (t.kind === 'person') {
    const ptype = t.ptype!;
    const h = HOLDERS[ptype];
    const c = CATEGORIES[h.cat];
    const [join, level] = personLevel(ptype);
    const people = await all(
      `SELECT p.*, p.name::text AS name, p.email::text AS email, ${level} AS level, i.label::text AS label, a.assigned_at FROM ${h.table} p ${join}
       LEFT JOIN assignments a ON a.${h.col} = p.id AND a.returned_at IS NULL AND a.category = ? LEFT JOIN items i ON i.id = a.item_id
       ORDER BY p.name`, [h.cat]);
    const student = ptype === 'student';
    const rows = people.map((r) => [
      r.name, r[h.code], r.email, ...(student ? [r.cohort ?? '', r.grade ?? ''] : [r.level]),
      h.status[r.status]?.[0] ?? r.status, r.note, r.label, fmtDate(r.assigned_at),
    ]);
    return [[...cols, c.label + ' dipegang', 'Sejak'], rows];
  }
  if (t.kind === 'items') {
    const cat = t.cat!;
    const c = CATEGORIES[cat];
    const isAssign = c.kind === 'assign';
    const h = isAssign ? HOLDERS[c.holder!] : null;
    const student = isAssign && c.holder === 'student';
    const keys = cols.map((col) => IMPORT_HEADERS.items[norm(col)]);
    const rows = (await itemsForExport(cat, f)).map((r) => {
      const line: unknown[] = keys.map((k) => (k === 'status' ? itemStatusLabel(r.status, cat) : r[k]));
      if (isAssign) line.push(r.holder_name, r.holder_code, student ? r.holder_cohort : r.holder_level, holderStatusText(c.holder!, r.holder_status), fmtDate(r.since));
      return line;
    });
    const head = isAssign ? [...cols, 'Pemegang', h!.code_label + ' Pemegang', (student ? 'Angkatan' : 'Jenjang') + ' Pemegang', 'Status Pemegang', 'Sejak'] : cols;
    return [head, rows];
  }
  if (t.kind === 'models') {
    const rows = (await modelsAll(t.cat!)).map((r) => [r.brand, r.model, r.processor, r.ram_gb, r.storage_gb, r.year, r.note, r.items]);
    return [[...cols, 'Jumlah ' + CATEGORIES[t.cat!].label], rows];
  }
  const c = CATEGORIES[t.cat!];
  const h = HOLDERS[c.holder!];
  const student = c.holder === 'student';
  const head = ['Label', 'Serial Number', 'Brand', 'Merk/Type', 'Nama ' + h.label, h.code_label, student ? 'Angkatan' : 'Jenjang', student ? 'Kelas' : '',
    'Status ' + h.label, 'Tanggal Serah', 'Tanggal Kembali', 'Keterangan Kembali', 'Kondisi Serah', 'Kondisi Kembali', 'Catatan', 'Dicatat oleh'].filter(Boolean);
  const rows = (await assignmentsForExport(t.cat!, f)).map((r) => [
    r.label, r.serial, r.brand, r.model, r.holder_name, r.holder_code, student ? r.cohort : r.level, ...(student ? [r.grade] : []),
    holderStatusText(c.holder!, r.holder_status), fmtDate(r.assigned_at), fmtDate(r.returned_at), RETURN_LABELS[r.return_status ?? ''] ?? '',
    r.condition_out, r.condition_in, r.note, r.created_by,
  ]);
  return [head, rows];
}

/** Penjelasan singkat aturan impor per jenis (halaman Impor / Ekspor). */
export function importHelp(t: ImportType): string {
  if (t.kind === 'person') {
    const h = HOLDERS[t.ptype!];
    return 'Dicocokkan dengan ' + h.code_label + ', lalu email, lalu nama.' + (t.ptype === 'teacher' ? ' Jenjang yang belum ada dibuat otomatis.' : '')
      + ' Status: ' + Object.values(h.status).map((s) => s[0]).join(' atau ') + ' (kosong = Aktif).'
      + (t.ptype === 'student' ? ' Angkatan berupa tahun, mis. ' + today().slice(0, 4) + '. Status Lulus dibaca sebagai Keluar.' : '');
  }
  if (t.kind === 'items') {
    const c = CATEGORIES[t.cat!];
    return 'Dicocokkan dengan Label: label yang sudah ada diperbarui, kolom yang tidak ada di file tidak diubah. Label tidak boleh sama dengan barang kategori lain. Status: '
      + MANUAL_STATUS.map((k) => itemStatusLabel(k, t.cat!)).join(', ') + '.'
      + (c.kind === 'assign' ? ' Pemegang diisi lewat impor Serah Terima ' + c.label + '.' : '');
  }
  if (t.kind === 'models') return 'Dicocokkan dengan Brand + Merk/Type + Tahun Perolehan.';
  const c = CATEGORIES[t.cat!];
  const h = HOLDERS[c.holder!];
  return c.label + ' harus sudah ada (impor Data ' + c.label + ' dulu). ' + h.label + ' dicocokkan dengan ' + h.code_label + ' lalu nama; '
    + h.label.toLowerCase() + ' baru dibuat' + (c.holder === 'teacher' ? ' bila Jenjang diisi' : '')
    + '. Tanpa Tanggal Kembali = pemegang sekarang. Tanggal: 15/11/2026 atau 2026-11-15. Baris yang sudah tercatat dilewati.';
}
