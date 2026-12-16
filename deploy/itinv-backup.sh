#!/usr/bin/env bash
# itinv-backup — salin database ITinv (pg_dump format custom) ke BACKUP_DIR. Disimpan 30 hari.
# --scheduled (dari timer harian): sesudahnya cek jadwal backup Google Drive (mingguan / bulanan) di aplikasi.
# Pulihkan: sudo itinv-restore /var/backups/itinv/itinv-YYYYmmdd-HHMMSS.dump
set -euo pipefail
ENV_FILE=/etc/itinv/env
SCHEDULED=0
[ "${1:-}" = "--scheduled" ] && SCHEDULED=1
[ "$(id -u)" -eq 0 ] || { echo "jalankan sebagai root: sudo itinv-backup" >&2; exit 1; }
BACKUP_DIR=$(sed -n 's/^BACKUP_DIR=//p' "$ENV_FILE" 2>/dev/null | tail -1)
BACKUP_DIR=${BACKUP_DIR:-/var/backups/itinv}
KEEP_DAYS=${KEEP_DAYS:-30}
install -d -m 0750 -o itinv -g itinv "$BACKUP_DIR"
FILE="$BACKUP_DIR/itinv-$(date +%Y%m%d-%H%M%S).dump"
runuser -u postgres -- pg_dump --format=custom --no-owner --dbname=itinv > "$FILE.part"
mv "$FILE.part" "$FILE"
chmod 0640 "$FILE"; chown root:itinv "$FILE"
find "$BACKUP_DIR" -maxdepth 1 -name 'itinv-*.dump' -mtime +"$KEEP_DAYS" -delete
for sub in sebelum-hapus sebelum-restore; do
  find "$BACKUP_DIR/$sub" -maxdepth 1 -name '*.dump' -mtime +"$KEEP_DAYS" -delete 2>/dev/null || true
done
echo "$FILE ($(du -h "$FILE" | cut -f1))"

# Google Drive: aplikasi yang memutuskan apakah hari ini jadwalnya (dan mengunggah backup baru bila ya).
if [ "$SCHEDULED" = 1 ]; then
  envget() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
  KEY=$(printf '%s' itinv-cron | openssl dgst -sha256 -hmac "$(envget AUTH_SECRET)" -r | cut -d' ' -f1)
  PORT=$(envget PORT); PORT=${PORT:-3000}
  OUT=$(curl -sS -m 1800 -X POST -H "X-Cron-Key: $KEY" "http://127.0.0.1:$PORT/api/cron/drive" 2>&1) || true
  echo "Google Drive: $OUT"
fi
