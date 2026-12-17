#!/usr/bin/env bash
# itinv-update — perbarui ITinv ke versi terbaru dengan satu perintah (juga dipakai install.sh untuk build pertama).
#
# Susunan folder:
#   /opt/itinv/repo                 clone git (bila memakai git)
#   /opt/itinv/releases/<waktu>     satu folder per versi yang pernah dibangun (3 terakhir disimpan)
#   /opt/itinv/app -> releases/...  versi yang sedang berjalan
#
# Alur: backup database → ambil kode ke folder rilis baru → npm ci + build (versi lama tetap melayani) →
# hentikan service → migrasi database → pindahkan /opt/itinv/app ke rilis baru → jalankan → cek /api/health.
# Bila gagal setelah pindah, otomatis kembali ke rilis sebelumnya (database tidak dikembalikan; pakai itinv-restore
# dengan backup yang dibuat di awal bila perlu).
#
# Pakai:
#   sudo itinv-update                   # versi terbaru dari branch yang dipakai saat install
#   sudo itinv-update --ref v2.1.0      # tag / branch / commit tertentu (juga untuk kembali ke versi lama)
#   sudo itinv-update --source /path    # dari folder lokal (tanpa git)
#   sudo itinv-update --force           # bangun ulang walau versinya sama
# Opsi lain: --repo URL, --branch NAMA, --no-backup, -y
set -euo pipefail

APP_USER=itinv
APP_HOME=/opt/itinv
APP_DIR=$APP_HOME/app
REPO_DIR=$APP_HOME/repo
RELEASES=$APP_HOME/releases
ENV_FILE=/etc/itinv/env
DEPLOY_FILE=/etc/itinv/deploy
KEEP_RELEASES=3

c_blue=$'\e[1;34m'; c_green=$'\e[1;32m'; c_yellow=$'\e[1;33m'; c_red=$'\e[1;31m'; c_off=$'\e[0m'
step() { echo; echo "${c_blue}==>${c_off} $*"; }
ok()   { echo "    ${c_green}✓${c_off} $*"; }
warn() { echo "    ${c_yellow}!${c_off} $*" >&2; }
die()  { echo "${c_red}Gagal:${c_off} $*" >&2; applog error update "Update gagal: $*"; exit 1; }

# Catat ke Pengaturan > Log aplikasi (diam saja bila aplikasi tidak bisa dihubungi).
applog() { # applog LEVEL SOURCE PESAN [DETAIL]
  [ -f /etc/itinv/env ] || return 0
  local secret port key body
  secret=$(sed -n 's/^AUTH_SECRET=//p' /etc/itinv/env | tail -1); port=$(sed -n 's/^PORT=//p' /etc/itinv/env | tail -1)
  key=$(printf '%s' itinv-cron | openssl dgst -sha256 -hmac "$secret" -r | cut -d' ' -f1)
  body=$(python3 -c 'import json,sys; print(json.dumps({"level":sys.argv[1],"source":sys.argv[2],"message":sys.argv[3],"detail":sys.argv[4]}))' "$1" "$2" "$3" "${4:-}" 2>/dev/null) || return 0
  curl -sS -m 10 -o /dev/null -X POST -H "X-Cron-Key: $key" -H 'Content-Type: application/json' --data "$body" "http://127.0.0.1:${port:-3000}/api/cron/log" 2>/dev/null || true
}

[ "$(id -u)" -eq 0 ] || die "jalankan sebagai root: sudo itinv-update"
[ -f "$ENV_FILE" ] || die "$ENV_FILE tidak ada. Pasang dulu dengan install.sh"

# Pengaturan dari install sebelumnya (MODE=git|source, REPO, BRANCH, SOURCE).
MODE=""; REPO=""; BRANCH=main; SOURCE=""
# shellcheck disable=SC1090
[ -f "$DEPLOY_FILE" ] && . "$DEPLOY_FILE"
REF=""; FORCE=0; BACKUP=1; INSTALL=0
while [ $# -gt 0 ]; do
  case "$1" in
    --ref) REF=${2:-}; shift 2 ;;
    --source) MODE=source; SOURCE=${2:-}; shift 2 ;;
    --repo) MODE=git; REPO=${2:-}; shift 2 ;;
    --branch) BRANCH=${2:-}; shift 2 ;;
    --force) FORCE=1; shift ;;
    --no-backup) BACKUP=0; shift ;;
    --install) INSTALL=1; shift ;;   # dipanggil install.sh: service mungkin belum ada
    -y|--yes) shift ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) die "opsi tidak dikenal: $1 (lihat --help)" ;;
  esac
done
[ -n "$MODE" ] || die "sumber kode belum diketahui. Pakai --repo URL atau --source FOLDER"

