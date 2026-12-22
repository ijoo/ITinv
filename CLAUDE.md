# ITinv: panduan kerja untuk Claude Code

Aplikasi inventaris IT sekolah IPEKA (laptop guru, Chromebook siswa, periferal, serah terima, FPP/perbaikan).
Ini penulisan ulang dari versi PHP + SQLite ke **Next.js + PostgreSQL**, dengan installer bash untuk VPS kosong.
Pengguna berbahasa Indonesia, jadi **semua jawaban, teks UI, komentar kode, CHANGELOG, dan pesan commit memakai
Bahasa Indonesia**. Branding IPEKA dipertahankan.

Dokumen lain:
- `README.md`: panduan pengguna/admin server (instalasi, perintah, fitur).
- `CHANGELOG.md`: riwayat semua versi (baca bagian teratas untuk tahu kondisi terbaru).
- `docs/ARCHITECTURE.md`: rincian arsitektur, alur data, dan jebakan teknis. **Baca sebelum mengubah kode inti.**

## Aturan wajib

1. **Setiap perubahan = rilis baru.**
   - Naikkan versi: patch untuk perbaikan, minor untuk fitur, major untuk perubahan yang butuh langkah manual.
     Perintahnya `npm version X.Y.Z --no-git-tag-version`; aplikasi membaca versi dari `package.json`.
   - Tambahkan entri di **atas** `CHANGELOG.md`, dalam Bahasa Indonesia, dengan format `## X.Y.Z — YYYY-MM-DD`.
   - Jalankan `npx tsc --noEmit`, `npx vitest run`, dan `npm run build` (harus tanpa warning/error).
   - Commit, lalu `git tag -a vX.Y.Z -m vX.Y.Z` dan `git push -q origin main --tags`.
   - Pasang di server dengan `sudo itinv-update`, lalu cek `curl -s http://127.0.0.1/api/health`: versi harus
     sesuai dan `ok:true`.
2. **Identitas commit:** `ijoo <1218068+ijoo@users.noreply.github.com>`, sudah diset di git config lokal repo.
   Jangan pernah memakai email pribadi pengguna. Akhiri pesan commit dengan baris `Co-Authored-By` yang diminta
   sistem.
3. **Jangan commit rahasia.** `.env.local`, `storage/`, dan `public/assets/vendor/` (hasil `scripts/copy-vendor.mjs`)
   di-gitignore. Jangan commit file sementara (cookie jar curl, screenshot, dump).
4. **Produksi berisi data asli pengguna.** Jangan reset, restore, impor, atau hapus data produksi untuk pengujian.
   Uji yang merusak data hanya di server dev (lihat "Development").
5. `/home/debian/IT` adalah versi PHP lama (referensi, **read-only**). Jangan diubah.
6. Hentikan hanya proses yang Anda jalankan sendiri.
7. Bila pengguna bertanya "apakah sudah di commit dan di push?", **verifikasi** dulu (`git status --short`,
   `git fetch`, `git log -1 origin/main`, `git ls-remote --tags origin vX.Y.Z`), baru jawab.

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript, Node 24, PostgreSQL 17 (driver `postgres` /
postgres.js), Bootstrap 5.3 + Remix Icon + SweetAlert2 (disalin ke `public/assets/vendor`), vitest.
Tanpa ORM, tanpa framework CSS lain, tanpa state management klien. Halaman = Server Components; interaksi klien
ada di JS biasa di `public/assets/js/*.js`.

## Peta folder

