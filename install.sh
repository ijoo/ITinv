#!/usr/bin/env bash
# ITinv — installer untuk VPS baru (Debian 12/13, Ubuntu 22.04/24.04).
#
# Memasang semua yang dibutuhkan (nginx, PostgreSQL, Node.js LTS, Certbot terbaru, firewall), menyiapkan database,
# membangun aplikasi, menjalankannya sebagai service systemd, dan backup harian. Situs berjalan lewat HTTP;
# SSL (Let's Encrypt, domain atau IP) diaktifkan manual sesudahnya: Pengaturan > Identitas & SSL, atau itinv-domain.
# Aman dijalankan ulang: setiap langkah dicek dulu sebelum dipasang.
#
# Pakai:
#   curl -fsSL https://raw.githubusercontent.com/ijoo/ITinv/main/install.sh | sudo bash -s -- --repo https://github.com/ijoo/ITinv.git --domain it.sekolah.sch.id
#   sudo bash install.sh                       # dari folder hasil clone (kode diambil dari folder ini)
#
# Opsi:
#   --domain NAMA      domain situs (DNS A record mengarah ke VPS ini). Kosong = pakai IP VPS.
#   --ssl              langsung pasang SSL Let's Encrypt saat instalasi (bawaan: tidak; SSL diaktifkan manual
#                      lewat Pengaturan > Identitas & SSL atau: sudo itinv-domain DOMAIN|ip).
#   --email EMAIL      email akun Let's Encrypt untuk --ssl (opsional).
#   --proxy            HTTPS diurus reverse proxy lain (aaPanel, Cloudflare, Nginx Proxy Manager) yang meneruskan
#                      --domain ke server ini; tanpa sertifikat di server ini. Butuh --domain.
#   --repo URL         alamat git repo ITinv (bila tidak dijalankan dari folder clone).
#   --branch NAMA      branch git (bawaan: main).
#   --source FOLDER    salin kode dari folder lokal, bukan git clone.
#   --no-firewall      jangan ubah firewall (ufw).
#   --timezone ZONA    zona waktu aplikasi (bawaan: Asia/Jakarta).
#   --port PORT        port internal aplikasi (bawaan: 3000).
#   --restore FILE     pulihkan data dari file backup .dump (pindah / install ulang VPS); setup awal dilewati.
#   --deps-only        hanya pasang paket sistem (untuk mesin development).
#   -y, --yes          jangan bertanya; pakai nilai bawaan untuk yang tidak diisi.
set -euo pipefail

APP_NAME=itinv
APP_USER=itinv
APP_HOME=/opt/itinv
APP_DIR=$APP_HOME/app
ENV_DIR=/etc/itinv
ENV_FILE=$ENV_DIR/env
BACKUP_DIR=/var/backups/itinv
NODE_MAJOR=${NODE_MAJOR:-24}

DOMAIN=""
EMAIL=""
REPO=""
BRANCH=main
SOURCE=""
SSL=0
FIREWALL=1
TIMEZONE=Asia/Jakarta
PORT=3000
DEPS_ONLY=0
ASSUME_YES=0
RESTORE=""
PROXY=0

c_blue=$'\e[1;34m'; c_green=$'\e[1;32m'; c_yellow=$'\e[1;33m'; c_red=$'\e[1;31m'; c_off=$'\e[0m'
step() { echo; echo "${c_blue}==>${c_off} $*"; }
ok()   { echo "    ${c_green}✓${c_off} $*"; }
warn() { echo "    ${c_yellow}!${c_off} $*" >&2; }
die()  { echo "${c_red}Gagal:${c_off} $*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN=${2:-}; shift 2 ;;
    --email) EMAIL=${2:-}; shift 2 ;;
    --repo) REPO=${2:-}; shift 2 ;;
    --branch) BRANCH=${2:-}; shift 2 ;;
    --source) SOURCE=${2:-}; shift 2 ;;
    --ssl) SSL=1; shift ;;
    --no-ssl) SSL=0; shift ;; # bawaan sejak 2.7.0, tetap diterima
    --proxy) PROXY=1; shift ;;
    --no-firewall) FIREWALL=0; shift ;;
    --timezone) TIMEZONE=${2:-}; shift 2 ;;
    --port) PORT=${2:-}; shift 2 ;;
    --restore) RESTORE=${2:-}; shift 2 ;;
    --deps-only) DEPS_ONLY=1; shift ;;
    -y|--yes) ASSUME_YES=1; shift ;;
    -h|--help) sed -n '2,27p' "$0" 2>/dev/null || true; exit 0 ;;
    *) die "opsi tidak dikenal: $1 (lihat --help)" ;;
  esac
