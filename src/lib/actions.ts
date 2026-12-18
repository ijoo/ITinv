// Kiriman form panel admin (bagian POST setiap halaman PHP). Setiap handler mengembalikan alamat tujuan redirect.
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { CATEGORIES, HANDOVER_DATE_MODES, HOLDERS, REPAIR_GROUPS, ROLES, catHas } from './config';
import { exec, one, value } from './db';
import { PIN_DENIED, actorOf, createSession, pinMatches, pinSet, pinValidFormat, setFlash, setReopen, googleConfig, type Session } from './auth';
import { THEMES, settingSet } from './settings';
import {
  assignmentDelete, inventoryReturn, itemDelete, itemGet, itemSave, levelDelete, levelSave, modelDelete, modelSave,
  openAssignment, peopleBulk, peopleIds, personDelete, personSave, repairDelete, repairFinish, repairGet, type Filters, type Row,
} from './inventory';
import { IMPORT_MAX_BYTES, csvParse, importColumns, importRun, importTypes } from './csv';
import { bulkDelete, bulkFilter, importBatchGet, importUndo } from './bulk';
import { pageRoute } from './routes';
import { TRASH_DAYS, trashBatch, trashEmpty, trashForget, trashRestore, trashRestoreBatch } from './trash';
import { peopleFilters } from './filters';
import { tx } from './db';
import { InventoryError, clean, int, isDate, own, str, today, validEmail } from './util';
import { qs } from './page';
import { backupPath, createBackup, formatBytes, restoreBackup, saveUpload } from './backup';
import { importLegacySqlite, isSqlite } from './legacy-import';
import { driveBackup, driveDisconnect, driveSaveSchedule, driveState, scheduleText } from './drive';
import { errorText, logClear, logEvent, logMarkSeen } from './log';
import { EMAIL_RE, SSL_ACTION_LABEL, cleanDomain, privateIpv4, sslRequest, validDomain, validIpv4, type SslAction } from './ssl';

export interface ActionCtx {
  path: string; // mis. /admin/laptops
  back: string; // path + query halaman (tujuan kembali)
  query: URLSearchParams;
  form: Row;
  file: File | null;
  session: Session;
}

type Handler = (c: ActionCtx) => Promise<string | void>;

const TRASH_HINT = ' Bisa dipulihkan dari Pengaturan > Trash selama ' + TRASH_DAYS + ' hari.';

async function guard(c: ActionCtx, fn: () => Promise<string | void>): Promise<string> {
  try {
    return (await fn()) ?? c.back;
  } catch (e) {
    if (e instanceof InventoryError) {
      await setFlash(e.message, 'danger');
      return c.back;
    }
    throw e;
  }
}


// ---------------------------------------------------------------- guru / siswa

