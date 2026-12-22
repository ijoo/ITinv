#!/usr/bin/env bash
# dev-setup.sh — siapkan mesin development ITinv (VPS / komputer Debian/Ubuntu baru) dengan satu perintah.
# Bukan untuk produksi (produksi: install.sh). Aman dijalankan berulang: yang sudah ada tidak ditimpa.
#
# Pakai (dari folder hasil clone, sebagai user biasa yang punya sudo):
#   git clone https://github.com/ijoo/ITinv.git ~/ITinv && cd ~/ITinv && bash scripts/dev-setup.sh
#
# Opsi:
#   --db NAMA        nama database + user PostgreSQL dev (bawaan: itinv_dev)
#   --port PORT      port server dev (bawaan: 3100)
#   --no-build       lewati npm run build
#   --playwright     pasang juga playwright + Chromium (uji tampilan otomatis) di ~/itinv-pw
#
# Yang dilakukan:
#   1. paket sistem (Node 24, PostgreSQL, git, ...) lewat "install.sh --deps-only" bila belum ada
#   2. database + user dev (password acak) dan ekstensi citext
#   3. .env.local (bila belum ada)
#   4. identitas git repo-lokal (noreply GitHub) bila belum diset
#   5. npm ci, migrasi, build
set -euo pipefail

DB=itinv_dev
PORT=3100
BUILD=1
PW=0
while [ $# -gt 0 ]; do
  case "$1" in
    --db) DB=${2:-}; shift 2 ;;
    --port) PORT=${2:-}; shift 2 ;;
    --no-build) BUILD=0; shift ;;
    --playwright) PW=1; shift ;;
    -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "opsi tidak dikenal: $1 (lihat --help)" >&2; exit 1 ;;
  esac
done

c_blue=$'\e[1;34m'; c_green=$'\e[1;32m'; c_yellow=$'\e[1;33m'; c_off=$'\e[0m'
step() { echo; echo "${c_blue}==>${c_off} $*"; }
ok()   { echo "    ${c_green}✓${c_off} $*"; }
warn() { echo "    ${c_yellow}!${c_off} $*" >&2; }
die()  { echo "Gagal: $*" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || die "jalankan sebagai user biasa (bukan root); sudo dipakai bila perlu."
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
[ -f package.json ] && [ -f install.sh ] || die "jalankan dari repo ITinv (scripts/dev-setup.sh)."
[[ "$DB" =~ ^[a-z_][a-z0-9_]*$ ]] || die "nama database tidak valid: $DB"
[[ "$PORT" =~ ^[0-9]+$ ]] || die "port tidak valid: $PORT"
sudo -v || die "butuh sudo."

# ------------------------------------------------------------------ 1. paket sistem
step "Paket sistem"
NODE_MAJOR=$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || true)
if [ "${NODE_MAJOR:-0}" -ge 24 ] && command -v psql >/dev/null && command -v pg_dump >/dev/null \
  && systemctl is-active --quiet postgresql 2>/dev/null; then
  ok "Node $(node -v), PostgreSQL sudah ada"
else
  sudo bash install.sh --deps-only
  ok "paket sistem terpasang"
fi

# ------------------------------------------------------------------ 2. database dev
step "Database dev ($DB)"
psql_su() { sudo -u postgres psql -qtAX "$@"; }
ENV_PASS=$(sed -n "s#^DATABASE_URL=postgres://[^:]*:\([^@]*\)@.*#\1#p" .env.local 2>/dev/null | tail -1 || true)
if [ "$(psql_su -c "SELECT 1 FROM pg_roles WHERE rolname = '$DB'")" = 1 ]; then
  [ -n "$ENV_PASS" ] || die "user PostgreSQL $DB sudah ada tetapi .env.local tidak ada. Hapus usernya dulu atau pakai --db lain."
  ok "user $DB sudah ada"
  PASS=$ENV_PASS
else
  PASS=${ENV_PASS:-$(openssl rand -hex 16)}
  psql_su -c "CREATE USER $DB PASSWORD '$PASS'"
  ok "user $DB dibuat"
fi
if [ "$(psql_su -c "SELECT 1 FROM pg_database WHERE datname = '$DB'")" = 1 ]; then
  ok "database $DB sudah ada"
else
  psql_su -c "CREATE DATABASE $DB OWNER $DB"
  ok "database $DB dibuat"
