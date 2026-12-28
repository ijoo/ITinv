# Changelog

Setiap perubahan menaikkan versi di `package.json` (SemVer: perbaikan = patch, fitur = minor, perubahan
yang perlu langkah manual = major) dan diberi tag git `vX.Y.Z`. Versi tampil di topbar admin dan `/api/health`.

## 2.18.0 — 2026-12-27
- Dashboard didesain ulang supaya lebih informatif dan tenang: tanpa kartu dan ikon berkotak, warna tetap IPEKA, dan
  kuning hanya menandai hal yang perlu perhatian. Isinya:
  - tombol **Pinjamkan laptop** dan **Pinjamkan Chromebook** langsung dari Dashboard;
  - **Stok perangkat**: jumlah unit, dipinjam, perbaikan, rusak/hilang, dan siap dipinjamkan (kuning bila sisa 2 atau
    kurang). Setiap angka membuka daftarnya. Jumlah unit tidak lagi menghitung barang yang sudah dihapuskan;
  - **Perbaikan belum selesai**: No FPP, barang, pemegang/ruangan, keluhan, dan lamanya (kuning bila lebih dari 14 hari);
  - **Serah terima terbaru**: peminjaman dan pengembalian terakhir;
  - **Tahun laptop**: jumlah per tahun, dengan laptop berumur empat tahun atau lebih dikelompokkan;
  - **Periferal** dan **Pengguna aktif**, termasuk jumlah guru/siswa tanpa perangkat.
- Info server menjadi satu baris di bawah; rinciannya dibuka dengan **Rincian**, dan terbuka sendiri bila ada layanan
  atau backup yang bermasalah.

## 2.17.2 — 2026-12-27
- Keamanan: batas 5 kali PIN salah per IP kini tetap berlaku walau banyak percobaan dikirim bersamaan. Sebelumnya
  kunci dicek terpisah dari pencatatan, sehingga sebagian percobaan yang bersamaan lolos dari batas.

## 2.17.1 — 2026-12-26
- `systemctl stop itinv` tidak lagi berstatus **failed**. Next.js keluar dengan kode 143 (SIGTERM) saat dihentikan;
  kode itu kini dianggap berhenti normal (`SuccessExitStatus=143`).
- Backup terjadwal menunggu aplikasi siap (sampai ±3 menit) sebelum menjalankan tugas harian, yaitu jadwal Google
  Drive dan pembersihan Trash. Sebelumnya, backup yang disusulkan saat server baru dinyalakan gagal menghubungi
  aplikasi.

## 2.17.0 — 2026-12-22
- Dua submenu baru di **Periferal**:
  - **Scanner**, untuk inventaris scanner (`/admin/scanners`).
  - **Others**, untuk peralatan IT lain seperti keyboard, mouse, dan webcam (`/admin/others`).

  Keduanya seperti periferal lain: data per ruangan dengan merk/type, status, impor/ekspor CSV, pengajuan perbaikan
  (Perbaikan > Periferal), Trash, dan hitungan di Dashboard. Kunci kategori "Others" adalah `others`; `other` tetap
  dipakai Perbaikan > Lain-Lain untuk barang di luar data.

## 2.16.3 — 2026-12-22
- Ikon "Backup ke Google Drive" di Pengaturan > Backup & Restore tampil lagi. Sebelumnya kosong karena nama ikonnya
  (`ri-google-drive-line`) tidak ada di Remix Icon; sekarang `ri-drive-line`.
- Tes baru `tests/icons.test.ts`: semua ikon `ri-*` yang dipakai di kode harus ada di Remix Icon, supaya nama ikon
  yang salah tidak lolos lagi.

## 2.16.2 — 2026-12-22
- `scripts/dev-setup.sh`: siapkan mesin development baru dengan satu perintah. Skrip ini memasang paket sistem, membuat
  DB dev dengan password acak, `.env.local`, identitas git noreply, remote SSH, lalu `npm ci`, migrasi, dan build.
  Aman dijalankan berulang. Opsinya `--db`, `--port`, `--no-build`, dan `--playwright`.
- `CLAUDE.md`: bagian baru "Melanjutkan di mesin / VPS lain".

## 2.16.1 — 2026-12-22
- Dokumentasi untuk pengembang: `CLAUDE.md` (aturan kerja, peta folder, pola kode, checklist fitur) dan
  `docs/ARCHITECTURE.md` (server, alur request, peran, database, tiap fitur, cara uji, riwayat keputusan).
