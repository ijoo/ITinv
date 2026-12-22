// Kategori barang, jenis pemegang, status, dan menu. Sama dengan konstanta di IT/app/inventory.php,
// dengan alamat halaman tanpa ".php".

import pkg from '../../package.json';

/** Versi aplikasi: satu sumber, dari package.json (naikkan dengan npm version patch|minor|major). */
export const APP_VERSION: string = pkg.version;

export type Cat = 'laptop' | 'chromebook' | 'printer' | 'switch' | 'ap' | 'monitor' | 'pc' | 'scanner' | 'others';
export type HolderType = 'teacher' | 'student';
export type Field = 'model' | 'spec' | 'room';

export interface CatCfg {
  label: string;
  icon: string;
  kind: 'assign' | 'peripheral';
  holder?: HolderType;
  fields: Field[];
  url: string;
  models_url?: string;
  track_url?: string;
  assign_url?: string;
}

/** kind 'assign' = dipinjamkan ke orang (holder), 'peripheral' = terpasang di ruangan. */
export const CATEGORIES: Record<Cat, CatCfg> = {
  laptop: {
    label: 'Laptop', icon: 'ri-macbook-line', kind: 'assign', holder: 'teacher', fields: ['model', 'spec'],
    url: '/admin/laptops', models_url: '/admin/models', track_url: '/admin/track', assign_url: '/admin/assignments',
  },
  chromebook: {
    label: 'Chromebook', icon: 'ri-device-line', kind: 'assign', holder: 'student', fields: ['model', 'spec'],
    url: '/admin/chromebooks', models_url: '/admin/chromebook-models', track_url: '/admin/chromebook-track', assign_url: '/admin/chromebook-assignments',
  },
  printer: { label: 'Printer', icon: 'ri-printer-line', kind: 'peripheral', fields: ['model', 'room'], url: '/admin/printers' },
  switch: { label: 'Switch', icon: 'ri-server-line', kind: 'peripheral', fields: ['model', 'room'], url: '/admin/switches' },
  ap: { label: 'Access Point', icon: 'ri-wifi-line', kind: 'peripheral', fields: ['model', 'room'], url: '/admin/access-points' },
  monitor: { label: 'Monitor', icon: 'ri-tv-2-line', kind: 'peripheral', fields: ['model', 'room'], url: '/admin/monitors' },
  pc: { label: 'PC', icon: 'ri-computer-line', kind: 'peripheral', fields: ['spec', 'room'], url: '/admin/pcs' },
  scanner: { label: 'Scanner', icon: 'ri-scan-2-line', kind: 'peripheral', fields: ['model', 'room'], url: '/admin/scanners' },
  // Peralatan IT lain (keyboard, webcam, mouse, ...). Kunci "others", bukan "other": "other" = FPP barang di luar data.
  others: { label: 'Others', icon: 'ri-keyboard-box-line', kind: 'peripheral', fields: ['model', 'room'], url: '/admin/others' },
};
export const CAT_KEYS = Object.keys(CATEGORIES) as Cat[];

export type Status3 = [label: string, cls: string];

export const TEACHER_STATUS: Record<string, Status3> = { active: ['Aktif', 'text-bg-success'], resign: ['Resign', 'text-bg-secondary'] };
export const STUDENT_STATUS: Record<string, Status3> = { active: ['Aktif', 'text-bg-success'], left: ['Keluar', 'text-bg-secondary'] };

export interface HolderCfg {
  table: 'teachers' | 'students';
  col: 'teacher_id' | 'student_id';
  label: string;
  code: 'nip' | 'nis';
  code_label: string;
  out: string;
  status: Record<string, Status3>;
  cat: Cat;
  url: string;
}

export const HOLDERS: Record<HolderType, HolderCfg> = {
  teacher: { table: 'teachers', col: 'teacher_id', label: 'Guru', code: 'nip', code_label: 'NIP', out: 'resign', status: TEACHER_STATUS, cat: 'laptop', url: '/admin/teachers' },
  student: { table: 'students', col: 'student_id', label: 'Siswa', code: 'nis', code_label: 'NIS', out: 'left', status: STUDENT_STATUS, cat: 'chromebook', url: '/admin/students' },
};