async function peopleAction(c: ActionCtx, ptype: 'teacher' | 'student'): Promise<string> {
  const h = HOLDERS[ptype];
  const cat = CATEGORIES[h.cat];
  const who = h.label.toLowerCase();
  const outLabel = h.status[h.out][0];
  const id = int(c.form.id);
  const action = str(c.form.action);
  return guard(c, async () => {
    if (action === 'bulk') {
      const op = str(c.form.op);
      const f = peopleFilters(ptype, c.query);
      const ids = c.form.scope === 'filter' ? await peopleIds(ptype, f) : (c.form.ids ?? []);
      const run = () => peopleBulk(ptype, Array.isArray(ids) ? ids : [ids], op, !!c.form.return_devices, {
        grade: c.form.grade ?? '', returned_at: c.form.returned_at ?? '', status_after: c.form.status_after ?? '', condition_in: c.form.condition_in ?? '',
      });
      const r = op === 'delete' ? await trashBatch('Hapus beberapa ' + who, run) : await run();
      let done = ({
        out: r.done + ' ' + who + ' diset ' + outLabel + '.',
        active: r.done + ' ' + who + ' diset Aktif.',
        promote: r.done + ' ' + who + ' naik kelas' + (r.graduated ? ', ' + r.graduated + ' lulus (status ' + outLabel + ')' : '') + '.',
        set_grade: r.done + ' ' + who + ' diubah kelasnya.',
        return: r.done + ' ' + cat.label + ' dicatat kembali.',
      } as Record<string, string>)[op] ?? r.done + ' ' + who + ' dihapus.' + TRASH_HINT;
      if (r.returned) done += ' ' + r.returned + ' ' + cat.label + ' dicatat kembali hari ini.';
      if (r.skipped) {
        done += ' ' + r.skipped + ' dilewati' + (({
          delete: ' (masih Aktif atau masih memegang ' + cat.label + ')',
          promote: ' (tanpa kelas atau berstatus ' + outLabel + ')',
          set_grade: ' (kelasnya sudah sama)',
          return: ' (tidak memegang ' + cat.label + (r.reasons.length ? ', atau ' + r.reasons.join('; ') : '') + ')',
        } as Record<string, string>)[op] ?? ' (statusnya sudah sama)') + '.';
      }
      await setFlash(done, r.skipped && ['delete', 'return'].includes(op) ? 'warning' : 'success');
    } else if (action === 'delete') {
      await personDelete(ptype, id);
      await setFlash(h.label + ' dihapus. Riwayat peminjamannya tetap tersimpan dengan namanya.' + TRASH_HINT);
    } else {
      const message = await tx(async () => {
        const savedId = await personSave(ptype, id, c.form);
        let msg = id ? 'Data ' + who + ' disimpan.' : h.label + ' ditambahkan.';
        const open = await openAssignment(h.col, savedId, h.cat);
        if (open && c.form.status === h.out && c.form.return_open) {
          await inventoryReturn(open.id, { returned_at: today(), status_after: 'available', condition_in: 'Dikembalikan karena ' + outLabel.toLowerCase() });
          msg += ' ' + cat.label + ' ' + open.label + ' dicatat kembali hari ini.';
        }
        return msg;
      });
      await setFlash(message);
    }
  });
}

// ---------------------------------------------------------------- barang