| Lokasi | Isi |
|---|---|
| `src/app/(admin)/admin/*` | Halaman panel (layout dengan sidebar). `[slug]/page.tsx` merender halaman bersama via `src/lib/routes.ts` + `src/views/*` |
| `src/app/(plain)` | Login, `/setup` (wizard awal), halaman depan |
| `src/app/(print)` | Cetak Serah Terima (`handover`) dan FPP; selalu tema terang |
| `src/app/do/[...path]/route.ts` | **Semua POST form panel** → handler di `src/lib/actions.ts` (key = path halaman) |
| `src/app/api/*` | JSON: `search`, `assign`, `repair`, `health`, `cron/drive`, `cron/log` |
| `src/app/auth/*` | Login PIN, Google OAuth (login + Drive), logout |
| `src/app/denied/route.ts` | Pasang pesan "akses ditolak" lalu redirect (Server Component tidak bisa set cookie) |
| `src/lib/db.ts` | Helper SQL: `all`, `one`, `value`, `column`, `exec`, `insert`, `tx` |
| `src/lib/inventory.ts` | Logika bisnis inti (barang, orang, serah terima, FPP, master, jenjang) |
| `src/lib/actions.ts` | Handler form admin, dibungkus `guard()` (InventoryError → flash merah) |
| `src/lib/auth.ts` | Sesi, PIN (scrypt), peran, `requireStaff`, IP klien, cookie flash |
| `src/lib/config.ts` | Kategori barang, peran (`ROLES`, `VIEWER_PAGES`), menu sidebar, status |
| `src/lib/trash.ts` | Trash 30 hari: `trashRecord`, restore, batch |
| `src/lib/backup.ts`, `drive.ts` | Backup pg_dump/restore dan Google Drive |
| `src/lib/legacy-import.ts` | Restore dari `app.sqlite` versi PHP |
| `src/lib/ssl.ts`, `server-info.ts` | Halaman Identitas & SSL, kartu server di Dashboard |
| `src/lib/log.ts` | Log aplikasi (`app_logs`), `logEvent`, sumber log |
| `src/lib/theme.ts`, `settings.ts` | Tema (modern/compact/dark/auto) dan tabel `settings` |
| `src/views/*.tsx` | Tampilan bersama: items, people, models, assignments, track, repairs |
| `migrations/NNN_*.sql` | Skema; dijalankan `scripts/migrate.mjs` (tabel `schema_migrations`) |
| `deploy/*` | systemd unit, nginx template, `itinv-domain.sh`, backup/restore, `post-update.sh` |
| `install.sh`, `update.sh` | Installer VPS kosong dan `itinv-update` (rilis per folder + rollback otomatis) |
| `scripts/dev-setup.sh` | Siapkan mesin development baru (DB dev, `.env.local`, git, build) |
| `tests/*.test.ts` | vitest (unit; tanpa DB) |

## Pola penting (ringkas; rinciannya di docs/ARCHITECTURE.md)

- **SQL** memakai placeholder `?`, yang diubah ke `$n` oleh `db.ts`. `tx(fn)` memakai advisory lock 727002, dan tx
  bersarang ikut tx luar.
- **jsonb dengan postgres.js `unsafe`:**
  - kolom jsonb terbaca sebagai **string**, jadi perlu `JSON.parse`;
  - parameter jsonb **wajib** `?::text::jsonb`. Kalau hanya `?::jsonb`, nilainya jadi string JSON ganda.
- **Form admin:** `<form method="post" action="/do/admin/xxx">` + `<Csrf session={session} />`, lalu handler
  `'/admin/xxx'` di `actions.ts` mengembalikan URL redirect. Pesan dikirim lewat `setFlash()`, yang hanya
  berfungsi di route handler, bukan di Server Component.
- **Halaman** memanggil `await requireStaff('/admin/xxx')` di awal. Halaman khusus superadmin (PIN) terdaftar di
  `PIN_ONLY_PAGES`; handler-nya memanggil `requirePin(c)`.
- **Peran:**
  - `superadmin` = login PIN;
  - `admin` / `viewer` = Google, disimpan di tabel `assistants.role` dan dibaca ulang setiap request.
  - Viewer hanya boleh `VIEWER_PAGES` (Data Laptop, Data Chromebook) dan tidak boleh POST, export, atau API. Ada
    pengecekan di `do/route.ts`, `form.ts apiSession`, `export`, dan `requireStaff`.
- **Hapus data** selalu lewat `trashRecord()` (snapshot jsonb, bisa dipulihkan 30 hari). Jangan pernah `DELETE`
  langsung tabel inventaris.
- **Pelaku** (kolom "dicatat oleh") diambil dari `actor()` (`src/lib/ctx.ts`, AsyncLocalStorage).
- **Kejadian penting** (gagal backup/SSL, restore, impor) dicatat dengan `logEvent(level, source, message, detail)`.

## Melanjutkan di mesin / VPS lain

Kode dan dokumentasi ada di GitHub. Yang **tidak** ikut otomatis: `.env.local` + database dev, akses push GitHub,
dan catatan memory Claude (`~/.claude/projects/<folder>/memory`, khusus per mesin).

