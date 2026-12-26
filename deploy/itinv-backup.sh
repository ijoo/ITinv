#!/usr/bin/env bash
# itinv-backup — salin database ITinv (pg_dump format custom) ke BACKUP_DIR. Disimpan 30 hari.
# --scheduled (dari timer harian): hasilnya dicatat di Pengaturan > Log, ruang disk dicek, lalu jadwal backup
# Google Drive (mingguan / bulanan) dicek oleh aplikasi.
# Pulihkan: sudo itinv-restore /var/backups/itinv/itinv-YYYYmmdd-HHMMSS.dump
set -euo pipefail
ENV_FILE=/etc/itinv/env
SCHEDULED=0
[ "${1:-}" = "--scheduled" ] && SCHEDULED=1
[ "$(id -u)" -eq 0 ] || { echo "jalankan sebagai root: sudo itinv-backup" >&2; exit 1; }
envget() { sed -n "s/^$1=//p" "$ENV_FILE" 2>/dev/null | tail -1; }
BACKUP_DIR=$(envget BACKUP_DIR); BACKUP_DIR=${BACKUP_DIR:-/var/backups/itinv}
KEEP_DAYS=${KEEP_DAYS:-30}
PORT=$(envget PORT); PORT=${PORT:-3000}
KEY=$(printf '%s' itinv-cron | openssl dgst -sha256 -hmac "$(envget AUTH_SECRET)" -r | cut -d' ' -f1)

# Catat ke Pengaturan > Log (diam saja bila aplikasi sedang mati).
applog() { # applog LEVEL SOURCE PESAN [DETAIL]
  [ "$SCHEDULED" = 1 ] || [ "$1" != info ] || return 0
  local body; body=$(python3 -c 'import json,sys; print(json.dumps({"level":sys.argv[1],"source":sys.argv[2],"message":sys.argv[3],"detail":sys.argv[4]}))' "$1" "$2" "$3" "${4:-}" 2>/dev/null) || return 0
  curl -sS -m 10 -o /dev/null -X POST -H "X-Cron-Key: $KEY" -H 'Content-Type: application/json' --data "$body" "http://127.0.0.1:$PORT/api/cron/log" 2>/dev/null || true
}

install -d -m 0750 -o itinv -g itinv "$BACKUP_DIR"
FILE="$BACKUP_DIR/itinv-$(date +%Y%m%d-%H%M%S).dump"
ERR=$(mktemp)
if ! runuser -u postgres -- pg_dump --format=custom --no-owner --dbname=itinv > "$FILE.part" 2>"$ERR"; then
  rm -f "$FILE.part"
  applog error backup "Backup harian gagal dibuat (pg_dump)" "$(cat "$ERR")"
  cat "$ERR" >&2; rm -f "$ERR"; exit 1
fi
rm -f "$ERR"
mv "$FILE.part" "$FILE"
chmod 0640 "$FILE"; chown root:itinv "$FILE"
find "$BACKUP_DIR" -maxdepth 1 -name 'itinv-*.dump' -mtime +"$KEEP_DAYS" -delete
for sub in sebelum-hapus sebelum-restore; do
  find "$BACKUP_DIR/$sub" -maxdepth 1 -name '*.dump' -mtime +"$KEEP_DAYS" -delete 2>/dev/null || true
done
SIZE=$(du -h "$FILE" | cut -f1)
echo "$FILE ($SIZE)"
applog info backup "Backup harian dibuat: $(basename "$FILE") ($SIZE)"

if [ "$SCHEDULED" = 1 ]; then
  # Ruang disk: peringatan bila partisi backup / database hampir penuh.
  for dir in "$BACKUP_DIR" /var/lib/postgresql; do
    USE=$(df -P "$dir" 2>/dev/null | awk 'NR==2 {gsub("%","",$5); print $5}')
    if [ -n "$USE" ] && [ "$USE" -ge 85 ]; then
      applog "$([ "$USE" -ge 95 ] && echo error || echo warning)" system "Disk hampir penuh: $USE% terpakai ($dir)" "$(df -h "$dir")"
    fi
  done
  # Aplikasi mungkin baru dinyalakan (timer menyusul backup yang terlewat saat server/aplikasi mati): tunggu sampai siap.
  for _ in $(seq 1 90); do curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 2; done
  # Google Drive: aplikasi yang memutuskan apakah hari ini jadwalnya (dan mengunggah backup baru bila ya).
  OUT=$(curl -sS -m 1800 -X POST -H "X-Cron-Key: $KEY" "http://127.0.0.1:$PORT/api/cron/drive" 2>&1) || true
  echo "Google Drive: $OUT"
fi
