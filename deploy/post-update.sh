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