export const ITEM_STATUS: Record<string, Status3> = {
  available: ['Tersedia', 'text-bg-success'],
  assigned: ['Dipinjam', 'text-bg-primary'],
  repair: ['Perbaikan', 'text-bg-info'],
  broken: ['Rusak', 'text-bg-warning'],
  lost: ['Hilang', 'text-bg-danger'],
  disposed: ['Dihapuskan', 'text-bg-secondary'],
};
/** "Dipinjam" lewat serah terima, "Perbaikan" lewat menu Perbaikan. */
export const MANUAL_STATUS = ['available', 'broken', 'lost', 'disposed'];
export const RETURN_STATUS = ['available', 'broken', 'lost'];
export const RETURN_LABELS: Record<string, string> = {
  available: 'Kembali baik', broken: 'Kembali rusak', lost: 'Hilang', transfer: 'Dipindahkan', replaced: 'Diganti baru',
};
export const REPAIRABLE_STATUS = ['available', 'assigned', 'broken'];
export const DEFAULT_LEVELS = ['KG', 'EL', 'JH', 'SH', 'Staff', 'Leader'];
export const PER_PAGE = 50;
/** Kelas siswa (tingkat). Naik kelas dari kelas terakhir = lulus (Keluar). */
export const GRADES = [4, 5, 6, 7, 8, 9, 10, 11, 12];
export const LAST_GRADE = GRADES[GRADES.length - 1];
export const SEARCH_LIMIT = 10;
export const HANDOVER_PRINT_LIMIT = 100;

export const REPAIR_OTHER = 'other';
export type RepairGroup = 'laptop' | 'chromebook' | 'peripheral' | 'other';
/** Kelompok menu Perbaikan => [judul, kategori, url]. */
export const REPAIR_GROUPS: Record<RepairGroup, [string, string[], string]> = {
  laptop: ['Laptop', ['laptop'], '/admin/repairs-laptop'],
  chromebook: ['Chromebook', ['chromebook'], '/admin/repairs-chromebook'],
  peripheral: ['Periferal', ['printer', 'switch', 'ap', 'monitor', 'pc', 'scanner', 'others'], '/admin/repairs-peripheral'],
  other: ['Lain-Lain', ['other'], '/admin/repairs-other'],
};

export const HANDOVER_DATE_MODES: Record<string, string> = {
  assigned: 'Tanggal serah masing-masing peminjaman',
  fixed: 'Tanggal tetap untuk semua form',
  blank: 'Kosong (ditulis tangan)',
};

export function catCfg(cat: string): CatCfg {
  const c = CATEGORIES[cat as Cat];
  if (!c) throw new Error('Kategori tidak dikenal: ' + cat);
  return c;
}

export function isCat(cat: string): cat is Cat {
  return cat in CATEGORIES;
}

export function catHas(cat: string, field: Field): boolean {
  return catCfg(cat).fields.includes(field);
}

export const ASSIGN_CATS = CAT_KEYS.filter((c) => CATEGORIES[c].kind === 'assign');
export const PERIPHERAL_CATS = CAT_KEYS.filter((c) => CATEGORIES[c].kind === 'peripheral');

/** "Merk/Type" untuk laptop/Chromebook, "Type" untuk periferal. */
export function typeLabel(cat: string): string {
  return catCfg(cat).kind === 'assign' ? 'Merk/Type' : 'Type';
}

/** Kelompok Perbaikan untuk satu kategori barang. */
export function repairGroupOf(cat: string): RepairGroup {
  if (cat === 'laptop' || cat === 'chromebook' || cat === 'other') return cat;
  return 'peripheral';
}

export interface MenuItem {
  label: string;
  url?: string;
  icon: string;
  children?: MenuItem[];
}