fi
psql_su -d "$DB" -c "CREATE EXTENSION IF NOT EXISTS citext"
ok "ekstensi citext"

# ------------------------------------------------------------------ 3. .env.local
step ".env.local"
SETUP_TOKEN=""
if [ -f .env.local ]; then
  ok "sudah ada, tidak diubah"
else
  SETUP_TOKEN=DEV-$(openssl rand -hex 4 | tr 'a-f' 'A-F')
  umask 077
  cat > .env.local <<EOF
# Development ITinv (dibuat scripts/dev-setup.sh). Tidak di-commit (.gitignore).
DATABASE_URL=postgres://$DB:$PASS@127.0.0.1:5432/$DB
APP_URL=http://localhost:$PORT
AUTH_SECRET=$(openssl rand -hex 32)
SETUP_TOKEN=$SETUP_TOKEN
TZ=Asia/Jakarta
BACKUP_DIR=$ROOT/storage/backups
SSL_DIR=$ROOT/storage/ssl
EOF
  umask 022
  ok "dibuat (database $DB, port $PORT)"
fi
mkdir -p storage/backups storage/ssl/ssl-request

# ------------------------------------------------------------------ 4. git
step "Git"
if [ -z "$(git config --local user.email || true)" ]; then
  git config --local user.name ijoo
  git config --local user.email 1218068+ijoo@users.noreply.github.com
  ok "identitas commit: ijoo (noreply GitHub)"
else
  ok "identitas commit: $(git config --local user.name) <$(git config --local user.email)>"
fi
if git remote get-url origin 2>/dev/null | grep -q '^https://github.com/'; then
  git remote set-url origin git@github.com:ijoo/ITinv.git
  ok "remote origin → git@github.com:ijoo/ITinv.git (push lewat SSH)"
fi
GH=$(ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -T git@github.com 2>&1 || true)
if [[ "$GH" == *"successfully authenticated"* ]]; then
  ok "akses push GitHub OK"
else
  warn "belum bisa push ke GitHub: buat kunci (ssh-keygen -t ed25519), lalu tambahkan isi ~/.ssh/id_ed25519.pub"
  warn "di GitHub > Settings > SSH and GPG keys. Cek: ssh -T git@github.com"
fi

# ------------------------------------------------------------------ 5. npm
step "Dependensi, migrasi, build"
npm ci --no-audit --no-fund --loglevel=error
ok "npm ci"
npm run -s migrate
ok "migrasi database"
if [ "$BUILD" = 1 ]; then
  npm run -s build >/tmp/itinv-dev-build.log 2>&1 || { tail -30 /tmp/itinv-dev-build.log >&2; die "build gagal (log: /tmp/itinv-dev-build.log)"; }
  ok "build"
fi

if [ "$PW" = 1 ]; then
  step "Playwright (uji tampilan)"
  mkdir -p ~/itinv-pw && (cd ~/itinv-pw && { [ -f package.json ] || npm init -y >/dev/null; } && npm i -s playwright && npx -y playwright install --with-deps chromium >/dev/null)
  ok "playwright di ~/itinv-pw (import { chromium } from 'playwright' dari skrip di folder itu)"
fi

# ------------------------------------------------------------------ selesai
SETUP_DONE=$(psql_su -d "$DB" -c "SELECT value FROM settings WHERE key = 'setup_done'" 2>/dev/null || true)
echo
echo "${c_green}Mesin development siap.${c_off}"
echo "  Jalankan  : cd $ROOT && (set -a; . ./.env.local; set +a; npx next start -p $PORT)"
echo "              (setelah ubah kode: npm run build dulu; atau mode dev: npm run dev -- -p $PORT)"
if [ "$SETUP_DONE" != 1 ]; then
  echo "  Setup     : http://localhost:$PORT/setup  token: $(sed -n 's/^SETUP_TOKEN=//p' .env.local)"
  echo "              (isi identitas + PIN dev; lalu isi data: Backup & Restore > unggah app.sqlite atau .dump)"
fi
echo "  Claude    : jalankan 'claude' dari $ROOT; CLAUDE.md dan docs/ARCHITECTURE.md terbaca otomatis."
echo "  Akses web dari laptop: ssh -L $PORT:127.0.0.1:$PORT user@vps, lalu buka http://localhost:$PORT"