- File `cg` (sisa cookie jar curl dari pengujian, tidak berisi rahasia) dihapus dari repo dan dimasukkan ke .gitignore.

## 2.16.0 — 2026-12-18
- **Pulihkan dari database versi PHP lama (app.sqlite).** Unggah `app.sqlite` di Pengaturan > Backup & Restore (kotak
  Restore yang sama dengan file .dump). File dikenali otomatis dan dikonversi ke PostgreSQL dengan id yang sama, jadi
  riwayat serah terima, FPP, dan master tetap tersambung.
  - Ikut dibawa: jenjang, guru, siswa, master, barang, serah terima, FPP, riwayat impor, dan admin Google. Pengaturan
    tanggal form juga ikut, dan login Google bila di sini belum diisi.
  - PIN admin tetap PIN yang sekarang. Log dan Trash server ini tidak diganti.
  - Kondisi sebelumnya otomatis dibackup. Satu transaksi: bila gagal, data tidak berubah.
  - File yang bukan database Inventory IT lama ditolak dengan pesan yang jelas.

## 2.15.0 — 2026-12-18
- Peringatan "N error dalam 7 hari terakhir" di Dashboard kini bisa ditutup: tombol **Tutup** di Dashboard atau
  **Tandai sudah dibaca** di Pengaturan > Log. Peringatan muncul lagi hanya bila ada error baru. Ada juga tombol
  **Kosongkan log** (khusus superadmin, dengan konfirmasi).
- Mode baru **HTTPS lewat reverse proxy** (aaPanel, Cloudflare, Nginx Proxy Manager) untuk server di jaringan lokal:
  pilih di Pengaturan > Identitas & SSL, atau `sudo itinv-domain DOMAIN --proxy` / installer `--domain DOMAIN --proxy`.
  - Server tidak meminta sertifikat Let's Encrypt sendiri (yang pasti gagal di belakang proxy dan mengisi Log dengan
    error), dan perpanjangan otomatis dimatikan.
  - Alamat aplikasi menjadi `https://DOMAIN`, jadi tautan dan login Google memakai domain itu.
  - Halaman Identitas & SSL menampilkan "diurus reverse proxy", bukan "sertifikat belum terpasang". Dashboard tidak lagi
    menganggap sertifikat gagal.
  - nginx menerima alamat apa pun dari proxy, dan IP pengunjung asli dibaca dari `X-Forwarded-For` proxy di jaringan
    lokal (log dan batas percobaan PIN tidak lagi memakai IP proxy).
  - Form tetap bisa dikirim walau proxy meneruskan Host berupa IP server (alamat resmi aplikasi dianggap sah).

## 2.14.1 — 2026-12-18
- Perbaikan dari review kode:
  - Pesan "halaman tidak boleh dibuka" kini benar-benar tampil saat admin membuka halaman khusus superadmin, atau
    viewer membuka halaman selain Data Laptop / Data Chromebook. Sebelumnya hanya dialihkan tanpa penjelasan
    (halaman tidak bisa menyetel cookie pesan; sekarang lewat route `/denied`).
  - Isi Trash yang lewat 30 hari kini dihapus permanen oleh timer backup harian, tidak hanya saat halaman Trash dibuka.

## 2.14.0 — 2026-12-18
- **Peran pengguna**: Superadmin (login PIN), Admin (Google), dan **Viewer** (Google, baru).
  - Viewer hanya bisa melihat dan mencari Data Laptop dan Data Chromebook: tanpa tombol tambah, ubah, hapus,
    pinjamkan, perbaikan, impor, atau ekspor, dan tanpa menu lain. Halaman lain diarahkan ke Data Laptop.
  - Batasan dicek di server: kiriman form, API, ekspor CSV, dan halaman lain ditolak untuk viewer.
  - Peran dibaca ulang setiap permintaan, jadi perubahan peran langsung berlaku untuk sesi yang sedang aktif.
- Pengaturan **Admin Email** menjadi **Admin & Viewer**: kolom dan pilihan Peran saat menambah/mengubah email.
  Email yang sudah terdaftar tetap berperan Admin. Batas daftar dinaikkan menjadi 200 email.
- Topbar menampilkan peran (Superadmin / Admin / Viewer). Pelaku login PIN di log kini tercatat "Superadmin (PIN)".