as_app() { runuser -u "$APP_USER" -- env HOME="$APP_HOME" "$@"; }
with_env() { as_app bash -c "set -a; . '$ENV_FILE'; set +a; cd \"\$0\"; $1" "$2"; }
PORT=$(sed -n 's/^PORT=//p' "$ENV_FILE" | tail -1); PORT=${PORT:-3000}
health() { curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; }
service_exists() { systemctl cat itinv >/dev/null 2>&1; }

CURRENT=""
[ -L "$APP_DIR" ] && CURRENT=$(readlink -f "$APP_DIR")
CURRENT_ID=""
[ -n "$CURRENT" ] && [ -f "$CURRENT/.release" ] && CURRENT_ID=$(cat "$CURRENT/.release")

# ------------------------------------------------------------------ kode
STAMP=$(date +%Y%m%d-%H%M%S)
NEW=$RELEASES/$STAMP
install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$APP_HOME" "$RELEASES"

step "Mengambil kode"
if [ "$MODE" = git ]; then
  [ -n "$REPO" ] || die "alamat repo kosong (--repo URL)"
  if [ ! -d "$REPO_DIR/.git" ]; then
    as_app git clone --quiet "$REPO" "$REPO_DIR"
  else
    as_app git -C "$REPO_DIR" remote set-url origin "$REPO"
  fi
  as_app git -C "$REPO_DIR" fetch --quiet --tags --prune origin
  TARGET=${REF:-origin/$BRANCH}
  COMMIT=$(as_app git -C "$REPO_DIR" rev-parse --verify --quiet "$TARGET^{commit}" || as_app git -C "$REPO_DIR" rev-parse --verify --quiet "origin/$TARGET^{commit}" || true)
  [ -n "$COMMIT" ] || die "versi '$TARGET' tidak ditemukan di $REPO"
  ID="git:$COMMIT"
  LABEL="$TARGET ($(as_app git -C "$REPO_DIR" log -1 --format='%h %s' "$COMMIT" | cut -c1-70))"
else
  [ -n "$SOURCE" ] && [ -f "$SOURCE/package.json" ] || die "folder sumber tidak valid: ${SOURCE:-kosong}"
  SOURCE=$(cd "$SOURCE" && pwd)
  # Sidik jari isi folder (tanpa node_modules/.next) untuk tahu apakah ada perubahan.
  SUM=$(cd "$SOURCE" && find . \( -name node_modules -o -name .next -o -name .git -o -name storage \) -prune -o -type f ! -name '.env*' -print0 \
    | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16)
  ID="src:$SUM"
  LABEL="$SOURCE"
fi
if [ "$ID" = "$CURRENT_ID" ] && [ "$FORCE" = 0 ]; then
  ok "sudah versi terbaru ($LABEL). Pakai --force untuk membangun ulang."
  exit 0
fi

if [ "$BACKUP" = 1 ] && [ -x /usr/local/sbin/itinv-backup ]; then
  step "Backup database sebelum update"
  BACKUP_OUT=$(/usr/local/sbin/itinv-backup 2>&1) \
    || die "backup database gagal, update dibatalkan (versi sekarang tidak diubah): $(echo "$BACKUP_OUT" | tail -3)"
  BACKUP_FILE=$(echo "$BACKUP_OUT" | tail -1 | cut -d' ' -f1)
  ok "$BACKUP_FILE"
fi

install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$NEW"
if [ "$MODE" = git ]; then
  as_app bash -c "git -C '$REPO_DIR' archive '$COMMIT' | tar -x -C '$NEW'"
else
  rsync -a --exclude node_modules --exclude .next --exclude .git --exclude storage --exclude '.env*' "$SOURCE/" "$NEW/"
  chown -R "$APP_USER:$APP_USER" "$NEW"
fi
echo "$ID" > "$NEW/.release"; chown "$APP_USER:$APP_USER" "$NEW/.release"
ok "kode: $LABEL"

cleanup_new() { rm -rf "$NEW"; }

# ------------------------------------------------------------------ build (versi lama tetap berjalan)
step "Memasang dependency dan build (beberapa menit)"
# Cache npm dipakai ulang antar-rilis; devDependencies (TypeScript) dibutuhkan saat build.
if ! with_env "NODE_ENV=development npm ci --no-audit --no-fund --loglevel=error && npm run build" "$NEW"; then
  cleanup_new
  die "build gagal; versi yang berjalan tidak diubah."
fi
ok "build selesai"

