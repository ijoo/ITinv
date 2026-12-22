# ITinv — Inventory IT Sekolah

Tulis ulang Inventory IT IPEKA (versi PHP + SQLite) dengan **Next.js + PostgreSQL** yang bisa dipasang di VPS
baru dengan satu perintah. Fiturnya sama dengan versi lama:

- **Data User**: Guru (jenjang) dan Siswa (kelas, angkatan), aksi massal (naik kelas, set resign/keluar, kembalikan).
- **Laptop (guru) & Chromebook (siswa)**: Master spesifikasi, data barang, Lacak, Serah Terima + form cetak A4.
- **Periferal**: Printer, Switch, Access Point, Monitor, PC, Scanner, dan Others (peralatan IT lain seperti keyboard, mouse, webcam), per ruangan.
- **Perbaikan (FPP)**: laptop, Chromebook, periferal, lain-lain; cetak FPP A5; selesai diperbaiki / diganti baru.
- **Pengaturan**: Jenjang, Form Serah Terima, Identitas, Impor/Ekspor CSV (pratinjau sebelum simpan),
  **Backup & Restore** database (lokal + Google Drive), Hapus Massal + batalkan impor, Admin & Viewer (login Google dengan peran Admin / Viewer),
  Login Google, Ganti PIN, dan **Log** (error / peringatan / kejadian penting beserta penyebabnya).
- Login: **PIN admin** (akses penuh, kunci 15 menit setelah 5 kali salah) dan **Google** untuk admin email.

## Pasang di VPS baru

Kebutuhan: VPS **Debian 12/13** atau **Ubuntu 22.04/24.04**, RAM ≥ 1 GB (swap dibuat otomatis bila < 2 GB),
akses root. HTTPS tersedia untuk domain (DNS A record mengarah ke IP VPS) maupun langsung untuk IP publik VPS.

```bash
# dari repo git
curl -fsSL https://raw.githubusercontent.com/ijoo/ITinv/main/install.sh | \
  sudo bash -s -- --repo https://github.com/ijoo/ITinv.git --domain it.sekolah.sch.id

# atau dari folder hasil clone / salinan kode
sudo bash install.sh --domain it.sekolah.sch.id
```

Installer memasang semua yang dibutuhkan: nginx, PostgreSQL, Node.js 24 LTS (NodeSource), Certbot terbaru (pip, `/opt/certbot`), ufw
(SSH + 80 + 443), membuat user sistem `itinv`, database dengan password acak, `/etc/itinv/env`, build aplikasi,
service systemd `itinv`, dan backup harian 23.00. **SSL tidak dipasang otomatis**: situs berjalan lewat HTTP
sampai SSL diaktifkan manual (lihat di bawah).
Aman dijalankan ulang. Opsi lain: `--restore FILE.dump` (pulihkan data, lihat di bawah), `--ssl [--email EMAIL]`
(langsung pasang SSL saat instalasi), `--no-firewall`, `--timezone`, `--port`, `--branch`, `--source`, `-y`
(lihat `bash install.sh --help`). Tanpa `--domain`, situs dibuka lewat `http://IP-VPS`.

### SSL untuk domain atau alamat IP (manual)

Setelah setup awal, aktifkan dari **Pengaturan > Identitas & SSL** (login PIN) atau lewat terminal:

| | Domain | Alamat IP |
|---|---|---|
| Perintah | `sudo itinv-domain it.sekolah.sch.id [EMAIL]` | `sudo itinv-domain ip [EMAIL]` (IP publik dideteksi) atau `sudo itinv-domain 203.0.113.10` |
| Masa berlaku | ±90 hari | ±6 hari (profil `shortlived`, aturan Let's Encrypt) |
| Login Google | bisa | tidak bisa (Google menolak IP sebagai redirect URI); login PIN tetap bisa |

Semua ini juga bisa diatur dari web: **Pengaturan > Identitas & SSL** (login PIN) — domain, IP, alamat utama, HTTPS,
perpanjangan otomatis on/off, dan cek & perpanjang sekarang.
Keduanya sekaligus dalam satu sertifikat: `sudo itinv-domain it.sekolah.sch.id --with-ip` (atau `sudo itinv-domain 203.0.113.10 it.sekolah.sch.id`). Tanpa SSL: `--no-ssl`.
Certbot dari apt terlalu lama untuk sertifikat IP (butuh ≥ 5.4), jadi installer dan setiap `itinv-update` memasang
Certbot terbaru lewat pip. Perpanjangan dicek tiap 6 jam oleh `itinv-certbot.timer`; gagal atau hampir kedaluwarsa
tercatat di Pengaturan > Log (sumber SSL) dan masa berlaku tampil di Dashboard. Cek: `sudo itinv-domain --status`.
Syarat: port 80 terbuka dari internet (validasi HTTP-01), dan untuk IP: IP publik yang tetap.

**Di belakang reverse proxy** (server di jaringan lokal / IP LAN; domain dan SSL dipasang di aaPanel, Cloudflare,
atau Nginx Proxy Manager yang meneruskan ke server ini): pilih *Lewat reverse proxy* di Pengaturan > Identitas & SSL,
atau `sudo itinv-domain a.sekolah.sch.id --proxy` (saat instalasi: `--domain a.sekolah.sch.id --proxy`). Server ini
tidak meminta sertifikat sendiri; alamat aplikasi menjadi `https://DOMAIN` (dipakai login Google), nginx menerima
alamat apa pun dari proxy, dan IP pengunjung asli dibaca dari `X-Forwarded-For` proxy di jaringan lokal.
Di aaPanel: Website > Add site (domain) > SSL > Reverse proxy ke `http://IP-LAN-server` dengan *Send domain* `$host`.

Peringatan error di Dashboard bisa ditutup (**Tutup**, atau **Tandai sudah dibaca** di Pengaturan > Log); muncul lagi
hanya bila ada error baru. **Kosongkan log** menghapus semua catatan log.

Di akhir instalasi tercetak alamat **`/setup`** dan **token setup**. Buka alamat itu, masukkan token, lalu isi:
identitas sekolah dan PIN admin (6 digit). Jenjang bawaan dibuat otomatis; login Google, admin email, jenjang,
dan form serah terima diatur setelahnya di menu Pengaturan.
Halaman setup tertutup setelah disimpan. Token bisa dilihat lagi: `sudo grep SETUP_TOKEN /etc/itinv/env`.

## Perintah di server

| Perintah | Fungsi |
|---|---|
| `sudo itinv-update` | Perbarui ke versi terbaru branch (backup DB → build di folder rilis baru → migrasi → jalankan → cek; gagal = kembali ke versi sebelumnya) |
| `sudo itinv-update --ref v2.1.0` | Pasang tag / commit tertentu (juga untuk kembali ke versi lama) |
| `sudo itinv-update --source /path/ITinv` | Perbarui dari folder lokal (tanpa git) |
| `sudo itinv-backup` | Backup database sekarang (`/var/backups/itinv`, disimpan 30 hari) |
| `sudo itinv-restore FILE.dump` | Pulihkan database dari backup (kondisi sekarang dibackup dulu; migrasi otomatis) |
| `sudo itinv-domain DOMAIN\|ip [EMAIL]` | Pasang / ganti alamat (domain atau IP) + SSL; `--status` untuk cek sertifikat |
| `sudo itinv-reset-pin` | Atur ulang PIN admin bila lupa |
| `journalctl -u itinv -f` | Log proses aplikasi (lebih rinci; ringkasannya ada di Pengaturan > Log) |
| `systemctl status itinv` | Status service |

Susunan di server: `/opt/itinv/releases/<waktu>` (3 rilis terakhir), `/opt/itinv/app` → rilis aktif,
`/opt/itinv/repo` (clone git), `/etc/itinv/env` (rahasia, root:itinv 0640), `/var/backups/itinv`
(backup harian/manual + `sebelum-hapus/` dan `sebelum-restore/` yang dibuat otomatis).

## Backup, restore, dan pindah / install ulang VPS

Semua data (guru, siswa, barang, serah terima, perbaikan, pengaturan, PIN admin, login Google) ada di database
PostgreSQL, jadi satu file backup `.dump` sudah cukup untuk memindahkan seluruh aplikasi.

- **Otomatis**: tiap hari 23.00 (zona waktu sekolah) ke `/var/backups/itinv` (30 hari), plus backup sebelum
  Hapus Massal dan sebelum restore.
- **Google Drive** (opsional): salinan ke Drive sekolah **mingguan** atau **bulanan** (hari/tanggal bisa dipilih),
  atau kapan saja dengan tombol *Backup ke Google Drive sekarang*. Jumlah backup yang disimpan di Drive bisa diatur;
  yang lebih lama dihapus otomatis. Lihat "Backup ke Google Drive" di bawah.
- **Panel admin** (login PIN) → **Pengaturan > Backup & Restore**: buat backup sekarang, unduh file `.dump`, dan
  pulihkan dari file yang diunggah atau dari backup di server. Restore berjalan dalam satu transaksi (gagal = data
  lama utuh), kondisi sebelumnya dibackup dulu, dan migrasi dijalankan otomatis bila backup berasal dari versi lama.
- **Server**: `sudo itinv-backup`, `sudo itinv-restore FILE.dump`.

Install ulang / pindah VPS tanpa kehilangan data:

```bash
# 1. Di server lama: Pengaturan > Backup & Restore > Buat backup sekarang > Unduh  (atau ambil /var/backups/itinv/*.dump)
# 2. Salin ke VPS baru
scp itinv-20261216-230000.dump root@IP-VPS-BARU:/root/
# 3. Di VPS baru: install sekaligus pulihkan data (setup awal dilewati, login dengan PIN lama)
curl -fsSL https://raw.githubusercontent.com/ijoo/ITinv/main/install.sh | \
  sudo bash -s -- --repo https://github.com/ijoo/ITinv.git --domain it.sekolah.sch.id \
  --restore /root/itinv-20261216-230000.dump
```

SSL tidak ikut dipindahkan: setelah DNS domain mengarah ke VPS baru, aktifkan lagi di Pengaturan > Identitas & SSL
(isian domain/IP terakhir sudah terisi dari backup).
Bila domain berubah dan login Google dipakai, perbarui Redirect URI di Google Cloud Console (`https://DOMAIN/auth/callback`).

### Backup ke Google Drive

Butuh situs HTTPS dan OAuth client Google yang sama dengan Login Google.

1. Google Cloud Console (project Login Google) → **APIs & Services > Library** → aktifkan **Google Drive API**.
2. **OAuth consent screen > Data access**: tambahkan scope `https://www.googleapis.com/auth/drive.file`
   (aplikasi hanya bisa melihat file yang ia buat sendiri, bukan isi Drive lainnya).
3. Panel admin (login PIN) → **Pengaturan > Backup & Restore** → **Hubungkan Google Drive** → pilih akun.
4. Atur jadwal (mingguan/bulanan) dan jumlah yang disimpan. Backup masuk ke folder "Backup ITinv - <sekolah>".

Jadwal dicek setiap malam oleh timer backup harian. Bila server mati pada hari terjadwal, backup dikejar pada malam
berikutnya. Untuk memulihkan: unduh file dari Drive, lalu unggah di kotak Restore (atau `install.sh --restore`).

## Login Google

1. Pastikan situs sudah HTTPS (`sudo itinv-domain ...`).
2. Google Cloud Console → OAuth consent screen (Internal bila Google Workspace) → Credentials → OAuth client ID
   (Web application). Redirect URI: `https://DOMAIN/auth/callback`.
3. Isi Client ID, Client Secret, dan domain email di **Pengaturan > Login Google** (login PIN), lalu daftarkan
   email di **Pengaturan > Admin & Viewer** beserta perannya.

## Peran pengguna

| Peran | Cara masuk | Akses |
|---|---|---|
| **Superadmin** | PIN | Semua menu, termasuk Identitas & SSL, Backup & Restore, Hapus Massal, Admin & Viewer, Login Google, Ganti PIN, Log. |
| **Admin** | Google (email terdaftar, peran Admin) | Kelola semua data: tambah, ubah, hapus, serah terima, perbaikan, impor/ekspor, Trash. |
| **Viewer** | Google (email terdaftar, peran Viewer) | Hanya melihat dan mencari Data Laptop dan Data Chromebook. Tidak bisa menambah, mengubah, menghapus, atau ekspor. |

Peran diubah di **Pengaturan > Admin & Viewer** dan langsung berlaku, juga untuk pengguna yang sedang login.
Batasan viewer dicek di server (halaman, form, API, ekspor), bukan hanya dengan menyembunyikan tombol.

## Trash (data terhapus)

Semua data yang dihapus (guru, siswa, barang, master, serah terima, FPP, jenjang, termasuk hapus massal dan batal
impor) masuk **Pengaturan > Trash** dan bisa dipulihkan selama **30 hari**. Setelah itu dihapus permanen otomatis.
- **Pulihkan** mengembalikan data dengan id yang sama dan menyambung lagi tautannya (riwayat peminjaman guru/siswa,
  barang yang memakai master, status barang untuk serah terima / FPP yang masih berjalan).
- Hapus massal dan batal impor bisa dipulihkan sekaligus (**Pulihkan semua**).
- Bila bentrok (mis. label atau NIP sudah dipakai data baru), pemulihan ditolak dengan penjelasan.
- Tab **Sudah dipulihkan** / **Semua riwayat** menampilkan siapa menghapus dan memulihkan apa.
- **Hapus permanen** satu data dan **Kosongkan Trash** khusus login PIN, dan tercatat di Log.
- Admin & Viewer (akses login) tidak masuk Trash.

## Tema tampilan

Pilih di **Pengaturan > Identitas & SSL > Tema tampilan**:
- **Modern** (bawaan): dashboard, halaman login, form popup, konfirmasi, dan notifikasi bergaya baru.
- **Modern Kompak**: Modern dengan jarak lebih rapat (tabel, form, kartu, menu), lebih banyak baris muat di layar.
- **Modern Gelap**: Modern dengan latar gelap.
- **Modern Otomatis**: terang atau gelap mengikuti pengaturan perangkat masing-masing pengguna.

Halaman cetak (Serah Terima, FPP) selalu terang. Kodenya:
- atribut `<html>` per tema: `src/lib/theme.ts`
- CSS: `public/assets/css/{popup,login,dashboard,theme-dark,theme-compact}.css`
- JS: `public/assets/js/popup.js`
- komponen: `src/components/login.tsx`, `src/app/(admin)/admin/dashboard-modern.tsx`

## Impor data dari versi PHP lama

**Cara termudah: pulihkan langsung file database lama.** Ambil `storage/app.sqlite` dari server versi PHP, lalu di
**Pengaturan > Backup & Restore**, unggah di kotak *Restore*, ketik `PULIHKAN`, lalu **Pulihkan**. File dikenali
otomatis dan dikonversi ke PostgreSQL dengan id yang sama, jadi riwayat serah terima, FPP, dan master tetap tersambung:

- Ikut dibawa: jenjang, guru, siswa, master, semua barang, serah terima, FPP, riwayat impor, dan daftar admin Google.
  Pengaturan tanggal form serah terima juga ikut. Login Google hanya ikut bila di sini belum diisi.
- **Tidak** ikut: PIN admin (tetap PIN yang sekarang), Log, dan Trash.
- Seluruh data sekarang diganti. Kondisi sebelumnya otomatis dibackup ("Sebelum restore"). Bila ada data yang tidak
  bisa disalin, database tidak berubah.

Cara lain: ekspor CSV dari versi lama (Pengaturan > Impor / Ekspor) lalu impor di sini dengan urutan Guru, Siswa,
Master, Data Laptop/Chromebook/periferal, lalu Serah Terima (riwayat). Format kolom CSV sama.

## Development

```bash
sudo bash install.sh --deps-only          # Node.js, PostgreSQL, dll.
sudo -u postgres psql -c "CREATE ROLE itinv_dev LOGIN PASSWORD 'devpass'"
sudo -u postgres psql -c "CREATE DATABASE itinv_dev OWNER itinv_dev"
sudo -u postgres psql -d itinv_dev -c "CREATE EXTENSION citext"
cp .env.example .env.local
npm install
npm run migrate
npm run dev                                # http://localhost:3000/setup, token DEV-TOKEN
npm run typecheck && npm test
```

Struktur: `src/lib` (logika: `inventory.ts`, `csv.ts`, `bulk.ts`, `auth.ts`, `db.ts`), `src/views` dan `src/app`
(halaman, server component), `src/app/do/[...path]` (semua kiriman form → redirect 303), `src/app/api` (JSON untuk
autocomplete, pinjamkan, FPP), `public/assets/js` (perilaku halaman, dari versi PHP), `migrations/*.sql`
(dijalankan berurutan oleh `npm run migrate`; tambah file baru `002_...sql` untuk perubahan skema).