## 2.13.0 — 2026-12-18
- **Trash** (Pengaturan > Trash): data yang dihapus bisa dipulihkan selama 30 hari, lalu dihapus permanen otomatis.
  - Berlaku untuk guru, siswa, barang, master, serah terima, FPP, dan jenjang, termasuk hapus massal, hapus beberapa
    guru/siswa sekaligus, dan batal impor.
  - Pulihkan satu per satu, atau satu kelompok hapus massal sekaligus. Tautan ikut disambung lagi: riwayat
    peminjaman guru/siswa, master pada barang, status barang untuk serah terima / FPP yang masih berjalan.
  - Bentrok dengan data baru (label, serial, NIP, NIS, email, No FPP, barang sedang dipinjam) ditolak dengan pesan jelas.
  - Riwayat: siapa menghapus, kapan, dan siapa memulihkan; rincian isi data bisa dibuka.
  - Hapus permanen dan Kosongkan Trash khusus login PIN, dicatat di Log (sumber "Trash").
- Pesan setelah menghapus kini menyebut bahwa data bisa dipulihkan dari Trash.
- Migrasi database 003 (tabel `trash`), dijalankan otomatis oleh `itinv-update`.

## 2.12.0 — 2026-12-18
- **Tema Klasik dihapus.** Pilihan Tema tampilan kini: Modern, Modern Kompak, Modern Gelap, Modern Otomatis.
  Server yang masih menyimpan tema Klasik otomatis memakai Modern; tidak perlu langkah manual.
- Kode yang hanya dipakai tampilan Klasik ikut dihapus: dashboard kartu angka lama, panel server lama, halaman login
  lama, dan pengaturan lama `ui_popup` / `ui_login` tidak dibaca lagi.

## 2.11.0 — 2026-12-18
- **Tiga tema baru** di Pengaturan > Identitas & SSL > Tema tampilan (semuanya varian Modern):
  - **Modern Kompak**: jarak tabel, form, tombol, kartu, menu, dan popup dirapatkan; ukuran huruf tetap.
  - **Modern Gelap**: latar gelap untuk semua halaman admin, login, popup, dan dashboard; tombol tetap biru IPEKA.
  - **Modern Otomatis**: terang atau gelap mengikuti pengaturan perangkat, dan ikut berubah tanpa memuat ulang.
- Halaman cetak (Serah Terima, FPP) tetap terang di semua tema. Modern dan Klasik tidak berubah.

## 2.10.0 — 2026-12-18
- **Dashboard modern**:
  - Server: satu kartu dengan status keseluruhan ("Semua layanan normal" / "N layanan perlu dicek") dan tiga kolom:
    - sumber daya: bar tipis CPU, RAM, swap, dan disk, plus beban, database, dan RAM aplikasi;
    - layanan: titik status berwarna;
    - backup.
  - Laptop dan Chromebook: total besar, bar komposisi status (dipinjam / tersedia / perbaikan / rusak-hilang /
    dihapuskan), dan legenda yang bisa diklik ke daftar terfilter.
  - Perbaikan berjalan, pengguna aktif, dan periferal tampil sebagai daftar ringkas.
  - Di HP semua kartu tersusun satu kolom.
- **Satu sakelar tema**: "Tampilan popup" dan "Tampilan halaman login" digabung menjadi **Tema tampilan**
  (Modern / Klasik) di Pengaturan > Identitas & SSL. Satu pilihan mengatur dashboard, login, popup, konfirmasi,
  dan notifikasi. Pilihan lama tetap dihormati sampai tema disimpan.

## 2.9.0 — 2026-12-17
- **Halaman login modern**:
  - Desktop: dua kolom. Kiri panel biru IPEKA dengan logo, nama aplikasi besar, nama sekolah, dan tekstur titik
    halus; kanan form yang lega.
  - HP: panel biru menjadi pita di atas, dan form tampil sebagai kartu yang menumpuk di bawahnya.
  - Tombol "Masuk dengan Google" putih dengan logo Google berwarna. "atau masuk dengan PIN admin" berupa garis
    pemisah yang bisa diklik.
  - Kolom PIN besar dengan digit berjarak dan berlabel. Pesan error berikon. Animasi masuk halus, dimatikan bila
    perangkat meminta gerak minimal.
- **Mudah dikembalikan**: Pengaturan > Identitas & SSL > *Tampilan halaman login* > **Klasik** mengembalikan halaman
  login lama seketika. Markup lama tidak diubah; tampilan baru ada di `components/login.tsx` + `css/login.css`.