done

# Bertanya hanya bila ada terminal (curl | bash tetap bisa bertanya lewat /dev/tty).
ask() { # ask VAR "Pertanyaan" "bawaan"
  local __var=$1 __q=$2 __def=${3:-} __ans=""
  if [ "$ASSUME_YES" = 1 ] || ! { : </dev/tty; } 2>/dev/null; then
    printf -v "$__var" '%s' "$__def"; return
  fi
  read -r -p "$__q${__def:+ [$__def]}: " __ans </dev/tty || true
  printf -v "$__var" '%s' "${__ans:-$__def}"
}

# ------------------------------------------------------------------ pemeriksaan awal
[ "$(id -u)" -eq 0 ] || die "jalankan sebagai root: sudo bash install.sh"
[ -r /etc/os-release ] || die "sistem operasi tidak dikenali"
. /etc/os-release
case "${ID:-}:${VERSION_ID:-}" in
  debian:12|debian:13|ubuntu:22.04|ubuntu:24.04) ;;
  debian:*|ubuntu:*) warn "versi $PRETTY_NAME belum diuji; tetap dilanjutkan." ;;
  *) die "hanya mendukung Debian / Ubuntu (terdeteksi: ${PRETTY_NAME:-?})" ;;
esac
case "$(uname -m)" in x86_64|aarch64) ;; *) die "arsitektur $(uname -m) tidak didukung" ;; esac
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
[ "$MEM_MB" -ge 900 ] || warn "RAM ${MEM_MB} MB. Build aplikasi butuh ±1 GB; swap 2 GB akan dibuat bila belum ada."

if [ -n "$RESTORE" ]; then
  [ -f "$RESTORE" ] || die "file backup tidak ada: $RESTORE"
  RESTORE=$(cd "$(dirname "$RESTORE")" && pwd)/$(basename "$RESTORE")
  head -c 5 "$RESTORE" | grep -q '^PGDMP' || die "$RESTORE bukan file backup ITinv (.dump)"
fi

