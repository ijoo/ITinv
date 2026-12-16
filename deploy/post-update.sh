#!/usr/bin/env bash
# Dijalankan itinv-update (sebagai root) setelah rilis baru terpasang, dari folder rilis baru.
# Tempat perubahan di host yang perlu ikut versi baru (nginx, folder, dsb.). Harus aman dijalankan berulang.
set -euo pipefail

# 2.1.0: unggah file backup untuk restore butuh batas lebih dari 5 MB.
SITE=/etc/nginx/sites-available/itinv.conf
if [ -f "$SITE" ] && grep -q 'client_max_body_size 5m;' "$SITE"; then
  sed -i 's/client_max_body_size 5m;/client_max_body_size 64m;/' "$SITE"
  if nginx -t 2>/dev/null; then systemctl reload nginx; echo "    nginx: batas unggahan 64 MB"; fi
fi
