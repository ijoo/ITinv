# Arsitektur ITinv

Pelengkap `CLAUDE.md`. Isinya: cara kerja tiap bagian, keputusan desain, dan jebakan yang pernah terjadi. Bila kode
berubah, perbarui dokumen ini di commit yang sama.

## 1. Server produksi (hasil install.sh)

| Lokasi | Isi |
|---|---|
| `/opt/itinv/releases/<waktu>` | Satu folder per versi yang dibangun (3 terakhir disimpan) |
| `/opt/itinv/app` | Symlink ke rilis aktif |
| `/opt/itinv/repo` | Clone git (sumber `itinv-update`); sumbernya dicatat di `/etc/itinv/deploy` |
| `/etc/itinv/env` | Environment service: `PORT`, `APP_URL`, `DATABASE_URL`, `AUTH_SECRET`, `SETUP_TOKEN`, `BACKUP_DIR`, `TZ`, opsional `SSL_MODE=proxy` |
| `/var/backups/itinv` | Backup `.dump` (harian, manual, `sebelum-*`) |
| `/var/lib/itinv` | Jembatan SSL: `ssl-request/request.json` (ditulis aplikasi) dan `ssl-status.json` (ditulis root) |
| `/usr/local/sbin/itinv-*` | Perintah server: `update`, `backup`, `restore`, `domain`, `reset-pin` |

**Komponen yang berjalan:**
- Service `itinv` (user `itinv`, `next start` di `127.0.0.1:$PORT`) dan nginx di depannya.
- Database PostgreSQL `itinv`.
- Timer:

| Timer | Jadwal | Tugas |
|---|---|---|
| `itinv-backup.timer` | 23.00 zona waktu sekolah | Backup harian, lalu `POST /api/cron/drive`, yang juga menghapus permanen Trash > 30 hari |
| `itinv-certbot.timer` | Tiap 6 jam | `itinv-domain --renew` |
| `itinv-ssl.path` | Saat ada permintaan | Menjalankan `itinv-domain --apply-request` sebagai root ketika aplikasi menulis permintaan SSL |

**Alur `itinv-update`** (`update.sh`):
1. Backup database.
2. Ambil kode ke folder rilis baru.
3. `npm ci` + build. Versi lama tetap melayani selama proses ini.
4. Hentikan service.
5. Jalankan migrasi.
6. Pindahkan symlink.
7. Jalankan `deploy/post-update.sh`.
8. Start service, lalu cek `/api/health`. Bila gagal, kembali otomatis ke rilis sebelumnya. Database tidak ikut
   dikembalikan.

Skrip root memanggil endpoint aplikasi dengan header `X-Cron-Key = HMAC-SHA256(AUTH_SECRET, "itinv-cron")`:
- `/api/cron/log` untuk menulis Log;
- `/api/cron/drive` untuk tugas harian.

## 2. Request dan halaman

- **Halaman** adalah Server Component yang memanggil `requireStaff(path)`. Fungsi ini:
  - redirect ke login bila tidak ada sesi;
  - redirect ke `/denied?why=viewer|pin` bila peran tidak boleh membuka halaman itu.
  - `/denied` adalah route handler: ia memasang pesan flash lalu redirect.
- **Halaman bersama:** `src/app/(admin)/admin/[slug]/page.tsx` memetakan slug lewat `src/lib/routes.ts`
  (`laptops`, `chromebooks`, `models`, `track`, `assignments`, dan seterusnya) ke tampilan di `src/views/`.
- **Form** di-POST ke `/do/<path halaman>`. `src/app/do/[...path]/route.ts` mengecek:
  - ada sesi;
  - bukan viewer;
  - CSRF (field `csrf`, dicocokkan dengan `sessions.csrf`);
  - asal request sama (`sameOrigin`, yang juga menerima host `APP_URL` untuk kasus reverse proxy).

  Setelah itu handler `actions.ts` dijalankan di dalam `runAs(actor)` dan `guard()`, lalu dijawab dengan
  redirect 303. Error `InventoryError` menjadi flash merah. Error lain dilempar ulang (HTTP 500) dan dicatat ke Log
  oleh `src/instrumentation.ts` (`onRequestError`).
- **Isi ulang form setelah validasi gagal:** `setReopen()` memakai cookie `itinv_reopen`. `public/assets/js/inventory.js`
  `fillForm` membuka modal lagi dengan isian sebelumnya. Fungsi ini mendukung `RadioNodeList`.
- **API JSON** (`/api/search`, `/api/assign`, `/api/repair`): `apiSession()` di `form.ts` mewajibkan header
  `x-csrf-token` untuk non-GET. Viewer mendapat 403.

## 3. Autentikasi dan peran

- **Sesi:**
  - Cookie `itinv_session` berisi token acak. Tabel `sessions` menyimpan `id = sha256(token)`, `kind` (`pin`/`staff`),
    `email`, dan `csrf`.
  - Pesan flash memakai cookie `itinv_flash` (60 detik).
