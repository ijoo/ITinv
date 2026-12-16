# ITinv — Inventory IT Sekolah

Tulis ulang Inventory IT IPEKA (versi PHP + SQLite) dengan **Next.js + PostgreSQL** yang bisa dipasang di VPS
baru dengan satu perintah. Fiturnya sama dengan versi lama:

- **Data User**: Guru (jenjang) dan Siswa (kelas, angkatan), aksi massal (naik kelas, set resign/keluar, kembalikan).
- **Laptop (guru) & Chromebook (siswa)**: Master spesifikasi, data barang, Lacak, Serah Terima + form cetak A4.
- **Periferal**: Printer, Switch, Access Point, Monitor, PC (per ruangan).
- **Perbaikan (FPP)**: laptop, Chromebook, periferal, lain-lain; cetak FPP A5; selesai diperbaiki / diganti baru.
- **Pengaturan**: Jenjang, Form Serah Terima, Identitas, Impor/Ekspor CSV (pratinjau sebelum simpan),
  Hapus Massal + batalkan impor, Admin Email (login Google), Login Google, Ganti PIN.
- Login: **PIN admin** (akses penuh, kunci 15 menit setelah 5 kali salah) dan **Google** untuk admin email.

## Pasang di VPS baru

Kebutuhan: VPS **Debian 12/13** atau **Ubuntu 22.04/24.04**, RAM ≥ 1 GB (swap dibuat otomatis bila < 2 GB),
akses root. Untuk HTTPS: domain yang DNS A record-nya sudah mengarah ke IP VPS.

```bash
# dari repo git
curl -fsSL https://raw.githubusercontent.com/ijoo/ITinv/main/install.sh | \
  sudo bash -s -- --repo https://github.com/ijoo/ITinv.git --domain it.sekolah.sch.id --email it@sekolah.sch.id

# atau dari folder hasil clone / salinan kode
sudo bash install.sh --domain it.sekolah.sch.id --email it@sekolah.sch.id
```

Installer memasang semua yang dibutuhkan: nginx, PostgreSQL, Node.js 24 LTS (NodeSource), Certbot, ufw
(SSH + 80 + 443), membuat user sistem `itinv`, database dengan password acak, `/etc/itinv/env`, build aplikasi,
service systemd `itinv`, sertifikat Let's Encrypt (perpanjangan otomatis), dan backup harian 23.00.
Aman dijalankan ulang. Opsi lain: `--no-ssl`, `--no-firewall`, `--timezone`, `--port`, `--branch`, `--source`, `-y`
(lihat `bash install.sh --help`). Tanpa `--domain`, situs dibuka lewat `http://IP-VPS`.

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
| `sudo itinv-restore FILE.dump` | Pulihkan database dari backup (kondisi sekarang dibackup dulu) |
| `sudo itinv-domain DOMAIN [EMAIL]` | Pasang / ganti domain + SSL |
| `sudo itinv-reset-pin` | Atur ulang PIN admin bila lupa |
| `journalctl -u itinv -f` | Log aplikasi |
| `systemctl status itinv` | Status service |

Susunan di server: `/opt/itinv/releases/<waktu>` (3 rilis terakhir), `/opt/itinv/app` → rilis aktif,
`/opt/itinv/repo` (clone git), `/etc/itinv/env` (rahasia, root:itinv 0640), `/var/backups/itinv`
(backup harian + `sebelum-hapus/` yang dibuat otomatis sebelum Hapus Massal).

## Login Google

1. Pastikan situs sudah HTTPS (`sudo itinv-domain ...`).
2. Google Cloud Console → OAuth consent screen (Internal bila Google Workspace) → Credentials → OAuth client ID
   (Web application). Redirect URI: `https://DOMAIN/auth/callback`.
3. Isi Client ID, Client Secret, dan domain email di **Pengaturan > Login Google** (login PIN), lalu daftarkan
   email di **Pengaturan > Admin Email**.

## Impor data dari versi PHP lama

Versi baru dimulai dari database kosong. Ekspor dari versi lama (Pengaturan > Impor / Ekspor) lalu impor di sini
dengan urutan: Guru, Siswa, Master, Data Laptop/Chromebook/periferal, lalu Serah Terima (riwayat). Format kolom CSV sama.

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