## 2.8.0 — 2026-12-17
- **Tampilan popup modern**: modal form, dialog konfirmasi (SweetAlert2), dan notifikasi didesain ulang. Sudut lebih
  bulat, bayangan lembut, latar gelap bernuansa navy IPEKA, judul Outfit, footer modal berlatar terang, serta tombol
  tutup berbentuk lingkaran.
  - Dialog konfirmasi: ikon dalam lingkaran berwarna dan tombol selebar dialog (Batal di kiri). Untuk aksi hapus,
    fokus awal ada di Batal.
  - Notifikasi: kartu putih dengan ikon status dan tombol tutup; pesan gagal tampil lebih lama (6 detik).
  - Animasi muncul halus, dimatikan bila perangkat meminta gerak minimal.
- Konfirmasi di halaman SSL kini memakai dialog yang sama, bukan kotak `confirm` bawaan browser.
- **Mudah dikembalikan**: Pengaturan > Identitas & SSL > *Tampilan popup* > **Klasik** mengembalikan tampilan
  sebelum versi ini seketika. Semua gaya baru ada di `css/popup.css` dan `js/popup.js`, terpisah dari file lama.

## 2.7.1 — 2026-12-17
Perbaikan dari review kode:
- **Restore database tidak lagi bisa menjatuhkan aplikasi**: bila psql berhenti di tengah pemulihan (mis. backup
  rusak), error EPIPE kini ditangani, pg_restore dihentikan, dan pemulihan dilaporkan gagal tanpa menggantung.
- **Redirect form `/do`**: alamat seperti `/do//situs-lain` tidak lagi bisa berakhir sebagai redirect ke situs luar.
- Validasi pilihan (status, tipe impor, aksi SSL, sumber log, dsb.) kini hanya menerima kunci yang benar-benar ada,
  bukan nama bawaan objek JavaScript seperti `constructor`.
- `itinv-domain`: validasi host/email permintaan web memakai pencocokan penuh; mengganti alamat saat situs sudah
  HTTPS kini memakai konfigurasi HTTPS dengan nama baru selama validasi Let's Encrypt (sebelumnya validasi untuk
  nama baru bisa jatuh ke situs bawaan nginx).
- `itinv-update`: bila backup sebelum update gagal, update dibatalkan dengan pesan jelas (sebelumnya berhenti diam).
- Dasbor: "Perpanjang SSL otomatis" yang mati saat situs belum HTTPS ditampilkan abu-abu "tidak dipakai" dan tidak
  lagi memicu peringatan "Layanan server perlu dicek".

## 2.7.0 — 2026-12-17
- **Installer tidak lagi memasang SSL otomatis** (domain maupun IP): situs berjalan lewat HTTP, lalu SSL
  diaktifkan manual di Pengaturan > Identitas & SSL atau `sudo itinv-domain DOMAIN|ip`. Certbot terbaru tetap
  dipasang agar halaman SSL langsung bisa dipakai. Untuk instalasi tanpa interaksi yang ingin langsung HTTPS:
  opsi baru `--ssl [--email EMAIL]`; `--no-ssl` tetap diterima (kini bawaan). Pertanyaan email dihapus.
- Install ulang mempertahankan HTTPS yang sudah diaktifkan sebelumnya.
- Tanpa domain di VPS di belakang NAT (IP routing privat), alamat situs memakai IP publik VPS.
- Ringkasan akhir installer menunjukkan status SSL dan cara mengaktifkannya.

## 2.6.3 — 2026-12-17
- Build: hilangkan peringatan Turbopack "Dynamic filesystem access causes tracing of the whole project"
  (`server-info.ts`, `ssl.ts`): akses berkas sistem (/proc, disk, /var/lib/itinv) ditandai `turbopackIgnore`,
  sehingga build tidak ikut menyertakan seluruh isi proyek.

## 2.6.2 — 2026-12-17
- Installer memasang `postgresql-common` sebelum `postgresql`, sehingga peringatan
  `pg_lsclusters: not found` (dari skrip debconf, tidak berbahaya) tidak muncul lagi di VPS baru.

## 2.6.1 — 2026-12-17
- Perbaikan: permintaan dari Pengaturan > Identitas & SSL tidak diproses (`itinv-domain --apply-request` gagal
  menulis status karena galat sintaks Python).

