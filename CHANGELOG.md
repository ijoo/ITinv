# Changelog

Setiap perubahan menaikkan versi di `package.json` (SemVer: perbaikan = patch, fitur = minor, perubahan
yang perlu langkah manual = major) dan diberi tag git `vX.Y.Z`. Versi tampil di topbar admin dan `/api/health`.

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