- **PIN:**
  - Admin superadmin memakai PIN 6 digit, di-hash dengan **scrypt** (`settings.admin_pin`). PIN versi PHP memakai
    bcrypt dan **tidak** dipakai.
  - Salah 5 kali per IP mengunci 15 menit (tabel `login_attempts`).
  - Lupa PIN: `sudo itinv-reset-pin`.
- **Google OAuth** (`/auth/login` → `/auth/callback`):
  - Email harus terdaftar di `assistants` dan domainnya ada di `settings.google_domains`.
  - `assistants.role` bernilai `admin` atau `viewer`, dan dibaca ulang di setiap `getSession`, jadi perubahan peran
    langsung berlaku.
- **Pembatasan peran:**

  | Peran | Batasan |
  |---|---|
  | Admin | Tidak bisa membuka `PIN_ONLY_PAGES` (Admin & Viewer, Login Google, Ganti PIN, Hapus Massal, Identitas & SSL, Backup, Log) |
  | Viewer | Hanya `VIEWER_PAGES`; `src/views/items.tsx` menyembunyikan semua tombol bila `session.role === 'viewer'` |

- **IP klien** (`clientIp` di `auth.ts`):
  - diambil dari `X-Real-IP` yang dipasang nginx;
  - header Cloudflare hanya dipercaya bila koneksi datang dari rentang IP Cloudflare;
  - dalam mode reverse proxy, nginx `real_ip` membaca `X-Forwarded-For` dari jaringan privat.

## 4. Database

- **Skema:** `migrations/001_init.sql` (turunan skema SQLite PHP versi 7), `002_app_logs.sql`, `003_trash.sql`.
  Teks yang dicari tanpa peduli huruf besar/kecil memakai `citext`.
- **Tabel inti:** `levels`, `teachers`, `students`, `item_models`, `items`, `assignments`, `repairs`,
  `import_batches`, `assistants`, `settings`, `sessions`, `login_attempts`, `import_uploads`, `app_logs`, `trash`.
- **Aturan integritas** (indeks unik parsial):
  - satu pemegang aktif per barang;
  - satu barang aktif per orang per kategori;
  - label barang unik;
  - serial, NIP, NIS, dan email unik bila diisi.
- **Penulisan data inventaris** berjalan di `tx()`, yang memakai advisory lock global, jadi cek-lalu-simpan tidak
  saling mendahului.
- **Jebakan postgres.js:** lihat CLAUDE.md (jsonb dibaca sebagai string; parameter jsonb harus `?::text::jsonb`).
  `jsonb_populate_record(set)` dipakai untuk restore Trash dan impor SQLite.

## 5. Fitur dan modulnya

**Trash** (`trash.ts`, halaman `/admin/trash`)
- `trashRecord(kind, id, extra)` menyalin baris ke `trash.data` (jsonb), lalu `DELETE`.
- `extra` mencatat yang perlu disambung lagi:
  - assignment milik orang yang dihapus;
  - item milik master;
  - `itemReset` untuk serah terima/FPP terbuka.
- `trashBatch(label, fn)` mengelompokkan hapus massal; "Pulihkan semua" memproses per baris, masing-masing dalam tx
  sendiri.
- **Restore** memakai id yang sama, dengan pengecekan bentrok:
  - pelanggaran unik → pesan dari peta `CONFLICT`;
  - induk tidak ada → minta pulihkan induknya dulu.
- **Batas 30 hari** (`LIVE`): data lewat 30 hari tidak tampil dan tidak bisa dipulihkan. Data itu dihapus permanen
  oleh `trashPurge()` (cron harian dan saat halaman Trash dibuka).

**Log** (`log.ts`, `/admin/logs`)
- `logEvent` menulis ke `app_logs`. Sumbernya ada di `LOG_SOURCES`.
- Peringatan error di Dashboard hanya menghitung yang lebih baru dari `settings.log_seen_at` (tombol "Tutup" /
  "Tandai sudah dibaca").
- "Kosongkan log" khusus superadmin.

**Backup** (`backup.ts`, `drive.ts`)
- Backup dibuat dengan `pg_dump -Fc`. Restore memakai `pg_restore | psql` dalam satu transaksi, lalu `migrate()`.
  `app_logs` server dipertahankan, dan backup "sebelum-restore" dibuat dulu.
- Google Drive memakai OAuth terpisah (`/auth/drive`). Jadwalnya ada di `settings.drive_*` dan dijalankan oleh
  `/api/cron/drive`.

**Impor app.sqlite versi PHP** (`legacy-import.ts`)
- Dipicu dari form Restore yang sama: file dikenali lewat header `SQLite format 3`.
- Dibaca dengan `node:sqlite` bawaan Node 24, dimuat lewat `process.getBuiltinModule` supaya tidak dibundel
  Turbopack.