1. Siapkan mesin dev dengan satu perintah. Jalankan sebagai user biasa yang punya sudo, di Debian/Ubuntu:
   ```
   sudo apt install -y git && git clone https://github.com/ijoo/ITinv.git ~/ITinv && cd ~/ITinv && bash scripts/dev-setup.sh
   ```
   `scripts/dev-setup.sh` aman dijalankan berulang. Yang dikerjakannya:
   - paket sistem lewat `install.sh --deps-only` (Node 24, PostgreSQL);
   - DB + user dev `itinv_dev` dengan password acak, plus ekstensi `citext`;
   - `.env.local` (port 3100; backup dan berkas SSL dev di `storage/`);
   - identitas git noreply, dan remote diubah ke SSH;
   - `npm ci`, migrasi, dan build.

   Opsinya: `--db`, `--port`, `--no-build`, dan `--playwright` (memasang playwright + Chromium di `~/itinv-pw`).
2. Bila skrip memperingatkan "belum bisa push", buat kunci dengan `ssh-keygen -t ed25519`, lalu tambahkan
   `~/.ssh/id_ed25519.pub` di GitHub > Settings > SSH keys.
3. Jalankan server dev, lalu buka `/setup` (token dicetak skrip dan ada di `.env.local`) dan isi PIN dev.
   Data bisa diisi dengan mengunggah `app.sqlite` lama atau backup `.dump` produksi di Backup & Restore.
4. (Opsional) salin catatan memory dari mesin lama ke path yang sama di mesin baru. Path itu mengikuti folder tempat
   `claude` dijalankan, misalnya `/home/debian` → `-home-debian`.
5. **Produksi tidak ikut pindah.** `sudo itinv-update` hanya dijalankan di server produksi, setelah push. Untuk
   memindahkan produksi: unduh backup `.dump`, lalu di VPS baru jalankan
   `install.sh --repo https://github.com/ijoo/ITinv.git --restore FILE`, ditambah `--domain D` atau
   `--domain D --proxy` sesuai kebutuhan (lihat README).

## Development

- **Server dev:**
  ```
  cd ~/ITinv && npm run build && (set -a; . ./.env.local; set +a; npx next start -p 3100)
  ```
  - `.env.local` menunjuk ke DB dev `itinv_dev`. **Bukan DB produksi** (`itinv`).
  - Untuk menghentikannya, cari pid next-server di `ss -ltnp | grep ':3100 '`. Mematikan pid `npx` saja tidak cukup.
- **Migrasi di dev:** `npm run migrate` (membaca `.env.local`).
- **Uji UI:** playwright (Chromium ada di `~/.cache/ms-playwright`). Taruh skrip di folder scratchpad sesi, bukan di
  repo. Login PIN lewat `/admin/login?pin=1`.
  - Untuk menguji peran Google tanpa OAuth, sisipkan baris `assistants` dan `sessions` palsu di DB dev
    (`sessions.id = sha256(token)`), lalu set cookie `itinv_session=<token>`.
  - Bersihkan data uji setelahnya.
- **Uji integrasi DB:** boleh membuat file test sementara yang mengecek `DATABASE_URL` mengandung `itinv_dev`.
  Jalankan dengan env `.env.local`, lalu **hapus** file itu sebelum commit.
- Jangan uji perintah root (`itinv-domain`, nginx) langsung di server produksi. Pakai sandbox: salin skrip, alihkan
  path ke folder sementara, dan stub `systemctl` / `nginx` / `curl` di `PATH`.

## Checklist saat menambah fitur

- **Tabel/kolom baru:** buat file `migrations/00N_nama.sql` baru (jangan ubah migrasi lama). Pertimbangkan dampaknya
  pada:
  - `TRASH_KINDS` (trash.ts);
  - `legacy-import.ts` (kolom yang tidak ada di file lama memakai nilai bawaan);
  - restore `.dump` (`migrate()` dijalankan setelah restore);
  - jumlah `migrations` di `/api/health`.
- **Halaman admin baru:**
  - tambahkan ke `ADMIN_MENU` di `config.ts`;
  - `requireStaff(path)`;
  - bila khusus superadmin, tambahkan ke `PIN_ONLY_PAGES`;
  - viewer otomatis ditolak.
- **Pengaturan baru:** pakai `setting()` / `settingSet()` (tabel `settings` key/value).
- **Perubahan host** (nginx, systemd, folder): taruh di `deploy/post-update.sh`. Skrip itu dijalankan setiap
  `itinv-update` sebagai root dan harus aman diulang. Instalasi baru dari `install.sh`.
- **Tema:** CSS baru harus terlihat benar di tema gelap (`theme-dark.css`, selector
  `html[data-bs-theme="dark"]`) dan kompak.
- Perbarui `README.md` bila ada perubahan yang terlihat pengguna atau admin server.
