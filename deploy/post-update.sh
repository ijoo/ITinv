#!/usr/bin/env bash
# Dijalankan itinv-update (sebagai root) setelah rilis baru terpasang, dari folder rilis baru.
# Tempat perubahan di host yang perlu ikut versi baru (nginx, folder, dsb.). Harus aman dijalankan berulang.
set -euo pipefail
REL=$(cd "$(dirname "$0")/.." && pwd)
ENV_FILE=/etc/itinv/env

# 2.1.0: unggah file backup untuk restore butuh batas lebih dari 5 MB.
SITE=/etc/nginx/sites-available/itinv.conf
if [ -f "$SITE" ] && grep -q 'client_max_body_size 5m;' "$SITE"; then
  sed -i 's/client_max_body_size 5m;/client_max_body_size 64m;/' "$SITE"
  if nginx -t 2>/dev/null; then systemctl reload nginx; echo "    nginx: batas unggahan 64 MB"; fi
fi

# 2.2.0: timer backup harian berjalan 23.00 zona waktu sekolah (OnCalendar ... <TZ>), service memakai --scheduled
# (cek jadwal Google Drive). Dipasang dari sini juga, karena itinv-update versi lama memasang timer apa adanya.
TZV=$(sed -n 's/^TZ=//p' "$ENV_FILE" 2>/dev/null | tail -1)
NEW_TIMER=$(sed -e "s#@TZ@#${TZV:-Asia/Jakarta}#g" "$REL/deploy/itinv-backup.timer")
if [ "$NEW_TIMER" != "$(cat /etc/systemd/system/itinv-backup.timer 2>/dev/null)" ] \
  || ! cmp -s "$REL/deploy/itinv-backup.service" /etc/systemd/system/itinv-backup.service; then
  printf '%s\n' "$NEW_TIMER" > /etc/systemd/system/itinv-backup.timer
  install -m 0644 "$REL/deploy/itinv-backup.service" /etc/systemd/system/itinv-backup.service
  systemctl daemon-reload
  systemctl is-enabled --quiet itinv-backup.timer 2>/dev/null && systemctl restart itinv-backup.timer
  echo "    timer backup: 23.00 ${TZV:-Asia/Jakarta}"
fi

# 2.5.0: Certbot terbaru (pip, /opt/certbot; mendukung sertifikat untuk alamat IP) menggantikan certbot apt,
# perpanjangan lewat itinv-certbot.timer (tiap 6 jam), folder webroot validasi Let's Encrypt.
install -d -m 0755 /var/www/itinv-acme
bash "$REL/deploy/certbot-install.sh" --upgrade || echo "    PERINGATAN: certbot terbaru gagal dipasang (lanjut)"
if ! cmp -s "$REL/deploy/itinv-certbot.timer" /etc/systemd/system/itinv-certbot.timer \
  || ! cmp -s "$REL/deploy/itinv-certbot.service" /etc/systemd/system/itinv-certbot.service; then
  install -m 0644 "$REL/deploy/itinv-certbot.service" /etc/systemd/system/itinv-certbot.service
  install -m 0644 "$REL/deploy/itinv-certbot.timer" /etc/systemd/system/itinv-certbot.timer
  systemctl daemon-reload
  systemctl enable --now itinv-certbot.timer >/dev/null 2>&1
  systemctl restart itinv-certbot.timer
  echo "    timer perpanjangan SSL: tiap 6 jam"
fi

# 2.6.0: Pengaturan > Identitas & SSL: aplikasi menulis permintaan ke /var/lib/itinv/ssl-request (milik itinv),
# itinv-ssl.path menjalankan itinv-domain --apply-request sebagai root; status di /var/lib/itinv/ssl-status.json.
install -d -m 0755 -o root -g root /var/lib/itinv
install -d -m 0700 -o itinv -g itinv /var/lib/itinv/ssl-request
if ! cmp -s "$REL/deploy/itinv-ssl.path" /etc/systemd/system/itinv-ssl.path \
  || ! cmp -s "$REL/deploy/itinv-ssl.service" /etc/systemd/system/itinv-ssl.service; then
  install -m 0644 "$REL/deploy/itinv-ssl.path" /etc/systemd/system/itinv-ssl.path
  install -m 0644 "$REL/deploy/itinv-ssl.service" /etc/systemd/system/itinv-ssl.service
  systemctl daemon-reload
  systemctl enable --now itinv-ssl.path >/dev/null 2>&1
  echo "    pengaturan SSL dari web: aktif (itinv-ssl.path)"
fi