# Folder kode: --source, folder tempat skrip ini berada (hasil clone), atau --repo. Install ulang tanpa
# keduanya memakai sumber yang tercatat di /etc/itinv/deploy.
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
fi
if [ "$DEPS_ONLY" = 0 ] && [ -z "$SOURCE" ] && [ -z "$REPO" ]; then
  if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/package.json" ] && [[ "$SCRIPT_DIR" != "$APP_HOME"/* ]]; then
    if [ -d "$SCRIPT_DIR/.git" ]; then
      REPO=$(git -C "$SCRIPT_DIR" config --get remote.origin.url 2>/dev/null || true)
      BRANCH=$(git -C "$SCRIPT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "$BRANCH")
    fi
    # git@github.com:org/repo.git → https (user itinv tidak punya SSH key; repo publik bisa diambil lewat https).
    REPO=$(echo "$REPO" | sed -E 's#^git@github\.com:#https://github.com/#')
    [ -n "$REPO" ] || SOURCE=$SCRIPT_DIR
  elif [ ! -f /etc/itinv/deploy ]; then
    die "sebutkan --repo URL (git) atau --source FOLDER"
  fi
fi

if [ "$DEPS_ONLY" = 0 ]; then
  [ -n "$DOMAIN" ] || ask DOMAIN "Domain situs (kosongkan untuk memakai IP VPS)" ""
  DOMAIN=$(echo "$DOMAIN" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##')
  if [ -n "$DOMAIN" ] && ! [[ "$DOMAIN" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]]; then die "domain tidak valid: $DOMAIN"; fi
  if [ "$PROXY" = 1 ] && [ -z "$DOMAIN" ]; then die "--proxy butuh --domain (domain yang diteruskan reverse proxy ke server ini)"; fi
  if [ "$PROXY" = 1 ]; then SSL=0; fi
  if [ "$SSL" = 1 ] && [ -z "$EMAIL" ]; then
    ask EMAIL "Email untuk Let's Encrypt (boleh kosong)" ""
  fi
fi

# ------------------------------------------------------------------ paket sistem
export DEBIAN_FRONTEND=noninteractive
step "Memasang paket sistem"
apt-get update -qq
# postgresql-common dulu: skrip debconf paket postgresql memanggil pg_lsclusters, yang baru ada setelah
# postgresql-common terpasang (tanpa ini muncul "pg_lsclusters: not found" di VPS baru; tidak berbahaya).
apt-get install -y -qq postgresql-common >/dev/null
apt-get install -y -qq ca-certificates curl gnupg git rsync nginx postgresql postgresql-contrib \
  ufw python3-venv openssl >/dev/null
ok "nginx, PostgreSQL $(psql --version | awk '{print $3}'), git"
# Certbot dari apt terlalu lama untuk sertifikat alamat IP (butuh >= 5.4): pasang versi terbaru lewat pip
# (/opt/certbot). Dijalankan lagi di setiap itinv-update (deploy/post-update.sh) agar tetap terbaru.
if [ "$DEPS_ONLY" = 0 ] || [ "$SSL" = 1 ]; then
  CERTBOT_SH=""
  for f in "${SCRIPT_DIR:+$SCRIPT_DIR/deploy/certbot-install.sh}" "$APP_DIR/deploy/certbot-install.sh"; do
    [ -n "$f" ] && [ -f "$f" ] && { CERTBOT_SH=$f; break; }
  done
  if [ -n "$CERTBOT_SH" ]; then
    bash "$CERTBOT_SH" --upgrade || warn "certbot terbaru gagal dipasang; dicoba lagi saat memasang SSL"
  fi
fi

node_major() { command -v node >/dev/null && node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if [ "$(node_major)" -lt "$NODE_MAJOR" ]; then
  step "Memasang Node.js $NODE_MAJOR LTS (NodeSource)"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 600\n' > /etc/apt/preferences.d/nodesource
  apt-get update -qq
  apt-get install -y -qq nodejs >/dev/null
fi
ok "Node.js $(node -v), npm $(npm -v)"
systemctl enable --now postgresql nginx >/dev/null 2>&1
ok "PostgreSQL dan nginx berjalan"

if [ "$DEPS_ONLY" = 1 ]; then
  echo; echo "${c_green}Paket sistem terpasang.${c_off}"; exit 0
fi

# Swap untuk VPS kecil: next build bisa kehabisan memori di bawah 2 GB RAM.
if [ "$MEM_MB" -lt 2000 ] && ! swapon --show | grep -q .; then
  step "Membuat swap 2 GB (RAM ${MEM_MB} MB)"
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ok "swap aktif"
fi

# ------------------------------------------------------------------ pengguna sistem
step "Menyiapkan pengguna sistem"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_HOME" --create-home --shell /usr/sbin/nologin "$APP_USER"
install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$APP_HOME"
as_app() { runuser -u "$APP_USER" -- env HOME="$APP_HOME" "$@"; }
ok "pengguna $APP_USER, folder $APP_HOME"

# ------------------------------------------------------------------ database
step "Menyiapkan database PostgreSQL"
install -d -m 0750 -o root -g "$APP_USER" "$ENV_DIR"
envget() { [ -f "$ENV_FILE" ] && sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 || true; }
DB_PASS=$(envget DB_PASSWORD)
[ -n "$DB_PASS" ] || DB_PASS=$(openssl rand -hex 24)
psql_admin() { runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtAX "$@"; }
if [ "$(psql_admin -c "SELECT 1 FROM pg_roles WHERE rolname = '$APP_USER'")" != 1 ]; then
  psql_admin -c "CREATE ROLE $APP_USER LOGIN PASSWORD '$DB_PASS'"
else
  psql_admin -c "ALTER ROLE $APP_USER LOGIN PASSWORD '$DB_PASS'"
fi
if [ "$(psql_admin -c "SELECT 1 FROM pg_database WHERE datname = '$APP_NAME'")" != 1 ]; then
  psql_admin -c "CREATE DATABASE $APP_NAME OWNER $APP_USER ENCODING 'UTF8' TEMPLATE template0"
fi
psql_admin -d "$APP_NAME" -c "CREATE EXTENSION IF NOT EXISTS citext"
ok "database $APP_NAME milik $APP_USER"

# ------------------------------------------------------------------ konfigurasi
step "Menulis konfigurasi $ENV_FILE"
if [ -z "$DOMAIN" ]; then
  HOST=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<NF;i++) if ($i=="src") print $(i+1)}' | head -1)
  HOST=${HOST:-$(hostname -I | awk '{print $1}')}
  # VPS di belakang NAT: IP di tabel routing privat, pakai IP publiknya untuk alamat situs.
  case "$HOST" in
    10.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*|100.6[4-9].*|100.[7-9][0-9].*|100.1[01][0-9].*|100.12[0-7].*)
      PUB=$(curl -fsS4 --max-time 5 https://api.ipify.org 2>/dev/null || true)
      [[ "$PUB" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] && HOST=$PUB ;;
  esac
else
  HOST=$DOMAIN
fi
AUTH_SECRET=$(envget AUTH_SECRET); [ -n "$AUTH_SECRET" ] || AUTH_SECRET=$(openssl rand -hex 32)
SETUP_TOKEN=$(envget SETUP_TOKEN); [ -n "$SETUP_TOKEN" ] || SETUP_TOKEN=$(openssl rand -hex 4 | tr 'a-f' 'A-F')-$(openssl rand -hex 4 | tr 'a-f' 'A-F')
SCHEME=http
# Install ulang: alamat HTTPS yang sudah jalan (diaktifkan manual sebelumnya) dipertahankan.
OLD_URL=$(envget APP_URL)
SSL_MODE=$(envget SSL_MODE)
if [[ "$OLD_URL" == https://* ]] && { [ -f /etc/letsencrypt/live/itinv/fullchain.pem ] || [ "$SSL_MODE" = proxy ]; }; then
  SCHEME=https; [ -n "$DOMAIN" ] || HOST=${OLD_URL#https://}
else
  SSL_MODE=""
fi
write_env() {
  umask 027
  cat > "$ENV_FILE" <<EOF
# ITinv — dibuat oleh install.sh. Ubah lalu: sudo systemctl restart itinv
NODE_ENV=production
PORT=$PORT
HOSTNAME=127.0.0.1
TZ=$TIMEZONE
APP_URL=$SCHEME://$HOST
DB_PASSWORD=$DB_PASS
DATABASE_URL=postgres://$APP_USER:$DB_PASS@127.0.0.1:5432/$APP_NAME
AUTH_SECRET=$AUTH_SECRET
SETUP_TOKEN=$SETUP_TOKEN
BACKUP_DIR=$BACKUP_DIR
NEXT_TELEMETRY_DISABLED=1
${SSL_MODE:+SSL_MODE=$SSL_MODE}
EOF
  chown root:"$APP_USER" "$ENV_FILE"; chmod 0640 "$ENV_FILE"
}
write_env
ok "APP_URL=$SCHEME://$HOST"

# ------------------------------------------------------------------ build (lewat update.sh: folder rilis + symlink app)
install -d -m 0750 -o "$APP_USER" -g "$APP_USER" "$BACKUP_DIR"
UPDATE_ARGS=(--install)
if [ -n "$SOURCE" ]; then
  SOURCE=$(cd "$SOURCE" && pwd)
  UPDATER=$SOURCE/update.sh
  UPDATE_ARGS+=(--source "$SOURCE")
elif [ -n "$REPO" ]; then
  step "Mengambil kode dari $REPO ($BRANCH)"
  if [ ! -d "$APP_HOME/repo/.git" ]; then
    as_app git clone --quiet --branch "$BRANCH" "$REPO" "$APP_HOME/repo"
  else
    as_app git -C "$APP_HOME/repo" fetch --quiet --tags origin
    as_app git -C "$APP_HOME/repo" checkout --quiet --detach "origin/$BRANCH"
  fi
  ok "repo di $APP_HOME/repo"
  UPDATER=$APP_HOME/repo/update.sh
  UPDATE_ARGS+=(--repo "$REPO" --branch "$BRANCH")
else
  UPDATER=/usr/local/sbin/itinv-update   # install ulang tanpa sumber baru: pakai pengaturan sebelumnya
fi
[ -f "$UPDATER" ] || die "update.sh tidak ditemukan ($UPDATER)"
bash "$UPDATER" "${UPDATE_ARGS[@]}" || die "build gagal. Lihat pesan di atas, perbaiki, lalu jalankan installer lagi."

# ------------------------------------------------------------------ systemd
step "Menyalakan service"
systemctl daemon-reload
systemctl enable itinv itinv-backup.timer >/dev/null 2>&1
systemctl restart itinv
systemctl start itinv-backup.timer
ok "service itinv aktif, backup harian 23.00 ($BACKUP_DIR)"

# ------------------------------------------------------------------ nginx
step "Mengatur nginx"
NGINX_SITE=/etc/nginx/sites-available/itinv.conf
if [ -f "$NGINX_SITE" ] && grep -q 'ssl_certificate' "$NGINX_SITE" && [ "$SCHEME" = https ]; then
  ok "konfigurasi nginx dengan SSL sudah ada, tidak ditimpa"
else
  NGINX_DEFAULT=""; [ -n "$DOMAIN" ] || NGINX_DEFAULT=" default_server"
  install -d -m 0755 /var/www/itinv-acme
  sed -e "s#@SERVER_NAME@#${DOMAIN:-_}#g" -e "s#@PORT@#$PORT#g" -e "s#@DEFAULT@#$NGINX_DEFAULT#g" -e "s#@REALIP@##g" \
    "$APP_DIR/deploy/nginx.conf" > "$NGINX_SITE"
  ln -sf "$NGINX_SITE" /etc/nginx/sites-enabled/itinv.conf
  if [ -z "$DOMAIN" ]; then rm -f /etc/nginx/sites-enabled/default; fi
fi
nginx -t 2>/dev/null || { nginx -t; die "konfigurasi nginx tidak valid"; }
systemctl reload nginx
ok "nginx → 127.0.0.1:$PORT"

# ------------------------------------------------------------------ firewall
if [ "$FIREWALL" = 1 ]; then
  step "Mengatur firewall (ufw)"
  SSH_PORTS=$(ss -Hltnp 2>/dev/null | awk '/sshd/ {n=split($4,a,":"); print a[n]}' | sort -u)
  for p in ${SSH_PORTS:-22}; do ufw allow "$p/tcp" >/dev/null; done
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  ok "terbuka: SSH (${SSH_PORTS:-22}), 80, 443"
fi

# ------------------------------------------------------------------ SSL
# Install ulang di belakang reverse proxy: pasang lagi pengaturan proxy (nginx baru saja ditimpa).
if [ "$PROXY" = 0 ] && [ "${SSL_MODE:-}" = proxy ]; then PROXY=1; DOMAIN=${DOMAIN:-$HOST}; fi
if [ "$PROXY" = 1 ]; then
  step "Mengatur alamat di belakang reverse proxy: https://$DOMAIN"
  if /usr/local/sbin/itinv-domain "$DOMAIN" --proxy >/tmp/itinv-domain.log 2>&1; then
    SCHEME=https; HOST=$DOMAIN
    ok "alamat aplikasi https://$DOMAIN; arahkan reverse proxy ke http://<IP server ini>"
  else
    warn "gagal (lihat /tmp/itinv-domain.log). Ulangi: sudo itinv-domain $DOMAIN --proxy"
  fi
elif [ "$SSL" = 1 ]; then
  step "Memasang sertifikat SSL Let's Encrypt untuk ${DOMAIN:-IP publik VPS}"
  if [ -n "$DOMAIN" ]; then
    PUBLIC_IP=$(curl -fsS4 --max-time 5 https://api.ipify.org 2>/dev/null || true)
    DNS_IP=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1 {print $1}')
    if [ -n "$PUBLIC_IP" ] && [ -n "$DNS_IP" ] && [ "$PUBLIC_IP" != "$DNS_IP" ]; then
      warn "DNS $DOMAIN mengarah ke $DNS_IP, sedangkan IP VPS ini $PUBLIC_IP (abaikan bila memakai proxy Cloudflare)."
    fi
  fi
  /usr/local/sbin/itinv-domain "${DOMAIN:-ip}" ${EMAIL:+"$EMAIL"} >/tmp/itinv-certbot.log 2>&1 || true
  NEW_URL=$(envget APP_URL)
  if [[ "$NEW_URL" == https://* ]]; then
    SCHEME=https; HOST=${NEW_URL#https://}
    if [ -n "$DOMAIN" ]; then ok "HTTPS aktif, diperpanjang otomatis (itinv-certbot.timer)"
    else ok "HTTPS aktif untuk IP $HOST (sertifikat ±6 hari, diperpanjang otomatis tiap 6 jam lewat itinv-certbot.timer)"; fi
  else
    warn "sertifikat gagal dipasang (lihat /tmp/itinv-certbot.log). Situs tetap jalan lewat HTTP."
    warn "Setelah ${DOMAIN:+DNS }benar, ulangi: sudo itinv-domain ${DOMAIN:-ip}${EMAIL:+ $EMAIL}"
  fi
fi

# ------------------------------------------------------------------ restore data
if [ -n "$RESTORE" ]; then
  step "Memulihkan data dari $RESTORE"
  /usr/local/sbin/itinv-restore "$RESTORE" -y >/tmp/itinv-restore.log 2>&1 \
    || { cat /tmp/itinv-restore.log >&2; die "restore gagal (log: /tmp/itinv-restore.log). Aplikasi terpasang dengan database kosong; ulangi: sudo itinv-restore $RESTORE"; }
  ok "data dipulihkan (PIN admin, pengguna, barang, dan pengaturan sama seperti di server lama)"
fi

# ------------------------------------------------------------------ cek akhir
step "Memeriksa aplikasi"
for _ in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 || die "aplikasi tidak merespons. Cek: journalctl -u itinv -n 50"
ok "aplikasi merespons"

URL="$SCHEME://$HOST"
SETUP_DONE=$(runuser -u postgres -- psql -qtAX -d "$APP_NAME" -c "SELECT value FROM settings WHERE key = 'setup_done'" 2>/dev/null || true)
echo
echo "${c_green}ITinv terpasang.${c_off}"
echo "  Alamat      : $URL"
if [ "$SETUP_DONE" != 1 ]; then
  echo "  Setup awal  : $URL/setup"
  echo "  Token setup : ${c_yellow}$SETUP_TOKEN${c_off}  (diminta di halaman setup; tersimpan di $ENV_FILE)"
fi
echo "  Perbarui    : sudo itinv-update"
echo "  Backup      : sudo itinv-backup   (otomatis tiap hari 23.00, $BACKUP_DIR); pulihkan: sudo itinv-restore FILE"
if [ "$SCHEME" = https ]; then
  echo "  SSL         : aktif (diperpanjang otomatis); atur di Pengaturan > Identitas & SSL"
else
  echo "  SSL         : ${c_yellow}belum aktif${c_off}. Aktifkan setelah setup: Pengaturan > Identitas & SSL (login PIN),"
  echo "                atau: sudo itinv-domain ${DOMAIN:-ip}   (cek: sudo itinv-domain --status)"
fi
echo "  Lupa PIN    : sudo itinv-reset-pin"
echo "  Log         : journalctl -u itinv -f"