- Prosesnya:
  1. TRUNCATE tabel inventaris, `trash`, `import_uploads`, dan sesi staff.
  2. Salin per tabel dengan id yang sama: kolom diambil dari irisan kolom lama dan baru; `''` menjadi NULL untuk
     kolom non-teks dan kolom unik.
  3. `setval` setiap sequence.
- Pengaturan yang ikut: `handover_date_mode`, identitas, dan Google bila di sini masih kosong. PIN **tidak** ikut.

**Impor CSV / hapus massal** (`csv.ts`, `bulk.ts`, halaman import dan bulk-delete)
- Unggahan dipratinjau dulu (`import_uploads`), dan setiap impor tercatat di `import_batches` sehingga bisa dibatalkan.

**Tema** (`theme.ts`)
- Pilihan: `modern` (bawaan), `compact`, `dark`, `auto`. Tema klasik sudah dihapus di v2.12.0.
- `<html data-theme="modern">` selalu ada. Atribut tambahan:
  - `data-bs-theme="dark"` untuk gelap;
  - `data-color="auto"` + skrip inline di head + listener `matchMedia` di `ipeka.js` untuk otomatis;
  - `data-density="compact"` untuk kompak.
- Halaman cetak selalu terang.

**Alamat dan SSL** (`ssl.ts`, `deploy/itinv-domain.sh`)
- Aplikasi (user `itinv`) tidak punya akses root, jadi permintaan ditulis ke `/var/lib/itinv/ssl-request`. Root
  memvalidasi ulang isinya, lalu menjalankan `itinv-domain`.
- **Mode SSL:**

  | Mode | Perilaku |
  |---|---|
  | Let's Encrypt | Domain dan/atau IP publik. Sertifikat IP berlaku ±6 hari (profil shortlived; Certbot ≥ 5.4 dari pip di `/opt/certbot`) |
  | Reverse proxy | `--proxy`, `SSL_MODE=proxy`: tanpa certbot; `APP_URL=https://domain`; nginx default_server + real_ip; timer certbot dimatikan |
  | Tanpa HTTPS | `--no-ssl` |

- Template nginx: `deploy/nginx.conf` (HTTP; placeholder `@SERVER_NAME@ @PORT@ @DEFAULT@ @REALIP@`) dan
  `deploy/nginx-ssl.conf`. **Setiap placeholder baru harus disubstitusi di `itinv-domain.sh` render() DAN di
  `install.sh`.**

**Dashboard** (`admin/page.tsx`, `dashboard-modern.tsx`, `server-info.ts`)
- Urutan: peringatan, stok laptop/Chromebook, perbaikan belum selesai, serah terima terbaru, tahun laptop, periferal,
  pengguna aktif, lalu info server (layanan systemd, disk, RAM, backup, sertifikat) dalam `<details>` yang terbuka
  sendiri bila ada masalah. Tautan Backup dan Log di dalamnya khusus PIN.
- Data: `inventoryStats`, `repairsOldest`, `recentMovements`, `itemYears` (`inventory.ts`). Batas "perlu perhatian" dan
  pengelompokan tahun ada di `src/lib/dashboard.ts` (fungsi murni, diuji `tests/dashboard.test.ts`).
- Kuning IPEKA (`--dash-mark` di `dashboard.css`) hanya untuk hal yang perlu perhatian; jangan dipakai sebagai hiasan.

## 6. Pengujian yang sudah terbukti efektif

- `npx vitest run`: unit test (csv, dashboard, drive, icons, theme, util).
- **Server dev** (port 3100, DB `itinv_dev`) + playwright headless. Pola yang dipakai:
  - login PIN;
  - menyisir semua tautan `/admin*` per peran sambil menangkap `pageerror` dan HTTP 5xx;
  - screenshot per tema;
  - mengecek pesan flash lewat atribut `[data-flash]`.
- Jangan me-`return` promise SweetAlert dari `page.evaluate` (membuat evaluasi menggantung). Untuk konfirmasi, klik
  `.swal2-confirm`.
- Skrip bash root diuji di sandbox (path dialihkan, `systemctl` / `nginx` / `curl` / `certbot` di-stub).
  `nginx -t -c` dengan konfigurasi sementara bisa dipakai untuk memvalidasi template.

## 7. Riwayat keputusan penting

| Versi | Keputusan |
|---|---|
| v2.7.0 | SSL tidak lagi dipasang otomatis saat instalasi (opsi `--ssl`) |
| v2.10.0 | Desain baru dashboard, popup, dan login |
| v2.12.0 | Tema klasik dihapus |
| v2.13.0 | Trash 30 hari |
| v2.14.0 | Peran superadmin/admin/viewer |
| v2.15.0 | Peringatan Log bisa ditutup; mode reverse proxy |
| v2.16.0 | Restore dari `app.sqlite` |
| v2.18.0 | Dashboard "Meja kerja": tanpa kartu, stok dan pekerjaan terbuka lebih dulu, server diringkas |