export const ADMIN_MENU: MenuItem[] = [
  { label: 'Dashboard', url: '/admin', icon: 'ri-dashboard-line' },
  { label: 'Data User', icon: 'ri-group-line', children: [
    { label: 'Guru', url: '/admin/teachers', icon: 'ri-user-line' },
    { label: 'Siswa', url: '/admin/students', icon: 'ri-graduation-cap-line' },
  ] },
  { label: 'Data Laptop', icon: 'ri-macbook-line', children: [
    { label: 'Master', url: '/admin/models', icon: 'ri-stack-line' },
    { label: 'Data Laptop', url: '/admin/laptops', icon: 'ri-list-check-2' },
    { label: 'Lacak Laptop', url: '/admin/track', icon: 'ri-search-eye-line' },
    { label: 'Serah Terima', url: '/admin/assignments', icon: 'ri-arrow-left-right-line' },
  ] },
  { label: 'Data Chromebook', icon: 'ri-device-line', children: [
    { label: 'Master', url: '/admin/chromebook-models', icon: 'ri-stack-line' },
    { label: 'Data Chromebook', url: '/admin/chromebooks', icon: 'ri-list-check-2' },
    { label: 'Lacak Chromebook', url: '/admin/chromebook-track', icon: 'ri-search-eye-line' },
    { label: 'Serah Terima', url: '/admin/chromebook-assignments', icon: 'ri-arrow-left-right-line' },
  ] },
  { label: 'Periferal', icon: 'ri-plug-line', children: [
    { label: 'Printer', url: '/admin/printers', icon: 'ri-printer-line' },
    { label: 'Switch', url: '/admin/switches', icon: 'ri-server-line' },
    { label: 'Access Point', url: '/admin/access-points', icon: 'ri-wifi-line' },
    { label: 'Monitor', url: '/admin/monitors', icon: 'ri-tv-2-line' },
    { label: 'PC', url: '/admin/pcs', icon: 'ri-computer-line' },
    { label: 'Scanner', url: '/admin/scanners', icon: 'ri-scan-2-line' },
    { label: 'Others', url: '/admin/others', icon: 'ri-keyboard-box-line' },
  ] },
  { label: 'Perbaikan', icon: 'ri-tools-line', children: [
    { label: 'Laptop', url: '/admin/repairs-laptop', icon: 'ri-macbook-line' },
    { label: 'Chromebook', url: '/admin/repairs-chromebook', icon: 'ri-device-line' },
    { label: 'Periferal', url: '/admin/repairs-peripheral', icon: 'ri-plug-line' },
    { label: 'Lain-Lain', url: '/admin/repairs-other', icon: 'ri-plug-2-line' },
  ] },
  { label: 'Pengaturan', icon: 'ri-settings-3-line', children: [
    { label: 'Identitas & SSL', url: '/admin/identity', icon: 'ri-building-line' },
    { label: 'Jenjang', url: '/admin/levels', icon: 'ri-node-tree' },
    { label: 'Form Serah Terima', url: '/admin/form-settings', icon: 'ri-file-text-line' },
    { label: 'Impor / Ekspor', url: '/admin/import', icon: 'ri-file-transfer-line' },
    { label: 'Backup & Restore', url: '/admin/backup', icon: 'ri-database-2-line' },
    { label: 'Hapus Massal', url: '/admin/bulk-delete', icon: 'ri-delete-bin-2-line' },
    { label: 'Trash', url: '/admin/trash', icon: 'ri-recycle-line' },
    { label: 'Admin & Viewer', url: '/admin/assistants', icon: 'ri-shield-user-line' },
    { label: 'Login Google', url: '/admin/google', icon: 'ri-google-line' },
    { label: 'Ganti PIN', url: '/admin/pin', icon: 'ri-lock-password-line' },
    { label: 'Log', url: '/admin/logs', icon: 'ri-file-list-3-line' },
  ] },
];

/**
 * Peran: superadmin = login PIN (semua menu); admin dan viewer = email Google yang terdaftar di Pengaturan > Admin &
 * Viewer. Admin: semua menu kecuali PIN_ONLY_PAGES. Viewer: hanya melihat dan mencari di VIEWER_PAGES.
 */
export type Role = 'superadmin' | 'admin' | 'viewer';
export const ROLES: Record<Role, { label: string; desc: string }> = {
  superadmin: { label: 'Superadmin', desc: 'Login PIN: semua menu, termasuk pengaturan sistem.' },
  admin: { label: 'Admin', desc: 'Kelola semua data: tambah, ubah, hapus, serah terima, perbaikan, impor/ekspor.' },
  viewer: { label: 'Viewer', desc: 'Hanya melihat dan mencari Data Laptop dan Data Chromebook. Tidak bisa menambah, mengubah, menghapus, atau ekspor.' },
};
/** Peran yang bisa diberikan ke email Google. */
export const GOOGLE_ROLES: Role[] = ['admin', 'viewer'];
/** Halaman yang boleh dibuka viewer (yang pertama = halaman awal viewer). */
export const VIEWER_PAGES = ['/admin/laptops', '/admin/chromebooks'];

/** Halaman yang hanya bisa dibuka setelah masuk dengan PIN; disembunyikan dari menu login email. */
export const PIN_ONLY_PAGES = ['/admin/assistants', '/admin/google', '/admin/pin', '/admin/bulk-delete', '/admin/identity', '/admin/backup', '/admin/logs'];