## 2.6.0 — 2026-12-17
- Menu **Pengaturan > Identitas & SSL** (sebelumnya Identitas): selain nama aplikasi/sekolah, kini bisa mengatur
  **alamat situs (domain dan/atau IP publik), alamat utama, email Let's Encrypt, dan HTTPS** dari web, melihat
  sertifikat yang dipakai (nama, penerbit, berlaku sampai), menyalakan / mematikan **perpanjangan otomatis**, dan
  **cek & perpanjang sekarang**. Hasil proses (termasuk pesan dari Certbot) tampil di halaman yang memuat ulang sendiri.
- Cara kerja: aplikasi menulis permintaan ke `/var/lib/itinv/ssl-request`; `itinv-ssl.path` (systemd, root)
  menjalankan `itinv-domain --apply-request`, yang memvalidasi ulang isinya. Dipasang oleh `deploy/post-update.sh`.
- `itinv-domain`: menerima beberapa alamat sekaligus (`itinv-domain 203.0.113.10 it.sekolah.sch.id`, yang pertama =
  alamat utama), `--auto-renew on|off`; bila sertifikat baru gagal, konfigurasi HTTPS lama tetap dipakai (tidak
  turun ke HTTP); `--renew` mengembalikan status gagal bila perpanjangan gagal.

## 2.5.0 — 2026-12-17
- **SSL untuk alamat IP**: `sudo itinv-domain ip` (IP publik dideteksi) atau `sudo itinv-domain 203.0.113.10`.
  Let's Encrypt memberi sertifikat IP berumur ±6 hari (profil `shortlived`); diperpanjang otomatis.
  Domain + IP dalam satu sertifikat: `itinv-domain DOMAIN --with-ip`. Cek: `itinv-domain --status`.
- **Certbot terbaru** (pip, `/opt/certbot`, ≥ 5.4) menggantikan certbot apt (Debian 13: 4.0, belum bisa IP).
  Dipasang oleh installer dan diperbarui di setiap `itinv-update`.
- Sertifikat kini diminta lewat webroot (`/var/www/itinv-acme`) dengan nama tetap `itinv`, dan konfigurasi HTTPS
  nginx dari template `deploy/nginx-ssl.conf` (HTTP → HTTPS, HSTS, HTTP/2 bila nginx ≥ 1.25).
- Perpanjangan dicek tiap 6 jam (`itinv-certbot.timer`). Gagal / kurang dari 24 jam / kedaluwarsa dicatat di
  Pengaturan > Log (sumber baru: SSL).
- Installer tanpa `--domain` kini juga memasang SSL untuk IP publik VPS.
- Dashboard > Layanan: baris **Sertifikat SSL** (Aktif / Segera habis / Kedaluwarsa, berlaku sampai kapan).

## 2.4.4 — 2026-12-17
- Info server di Dashboard disederhanakan menjadi tiga kotak: **CPU** (CPU, RAM, swap bila ada, dan disk di bawah RAM,
  plus ukuran database & backup lokal), **Layanan**, dan **Backup**.
- Info jaringan (unduh / unggah) dihapus.

## 2.4.3 — 2026-12-17
- Info server di Dashboard menampilkan **pemakaian jaringan** per antarmuka (mis. `ens3`): alamat IPv4, kecepatan
  unduh / unggah saat ini (diukur ±0,5 detik bersama CPU, dalam bps / Kbps / Mbps), dan total data diterima / dikirim
  sejak server hidup. Kotak "Penyimpanan" menjadi "Penyimpanan & Jaringan".

## 2.4.2 — 2026-12-17
- Info server di Dashboard menampilkan **pemakaian CPU** (%, semua core, diukur ±0,5 detik dari `/proc/stat`),
  jumlah core, model CPU, dan beban rata-rata 1 / 5 / 15 menit. Kotak "Memori" menjadi "CPU & Memori".

## 2.4.1 — 2026-12-17
- Bagian **Server** di Dashboard kini tampil juga untuk login Google (link Backup & Restore / Log tetap khusus PIN),
  dan dipindah ke baris paling atas.

## 2.4.0 — 2026-12-17
- Dashboard: kotak **Lacak** dan tabel **Peminjaman terbaru** dihapus (Lacak tetap ada di menu Data Laptop / Chromebook).
- Bagian baru **Server** di Dashboard (login PIN): pemakaian RAM & swap, storage (disk sistem, folder backup, data
  PostgreSQL bila beda disk), ukuran database, status layanan (aplikasi, nginx, PostgreSQL, jadwal backup, perpanjang
  SSL, firewall) berjalan / mati, dan status backup (harian terakhir, jadwal berikutnya, Google Drive terakhir).