# ------------------------------------------------------------------ pindah ke rilis baru
step "Memasang versi baru"
service_exists && systemctl stop itinv
if ! with_env "npm run migrate" "$NEW"; then
  service_exists && systemctl start itinv
  cleanup_new
  die "migrasi database gagal; versi lama dijalankan lagi.${BACKUP_FILE:+ Backup: $BACKUP_FILE}"
fi
ln -sfn "$NEW" "$APP_DIR.tmp" && mv -Tf "$APP_DIR.tmp" "$APP_DIR"
ok "migrasi database selesai, $APP_DIR -> $NEW"

# Skrip bantu dan unit systemd ikut versi yang dipasang.
install_helpers() {
  local d=$1
  install -m 0755 "$d/update.sh" /usr/local/sbin/itinv-update
  install -m 0755 "$d/deploy/itinv-backup.sh" /usr/local/sbin/itinv-backup
  install -m 0755 "$d/deploy/itinv-restore.sh" /usr/local/sbin/itinv-restore
  install -m 0755 "$d/deploy/itinv-domain.sh" /usr/local/sbin/itinv-domain
  install -m 0755 "$d/deploy/itinv-reset-pin.sh" /usr/local/sbin/itinv-reset-pin
  install -m 0644 "$d/deploy/itinv-backup.service" /etc/systemd/system/itinv-backup.service
  local tz; tz=$(sed -n 's/^TZ=//p' "$ENV_FILE" | tail -1)
  sed -e "s#@TZ@#${tz:-Asia/Jakarta}#g" "$d/deploy/itinv-backup.timer" > /etc/systemd/system/itinv-backup.timer
  sed -e "s#@APP_DIR@#$APP_DIR#g" -e "s#@APP_USER@#$APP_USER#g" -e "s#@ENV_FILE@#$ENV_FILE#g" \
    "$d/deploy/itinv.service" > /etc/systemd/system/itinv.service
  install -d /var/www/itinv && install -m 0644 "$d/deploy/maintenance.html" /var/www/itinv/maintenance.html
  systemctl daemon-reload
  systemctl is-enabled --quiet itinv-backup.timer 2>/dev/null && systemctl restart itinv-backup.timer
  # Perubahan host milik versi ini (dijalankan dari rilisnya sendiri, jadi tidak tergantung versi itinv-update lama).
  if [ -f "$d/deploy/post-update.sh" ]; then bash "$d/deploy/post-update.sh" || warn "post-update.sh gagal (lanjut)"; fi
}
install_helpers "$NEW"

if [ "$INSTALL" = 1 ] && [ -z "$CURRENT" ]; then
  : # install pertama: install.sh yang menyalakan service dan mengecek aplikasi
else
  systemctl start itinv
  step "Memeriksa aplikasi"
  for _ in $(seq 1 40); do health && break; sleep 1; done
  if ! health; then
    warn "versi baru tidak merespons. Kembali ke versi sebelumnya."
    journalctl -u itinv -n 20 --no-pager >&2 || true
    if [ -n "$CURRENT" ] && [ -d "$CURRENT" ]; then
      systemctl stop itinv
      ln -sfn "$CURRENT" "$APP_DIR.tmp" && mv -Tf "$APP_DIR.tmp" "$APP_DIR"
      [ -f "$CURRENT/deploy/itinv.service" ] && install_helpers "$CURRENT"
      systemctl start itinv
      for _ in $(seq 1 40); do health && break; sleep 1; done
      health && warn "versi sebelumnya berjalan lagi." || warn "versi sebelumnya juga tidak merespons; cek journalctl -u itinv"
      cleanup_new
    fi
    die "update gagal.${BACKUP_FILE:+ Bila skema database sudah berubah, pulihkan dengan: sudo itinv-restore $BACKUP_FILE}"
  fi
  ok "aplikasi merespons"
fi

# ------------------------------------------------------------------ simpan pengaturan, bersihkan rilis lama
{
  echo "# ITinv — sumber kode untuk itinv-update"
  echo "MODE=$MODE"
  printf 'REPO=%q\n' "$REPO"
  printf 'BRANCH=%q\n' "$BRANCH"
  printf 'SOURCE=%q\n' "$SOURCE"
} > "$DEPLOY_FILE"
chmod 0644 "$DEPLOY_FILE"
ls -1dt "$RELEASES"/*/ 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)) | while read -r old; do
  [ "$(readlink -f "$old")" = "$(readlink -f "$APP_DIR")" ] || rm -rf "$old"
done
VERSION=$(node -p "require('$NEW/package.json').version" 2>/dev/null || echo '?')
applog info update "Update ke v$VERSION berhasil" "$LABEL${BACKUP_FILE:+
Backup sebelum update: $BACKUP_FILE}"
echo
echo "${c_green}ITinv v$VERSION terpasang${c_off} ($LABEL)."
