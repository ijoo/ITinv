// Pulihkan dari database versi PHP lama (app.sqlite) lewat form Restore di Pengaturan > Backup & Restore.
// Skema lama dan baru sama (001_init.sql diturunkan dari IT/app/schema.sql), jadi data disalin per tabel dengan id
// yang sama: riwayat peminjaman, FPP, dan master tetap tersambung. Kolom yang belum ada di versi lama memakai nilai
// bawaan. PIN admin, sesi, Log, dan Trash server ini TIDAK diambil dari file lama.
import { closeSync, openSync, readSync } from 'node:fs';
import { createBackup } from './backup';
import { all, exec, tx, value } from './db';
import { InventoryError } from './util';
import { settingSet, setting } from './settings';

/** Urutan salin (tabel induk dulu). */
const TABLES = ['levels', 'import_batches', 'item_models', 'teachers', 'students', 'items', 'assignments', 'repairs', 'assistants'] as const;
type Table = (typeof TABLES)[number];
export const LEGACY_LABEL: Record<Table, string> = {
  levels: 'jenjang', import_batches: 'riwayat impor', item_models: 'master', teachers: 'guru', students: 'siswa',
  items: 'barang', assignments: 'serah terima', repairs: 'FPP', assistants: 'admin/viewer',
};
/** Kolom teks unik yang boleh kosong: string kosong di file lama dijadikan NULL supaya tidak bentrok. */
const EMPTY_TO_NULL = new Set(['nip', 'nis', 'email', 'serial']);
/** Pengaturan yang ikut dibawa. Google hanya bila di server ini belum diisi. */
const KEEP_SETTINGS = ['handover_date_mode', 'app_name', 'school_name', 'school_location'];
const GOOGLE_SETTINGS = ['google_client_id', 'google_client_secret', 'google_domains'];

/** File diawali header SQLite ("SQLite format 3\0")? */
export function isSqlite(file: string): boolean {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(16);
    return readSync(fd, buf, 0, 16, 0) === 16 && buf.toString('latin1') === 'SQLite format 3\0';
  } finally {
    closeSync(fd);
  }
}

type Rows = Record<string, unknown>[];
type Legacy = { tables: Partial<Record<Table, Rows>>; settings: Record<string, string> };

/** Baca seluruh isi file lama (read-only). node:sqlite bawaan Node 24, dimuat saat dipakai supaya tidak dibundel. */
function readLegacy(file: string): Legacy {
  type Db = { prepare(sql: string): { all(): Rows }; close(): void };
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as { DatabaseSync: new (f: string, o: object) => Db };
  let db: Db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch (e) {
    throw new InventoryError('File SQLite tidak bisa dibuka: ' + (e instanceof Error ? e.message : e));
  }
  try {
    let names: Set<string>;
    try {
      names = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)));
    } catch {
      throw new InventoryError('File ini bukan database SQLite yang utuh.');
    }
    if (!['items', 'teachers', 'levels', 'assignments'].every((t) => names.has(t))) {
      throw new InventoryError('File SQLite ini bukan database Inventory IT versi lama (tabel items / teachers / levels tidak ada).');
    }
    const tables: Legacy['tables'] = {};
    for (const t of TABLES) if (names.has(t)) tables[t] = db.prepare(`SELECT * FROM "${t}" ORDER BY id`).all();
    const settings: Record<string, string> = {};
    if (names.has('settings')) for (const r of db.prepare('SELECT key, value FROM settings').all()) settings[String(r.key)] = String(r.value ?? '');
    return { tables, settings };
  } finally {
    db.close();
  }
}

/** Kolom tabel PostgreSQL: nama → apakah bertipe teks. */
async function pgColumns(table: string): Promise<Map<string, boolean>> {
  const rows = await all<{ column_name: string; data_type: string; udt_name: string }>(
    'SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?', [table]);
  return new Map(rows.map((r) => [r.column_name, r.data_type === 'text' || r.udt_name === 'citext']));
}

function convert(rows: Rows, cols: Map<string, boolean>, table: Table): Rows {
  return rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const [k, v0] of Object.entries(r)) {
      if (!cols.has(k)) continue;
      let v = typeof v0 === 'bigint' ? Number(v0) : v0 instanceof Uint8Array ? Buffer.from(v0).toString('utf8') : v0;
      if (v === '' && (!cols.get(k) || EMPTY_TO_NULL.has(k))) v = null; // '' di kolom tanggal/angka → NULL
      if (typeof v === 'string' && !cols.get(k)) v = v.trim();
      o[k] = v;
    }
    if (table === 'assistants' && o.role !== 'viewer') o.role = 'admin';
    return o;
  });
}

export type LegacyResult = { before: string; counts: [string, number][] };

/**
 * Ganti seluruh data inventaris dengan isi app.sqlite. Kondisi sekarang dibackup dulu (jenis "Sebelum restore").
 * Satu transaksi: bila ada baris yang tidak bisa disalin, database tidak berubah.
 */
export async function importLegacySqlite(file: string): Promise<LegacyResult> {
  const legacy = readLegacy(file);
  const before = await createBackup('sebelum-restore');
  const counts: [string, number][] = [];
  try {
    await tx(async () => {
      await exec(`TRUNCATE ${[...TABLES, 'trash', 'import_uploads'].join(', ')} RESTART IDENTITY CASCADE`);
      await exec("DELETE FROM sessions WHERE kind = 'staff'"); // daftar admin/viewer diganti isi file lama
      for (const t of TABLES) {
        const cols = await pgColumns(t);
        const rows = convert(legacy.tables[t] ?? [], cols, t);
        const names = [...cols.keys()].filter((c) => rows.length && c in rows[0]);
        for (let i = 0; i < rows.length; i += 500) {
          const list = names.map((c) => `"${c}"`).join(', ');
          try {
            await exec(`INSERT INTO ${t} (${list}) SELECT ${list} FROM jsonb_populate_recordset(NULL::${t}, ?::text::jsonb)`,
              [JSON.stringify(rows.slice(i, i + 500))]);
          } catch (e: any) {
            throw new InventoryError(`Data ${LEGACY_LABEL[t]} tidak bisa disalin: ${e?.detail || e?.message || e}`);
          }
        }
        await value(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE(MAX(id), 0) + 1, false) FROM ${t}`);
        counts.push([LEGACY_LABEL[t], rows.length]);
      }
      for (const k of KEEP_SETTINGS) if (legacy.settings[k]) await settingSet(k, legacy.settings[k]);
      if (!(await setting('google_client_id'))) {
        for (const k of GOOGLE_SETTINGS) if (legacy.settings[k]) await settingSet(k, legacy.settings[k]);
      }
      await settingSet('levels_seeded', '1');
    });
  } catch (e) {
    if (e instanceof InventoryError) throw new InventoryError('Impor app.sqlite gagal, database tidak diubah. ' + e.message);
    throw new InventoryError('Impor app.sqlite gagal, database tidak diubah. (' + (e instanceof Error ? e.message : e) + ')');
  }
  return { before, counts };
}