- Peringatan merah di Dashboard bila ada layanan server yang mati.
- Ukuran file ditampilkan dalam GB bila ≥ 1 GB.

## 2.3.0 — 2026-12-16
- Menu baru **Pengaturan > Log** (login PIN): error, peringatan, dan kejadian penting dengan filter level / sumber /
  waktu / kata kunci, detail (termasuk stack trace error aplikasi), dan unduh CSV. Disimpan 180 hari.
- Yang dicatat: error tak terduga di halaman/API (hook `onRequestError`), login PIN salah / diblokir, login Google
  ditolak, backup harian / manual, Google Drive (terhubung, unggah, gagal), restore, impor, hapus massal, update,
  dan disk hampir penuh (≥ 85%).
- Dashboard menampilkan peringatan bila ada error dalam 7 hari terakhir (login PIN).
- Log tetap ada setelah restore database (bukan bagian dari isi backup yang dipulihkan).
- Migrasi `002_app_logs.sql` (tabel baru, tidak mengubah data yang ada).

## 2.2.1 — 2026-12-16
- Timer backup harian (zona waktu sekolah, cek jadwal Google Drive) juga dipasang oleh `deploy/post-update.sh`,
  sehingga benar walau update dijalankan oleh `itinv-update` versi lama. Pada 2.2.0 timer bisa tidak terjadwal
  setelah update dari versi sebelumnya.

## 2.2.0 — 2026-12-16
- **Backup ke Google Drive** di Pengaturan > Backup & Restore: hubungkan akun Google (izin `drive.file`), jadwal
  mingguan (pilih hari) atau bulanan (pilih tanggal), tombol *Backup ke Google Drive sekarang*, jumlah backup yang
  disimpan di Drive, status terakhir, dan daftar file di Drive. Backup lokal harian tetap berjalan.
- Timer backup harian sekarang berjalan pukul 23.00 **zona waktu sekolah** (sebelumnya 23.00 UTC = 06.00 WIB),
  lalu mengecek jadwal Google Drive.

## 2.1.1 — 2026-12-16
- `itinv-update` menjalankan `deploy/post-update.sh` dari rilis yang baru dipasang, sehingga perubahan di host
  (mis. batas unggahan nginx 64 MB dari 2.1.0) langsung berlaku tanpa perlu update dua kali.

## 2.1.0 — 2026-12-16
- Menu baru **Pengaturan > Backup & Restore** (login PIN): buat backup sekarang, unduh file `.dump`, pulihkan dari
  file unggahan atau dari backup di server. Restore dalam satu transaksi (gagal = data lama utuh), kondisi sebelum
  restore dibackup otomatis, dan migrasi dijalankan bila backup dari versi lama.
- `install.sh --restore FILE.dump`: install ulang / pindah VPS sekaligus memulihkan data; setup awal dilewati.
- `itinv-restore` menjalankan migrasi setelah memulihkan; backup `sebelum-restore` ikut retensi 30 hari.
- Batas unggahan nginx dinaikkan ke 64 MB (diterapkan otomatis oleh `itinv-update` di server yang sudah terpasang).
- Installer mengubah URL repo `git@github.com:` menjadi https agar bisa diambil user `itinv`.

## 2.0.2 — 2026-12-16
- Versi aplikasi (topbar admin, `/api/health`) dibaca langsung dari `package.json`; sebelumnya masih tertulis 2.0.0.

## 2.0.1 — 2026-12-16
- Setup awal (`/setup`) hanya menanyakan token, identitas sekolah, dan PIN admin. Login Google, admin email,
  dan jenjang diatur di menu Pengaturan; jenjang bawaan dibuat otomatis.
- `itinv-restore` memulihkan ke database sementara dulu; database lama hanya diganti bila pemulihan berhasil.
- `itinv-update` membersihkan rilis gagal dan memasang ulang skrip bantu versi sebelumnya saat rollback.

## 2.0.0 — 2026-12-16
- Tulis ulang Inventory IT IPEKA (PHP + SQLite) dengan Next.js 16 + PostgreSQL 17, fitur setara versi lama.
- Installer satu perintah untuk VPS baru (`install.sh`): nginx, PostgreSQL, Node.js, Certbot/SSL, ufw, backup harian.
- Update satu perintah dengan rollback otomatis (`itinv-update`), plus `itinv-backup`, `itinv-restore`,
  `itinv-domain`, `itinv-reset-pin`.