const ITEM_FORM_KEYS = ['id', 'label', 'serial', 'brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'room', 'model_id', 'status', 'note'];

function pick(src: Row, keys: string[]): Row {
  return Object.fromEntries(keys.filter((k) => k in src).map((k) => [k, src[k]]));
}

async function itemAction(c: ActionCtx, cat: keyof typeof CATEGORIES): Promise<string> {
  const what = CATEGORIES[cat].label;
  const id = int(c.form.id);
  if (c.form.action === 'delete') {
    return guard(c, async () => {
      await itemDelete(cat, id);
      await setFlash(what + ' dihapus.' + TRASH_HINT);
    });
  }
  try {
    const saved = await itemSave(cat, id, c.form);
    const label = (await itemGet(saved))!.label;
    await setFlash(what + ' ' + label + (id ? ' disimpan.' : ' ditambahkan.'));
    if (!id && c.form.again) {
      // "Simpan & tambah lagi": spesifikasi dan ruangan dipertahankan, label dan SN dikosongkan.
      await setReopen({ modal: '#item-modal', data: pick(c.form, ITEM_FORM_KEYS.filter((k) => !['id', 'label', 'serial'].includes(k))), error: null });
    }
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    await setReopen({ modal: '#item-modal', data: pick(c.form, ITEM_FORM_KEYS), error: e.message });
  }
  return c.back;
}

async function modelAction(c: ActionCtx, cat: keyof typeof CATEGORIES): Promise<string> {
  const what = CATEGORIES[cat].label;
  const id = int(c.form.id);
  return guard(c, async () => {
    if (c.form.action === 'delete') {
      await modelDelete(cat, id);
      await setFlash('Master dihapus. Data ' + what + ' yang memakainya tidak berubah.' + TRASH_HINT);
    } else {
      await modelSave(cat, id, c.form);
      await setFlash(id ? 'Master disimpan. Data ' + what + ' yang sudah ada tidak ikut berubah.' : 'Master ditambahkan.');
    }
  });
}

async function assignmentAction(c: ActionCtx, cat: keyof typeof CATEGORIES): Promise<string> {
  const what = CATEGORIES[cat].label;
  const id = int(c.form.id);
  return guard(c, async () => {
    if (c.form.action === 'delete') {
      await assignmentDelete(id);
      await setFlash('Catatan peminjaman dihapus.' + TRASH_HINT);
    } else {
      const a = await inventoryReturn(id, c.form);
      await setFlash(what + ' ' + a.label + ' dikembalikan oleh ' + a.holder_name + '.');
    }
  });
}

const FINISH_KEYS = ['label', 'serial', 'brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'room'];

async function repairAction(c: ActionCtx, group: keyof typeof REPAIR_GROUPS): Promise<string> {
  const cats = REPAIR_GROUPS[group][1];
  const r = await repairGet(int(c.form.id));
  if (!r || !cats.includes(r.category)) {
    await setFlash('Permintaan perbaikan tidak ditemukan.', 'danger');
    return c.back;
  }
  try {
    if (c.form.action === 'delete') {
      await repairDelete(r.id);
      await setFlash('FPP ' + r.fpp_no + ' dihapus.' + (r.finished_at === null ? ' Status ' + r.item_label + ' dikembalikan.' : '') + TRASH_HINT);
    } else {
      const done = await repairFinish(r.id, c.form);
      await setFlash(done.message);
    }
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    await setFlash(e.message, 'danger');
    // Buka lagi popup Selesai dengan isian yang sudah diketik.
    await setReopen({ finish: { id: r.id, outcome: str(c.form.outcome), item: pick(c.form.item ?? {}, FINISH_KEYS), finish_note: clean(c.form.finish_note, 200), error: e.message } });
  }
  return c.back;
}

// ---------------------------------------------------------------- pengaturan

const handlers: Record<string, Handler> = {
  '/admin/levels': (c) => guard(c, async () => {
    const id = int(c.form.id);
    if (c.form.action === 'delete') {
      await levelDelete(id);
      await setFlash('Jenjang dihapus.' + TRASH_HINT);
    } else {
      await levelSave(id, c.form);
      await setFlash(id ? 'Jenjang disimpan.' : 'Jenjang ditambahkan.');
    }
  }),

  '/admin/form-settings': async (c) => {
    const mode = str(c.form.mode);
    const date = str(c.form.date).trim();
    if (!own(HANDOVER_DATE_MODES, mode)) {
      await setFlash('Pilihan tanggal tidak dikenal.', 'danger');
    } else if (mode === 'fixed' && (!isDate(date) || date < '2000-01-01' || date > '2100-12-31')) {
      await setFlash('Isi tanggal tetap yang valid.', 'danger');
    } else {
      await settingSet('handover_date_mode', mode);
      if (mode === 'fixed') await settingSet('handover_date', date);
      await setFlash('Pengaturan form serah terima disimpan.');
    }
    return '/admin/form-settings';
  },

  '/admin/identity': async (c) => {
    requirePin(c);
    if (c.form.section === 'ssl') return sslAction(c);
    const appName = clean(c.form.app_name, 60);
    const school = clean(c.form.school_name, 80);
    const location = clean(c.form.school_location, 60);
    if (!appName || !school) {
      await setFlash('Nama aplikasi dan nama sekolah wajib diisi.', 'danger');
      return '/admin/identity';
    }
    await settingSet('app_name', appName);
    await settingSet('school_name', school);
    await settingSet('school_location', location);
    if (own(THEMES, c.form.ui_theme)) await settingSet('ui_theme', c.form.ui_theme);
    await setFlash('Identitas disimpan.');
    return '/admin/identity';
  },

  '/admin/assistants': async (c) => {
    requirePin(c);
    const id = int(c.form.id);
    try {
      if (c.form.action === 'delete') {
        const email = await value<string>('SELECT email::text FROM assistants WHERE id = ?', [id]);
        if (email === null) throw new InventoryError('Email tidak ditemukan.');
        await exec('DELETE FROM assistants WHERE id = ?', [id]);
        await exec('DELETE FROM sessions WHERE kind = ? AND email = ?', ['staff', email]);
        await setFlash(email + ' tidak lagi bisa masuk ke panel.');
      } else {
        const email = str(c.form.email).trim().toLowerCase();
        const name = clean(c.form.name, 80);
        const role = str(c.form.role) === 'viewer' ? 'viewer' : 'admin';
        const roleLabel = ROLES[role].label.toLowerCase();
        if (!validEmail(email)) throw new InventoryError('Email tidak valid.');
        const { domains } = await googleConfig();
        if (domains.length && !domains.includes(email.split('@')[1])) throw new InventoryError('Harus email sekolah (@' + domains.join(', @') + ').');
        const other = await one('SELECT id FROM assistants WHERE email = ?', [email]);
        if (other && other.id !== id) throw new InventoryError(email + ' sudah terdaftar.');
        if (id) {
          const n = await exec('UPDATE assistants SET email = ?, name = ?, role = ? WHERE id = ?', [email, name, role, id]);
          if (!n) throw new InventoryError('Email tidak ditemukan.');
          await setFlash(email + ' disimpan sebagai ' + roleLabel + '. Perubahan peran langsung berlaku.');
        } else {
          if (Number(await value('SELECT COUNT(*) FROM assistants')) >= 200) throw new InventoryError('Paling banyak 200 email.');
          await exec('INSERT INTO assistants (email, name, role) VALUES (?, ?, ?)', [email, name, role]);
          await setFlash(email + ' ditambahkan sebagai ' + roleLabel + '. Masuk dari halaman login dengan tombol "Masuk dengan Google".');
        }
      }
    } catch (e) {
      if (!(e instanceof InventoryError)) throw e;
      await setFlash(e.message, 'danger');
    }
    return '/admin/assistants';
  },

  '/admin/google': async (c) => {
    requirePin(c);
    const clientId = str(c.form.client_id).trim();
    const secret = str(c.form.client_secret).trim();
    const domains = [...new Set(str(c.form.domains).split(',').map((d) => d.trim().replace(/^@+/, '').toLowerCase()).filter(Boolean))];
    let error = '';
    if (clientId !== '' && !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) {
      error = 'Client ID tidak dikenali. Bentuknya seperti 1234567890-abc123.apps.googleusercontent.com';
    } else if (secret.length > 200) {
      error = 'Client Secret terlalu panjang.';
    } else if (!domains.length) {
      error = 'Isi minimal satu domain email sekolah.';
    } else {
      const bad = domains.find((d) => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d));
      if (bad) error = 'Domain tidak valid: ' + bad;
    }
    if (error) {
      await setFlash(error, 'danger');
      await setReopen({ google: { client_id: clientId, domains: str(c.form.domains) } });
      return '/admin/google';
    }
    await settingSet('google_client_id', clientId);
    if (secret !== '') await settingSet('google_client_secret', secret); // kosong = secret lama dipakai
    await settingSet('google_domains', domains.join(','));
    await setFlash('Pengaturan login Google disimpan.');
    return '/admin/google';
  },

  '/admin/pin': async (c) => {
    requirePin(c);
    const neu = str(c.form.new_pin);
    if (!(await pinMatches(str(c.form.old_pin)))) await setFlash('PIN lama salah.', 'danger');
    else if (!pinValidFormat(neu)) await setFlash('PIN baru harus 6 digit angka.', 'danger');
    else if (neu !== str(c.form.new_pin_confirm)) await setFlash('Konfirmasi PIN baru tidak sama.', 'danger');
    else {
      await pinSet(neu);
      await setFlash('PIN berhasil diganti.');
    }
    return '/admin/pin';
  },

  '/admin/import': importAction,

  '/admin/backup': async (c) => {
    requirePin(c);
    const action = str(c.form.action);
    if (action === 'create') {
      const name = await createBackup().catch(async (e) => { await logEvent('error', 'backup', 'Backup manual gagal: ' + errorText(e)); throw e; });
      await logEvent('info', 'backup', 'Backup manual dibuat: ' + name);
      await setFlash('Backup dibuat: ' + name + '. Unduh dari daftar di bawah dan simpan di luar server.');
      return '/admin/backup';
    }
    if (action === 'drive_now') {
      const r = await driveBackup('manual');
      await setFlash('Backup terunggah ke Google Drive: ' + r.name + ' (' + formatBytes(r.size) + ')' + (r.removed ? '; ' + r.removed + ' backup lama di Drive dihapus' : '') + '.');
      return '/admin/backup';
    }
    if (action === 'drive_schedule') {
      await driveSaveSchedule(str(c.form.schedule), int(c.form.weekday), int(c.form.monthday), int(c.form.keep));
      const s = await driveState();
      await logEvent('info', 'drive', 'Jadwal backup Google Drive diubah: ' + scheduleText(s) + ', simpan ' + s.keep);
      await setFlash('Jadwal backup Google Drive: ' + scheduleText(s) + '. Disimpan ' + s.keep + ' backup terakhir di Drive.');
      return '/admin/backup';
    }
    if (action === 'drive_disconnect') {
      await driveDisconnect();
      await logEvent('info', 'drive', 'Google Drive diputuskan');
      await setFlash('Google Drive diputuskan. File backup yang sudah ada di Drive tidak dihapus.');
      return '/admin/backup';
    }
    if (action !== 'restore') return '/admin/backup';
    if (str(c.form.confirm).trim() !== 'PULIHKAN') {
      await setFlash('Ketik PULIHKAN (huruf besar) untuk mengonfirmasi.', 'danger');
      return '/admin/backup';
    }
    let file: string | null = null;
    let tmp: string | null = null;
    let label = '';
    if (c.file && c.file.size > 0) {
      tmp = file = await saveUpload(c.file);
      label = c.file.name;
    } else if (str(c.form.backup)) {
      file = backupPath(str(c.form.backup));
      label = str(c.form.backup);
    }
    if (!file) throw new InventoryError('Pilih file backup dari komputer atau dari daftar backup di server.');
    if (tmp && isSqlite(tmp)) return legacyRestore(tmp, label);
    let before: string;
    try {
      before = await restoreBackup(file);
    } catch (e) {
      await logEvent('error', 'restore', 'Restore dari ' + label + ' gagal: ' + errorText(e));
      throw e;
    } finally {
      if (tmp) rmSync(tmp, { force: true });
    }
    // Tabel sesi ikut diganti isi backup: buat sesi baru untuk admin yang sedang memulihkan.
    await createSession('pin');
    await logEvent('warning', 'restore', 'Database dipulihkan dari ' + label + ' (semua data diganti isi backup)', 'Kondisi sebelum restore: ' + before);
    await setFlash('Database dipulihkan dari ' + label + '. Kondisi sebelum restore disimpan sebagai ' + before + '.');
    return '/admin/backup';
  },
  '/admin/bulk-delete': bulkAction,
  '/admin/trash': trashAction,
  '/admin/logs': async (c) => {
    requirePin(c);
    const action = str(c.form.action);
    if (action === 'seen') {
      await logMarkSeen();
      await setFlash('Log ditandai sudah dibaca. Peringatan di Dashboard muncul lagi hanya bila ada error baru.');
      return str(c.form.back) === '/admin' ? '/admin' : '/admin/logs';
    }
    if (action === 'clear') {
      const n = await logClear();
      await logMarkSeen();
      await logEvent('info', 'server', 'Log dikosongkan (' + n + ' catatan dihapus)');
      await setFlash('Log dikosongkan (' + n + ' catatan dihapus).');
      return '/admin/logs';
    }
    throw new InventoryError('Aksi tidak dikenal.');
  },
};

/** Restore dari database versi PHP lama (app.sqlite): data dikonversi ke PostgreSQL. */
async function legacyRestore(tmp: string, label: string): Promise<string> {
  let r: Awaited<ReturnType<typeof importLegacySqlite>>;
  try {
    r = await importLegacySqlite(tmp);
  } catch (e) {
    await logEvent('error', 'restore', 'Impor database lama ' + label + ' gagal: ' + errorText(e));
    throw e;
  } finally {
    rmSync(tmp, { force: true });
  }
  const summary = r.counts.filter(([, n]) => n > 0).map(([what, n]) => n + ' ' + what).join(', ') || 'kosong';
  await logEvent('warning', 'restore', 'Data diganti isi database versi lama ' + label + ' (' + summary + ')', 'Kondisi sebelum impor: ' + r.before);
  await setFlash('Database versi lama (' + label + ') berhasil dipindahkan: ' + summary
    + '. PIN admin tetap PIN yang sekarang. Kondisi sebelumnya disimpan sebagai ' + r.before + '.');
  return '/admin/backup';
}

/** Pengaturan > Trash: pulihkan (semua admin); hapus permanen dan kosongkan (khusus PIN). */
async function trashAction(c: ActionCtx): Promise<string> {
  return guard(c, async () => {
    const action = str(c.form.action);
    if (action === 'restore') {
      const what = await trashRestore(int(c.form.id));
      await logEvent('info', 'trash', 'Dipulihkan dari Trash: ' + what);
      await setFlash(what + ' dipulihkan.');
    } else if (action === 'restore_batch') {
      const r = await trashRestoreBatch(str(c.form.batch));
      await logEvent(r.failed.length ? 'warning' : 'info', 'trash', 'Pulihkan kelompok dari Trash: ' + r.done + ' dipulihkan' + (r.failed.length ? ', ' + r.failed.length + ' gagal' : ''), r.failed.join('\n'));
      await setFlash(r.done + ' data dipulihkan.' + (r.failed.length ? ' ' + r.failed.length + ' gagal: ' + r.failed.slice(0, 3).join(' ') + (r.failed.length > 3 ? ' …' : '') : ''), r.failed.length ? 'warning' : 'success');
    } else if (action === 'forget') {
      requirePin(c);
      const what = await trashForget(int(c.form.id));
      if (what) await logEvent('warning', 'trash', 'Dihapus permanen dari Trash: ' + what);
      await setFlash(what ? what + ' dihapus permanen.' : 'Data sudah tidak ada di Trash.');
    } else if (action === 'empty') {
      requirePin(c);
      const n = await trashEmpty();
      await logEvent('warning', 'trash', 'Trash dikosongkan: ' + n + ' catatan dihapus permanen');
      await setFlash('Trash dikosongkan (' + n + ' catatan dihapus permanen).');
      return '/admin/trash';
    } else {
      throw new InventoryError('Aksi tidak dikenal.');
    }
  });
}

/** Pengaturan > Identitas & SSL: antrekan permintaan untuk itinv-domain (root, lewat itinv-ssl.path). */
async function sslAction(c: ActionCtx): Promise<string> {
  const back = '/admin/identity#ssl';
  const action = str(c.form.action) as SslAction;
  if (!own(SSL_ACTION_LABEL, action) || action === ('invalid' as SslAction)) {
    await setFlash('Aksi tidak dikenal.', 'danger');
    return back;
  }
  const data: Record<string, unknown> = {};
  if (action === 'apply') {
    const domain = cleanDomain(str(c.form.domain));
    const ip = str(c.form.ip).trim();
    const email = str(c.form.email).trim();
    const proxy = c.form.ssl === 'proxy';
    const ssl = c.form.ssl === '1';
    const primary = str(c.form.primary) === 'ip' ? 'ip' : 'domain';
    const err = (m: string) => { throw new InventoryError(m); };
    try {
      if (!domain && !ip) err('Isi domain atau alamat IP.');
      if (domain && !validDomain(domain)) err('Domain tidak valid, contoh: it.sekolah.sch.id');
      if (ip && !validIpv4(ip)) err('Alamat IP tidak valid (IPv4), contoh: 203.0.113.10');
      if (ip && ssl && privateIpv4(ip)) err(`${ip} adalah IP privat; Let's Encrypt hanya memberi sertifikat untuk IP publik.`);
      if (email && (email.length > 120 || !EMAIL_RE.test(email))) err('Email tidak valid.');
      if (proxy && !domain) err('Mode reverse proxy butuh domain (domain yang diteruskan aaPanel / Cloudflare ke server ini).');
    } catch (e) {
      await setFlash(errorText(e), 'danger');
      return back;
    }
    const hosts = proxy ? [domain, ip] : primary === 'ip' ? [ip, domain] : [domain, ip];
    data.hosts = hosts.filter(Boolean);
    data.email = email;
    data.ssl = proxy ? 'proxy' : ssl;
    await settingSet('ssl_domain', domain);
    await settingSet('ssl_ip', ip);
    await settingSet('ssl_email', email);
    await settingSet('ssl_primary', primary);
    await settingSet('ssl_enabled', proxy ? 'proxy' : ssl ? '1' : '0');
  }
  try {
    sslRequest(action, data);
  } catch (e) {
    await setFlash(errorText(e), 'danger');
    return back;
  }
  await logEvent('info', 'ssl', 'Permintaan dikirim: ' + SSL_ACTION_LABEL[action]
    + (action === 'apply' ? ` (${(data.hosts as string[]).join(', ')}${data.ssl === 'proxy' ? ', HTTPS lewat reverse proxy' : data.ssl ? ', HTTPS' : ', tanpa HTTPS'})` : ''));
  await setFlash(action === 'apply'
    ? 'Permintaan dikirim. Proses berjalan di server (bisa 1–2 menit); halaman ini memuat ulang sendiri.'
    : 'Permintaan dikirim.');
  return back;
}

function requirePin(c: ActionCtx): void {
  if (c.session.kind !== 'pin') throw new InventoryError(PIN_DENIED);
}

// ---------------------------------------------------------------- impor CSV

async function importAction(c: ActionCtx): Promise<string> {
  const types = importTypes();
  const requested = str(c.form.type || c.query.get('type'));
  const type = own(types, requested) ? requested : 'laptop';
  const action = str(c.form.action);
  await exec("DELETE FROM import_uploads WHERE created_at < now() - interval '1 day'");
  try {
    if (action === 'upload') {
      const file = c.file;
      if (!file || file.size === 0) throw new InventoryError('Pilih file CSV dulu.');
      if (file.size > IMPORT_MAX_BYTES) throw new InventoryError('File lebih dari 2 MB. Pecah menjadi beberapa file.');
      if (/\.(xlsx?|ods)$/i.test(file.name)) {
        throw new InventoryError('File Excel belum bisa dibaca langsung. Di Excel pilih File > Save As > "CSV UTF-8 (Comma delimited)", lalu unggah file .csv-nya.');
      }
      const parsed = csvParse(new Uint8Array(await file.arrayBuffer()));
      if (!parsed.rows.length) throw new InventoryError('File hanya berisi judul kolom, belum ada data.');
      importColumns(type, parsed.header); // cek kolom wajib sebelum disimpan
      const token = randomBytes(12).toString('hex');
      await exec('DELETE FROM import_uploads WHERE session_id = ?', [c.session.id]);
      await exec('INSERT INTO import_uploads (token, session_id, type, file_name, data) VALUES (?, ?, ?, ?, (?::text)::jsonb)',
        [token, c.session.id, type, Array.from(file.name).slice(0, 120).join(''), JSON.stringify(parsed)]);
      return '/admin/import' + qs({ type, preview: token });
    }
    if (action === 'commit' || action === 'cancel') {
      const token = str(c.form.token);
      const up = await one('SELECT * FROM import_uploads WHERE token = ? AND session_id = ?', [token, c.session.id]);
      await exec('DELETE FROM import_uploads WHERE token = ?', [token]);
      if (!up) throw new InventoryError('Pratinjau impor sudah tidak berlaku. Unggah file lagi.');
      if (action === 'cancel') {
        await setFlash('Impor dibatalkan.', 'secondary');
        return '/admin/import' + qs({ type: up.type });
      }
      const result = await importRun(up.type, up.data, true, up.file_name);
      const n = result.counts;
      await logEvent(n.error ? 'warning' : 'info', 'import', `Impor ${types[up.type].title} dari ${up.file_name}: ${n.new} baru, ${n.update} diperbarui, ${n.same} sama` + (n.error ? `, ${n.error} baris dilewati karena galat` : ''));
      await setFlash(types[up.type].title + ': ' + n.new + ' baru, ' + n.update + ' diperbarui, ' + n.same + ' sama' + (n.error ? ', ' + n.error + ' baris dilewati karena galat' : '') + '.'
        + (result.batch_id && n.new ? ' Bila salah, impor ini bisa dibatalkan di Pengaturan > Hapus Massal (login PIN).' : ''), n.error ? 'warning' : 'success');
      return '/admin/import' + qs({ type: up.type });
    }
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    await setFlash(e.message, 'danger');
  }
  return '/admin/import' + qs({ type });
}

// ---------------------------------------------------------------- hapus massal

/** Salinan database (pg_dump) sebelum hapus massal. 10 terakhir disimpan. Mengembalikan nama file. */
async function backupBeforeDelete(): Promise<string> {
  try {
    return (await createBackup('sebelum-hapus')).replace(/^sebelum-hapus\//, '');
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    throw new InventoryError('Salinan database sebelum hapus gagal dibuat, jadi tidak ada yang dihapus. ' + e.message);
  }
}

async function bulkAction(c: ActionCtx): Promise<string> {
  requirePin(c);
  const types = importTypes();
  const action = str(c.form.action);
  const expect = c.form.expect === undefined ? -1 : int(c.form.expect);
  const target = own(types, str(c.query.get('target'))) ? str(c.query.get('target')) : 'students';
  const f = bulkFilter(Object.fromEntries(c.query.entries()));
  f.batch = '';
  const filterQuery = qs({ target, ...f, preview: 1 });
  const back = action === 'undo' ? '/admin/bulk-delete' + qs({ undo: int(c.form.batch_id) }) : '/admin/bulk-delete' + filterQuery;
  if (str(c.form.confirm).trim() !== 'HAPUS') {
    await setFlash('Ketik HAPUS (huruf besar) untuk mengonfirmasi.', 'danger');
    return back;
  }
  try {
    const batch = action === 'undo' ? await importBatchGet(int(c.form.batch_id)) : null;
    if (action === 'undo' && !batch) throw new InventoryError('Riwayat impor tidak ditemukan.');
    const backup = await backupBeforeDelete();
    let r;
    let what: string;
    if (batch) {
      what = 'Impor ' + (types[batch.type]?.title ?? batch.type) + ' dibatalkan';
      r = await trashBatch(what + ' (' + batch.file_name + ')', () => importUndo(batch.id, true, expect));
    } else {
      what = types[target].title;
      r = await trashBatch('Hapus massal ' + what, () => bulkDelete([target], f, true, expect));
    }
    await logEvent('warning', 'bulk', what + ': ' + r.deleted + ' data dihapus' + (r.skipped ? ', ' + r.skipped + ' dilewati' : ''), 'Salinan database sebelum hapus: ' + backup);
    await setFlash(what + ': ' + r.deleted + ' data dihapus' + (r.skipped ? ', ' + r.skipped + ' dilewati karena punya riwayat' : '') + '. Salinan database sebelum hapus: ' + backup + '.' + (r.deleted ? TRASH_HINT : ''));
    return '/admin/bulk-delete';
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e;
    await setFlash(e.message, 'danger');
    return back;
  }
}

// ---------------------------------------------------------------- dispatcher

export async function runAction(c: ActionCtx): Promise<string> {
  const fixed = handlers[c.path];
  if (fixed) return (await fixed(c)) ?? c.back;
  const route = pageRoute(c.path.replace(/^\/admin\//, ''));
  if (!route) throw new InventoryError('Halaman tidak dikenal.');
  switch (route.view) {
    case 'people': return peopleAction(c, route.ptype);
    case 'items': return itemAction(c, route.cat);
    case 'models': return modelAction(c, route.cat);
    case 'assignments': return assignmentAction(c, route.cat);
    case 'repairs': return repairAction(c, route.group);
    default: return c.back;
  }
}

export { actorOf, catHas };
