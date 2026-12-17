#!/usr/bin/env bash
# itinv-domain — pasang / ganti alamat ITinv (domain atau alamat IP) dan sertifikat SSL Let's Encrypt.
#
#   sudo itinv-domain it.sekolah.sch.id [EMAIL]            domain + SSL (DNS A record harus ke VPS ini)
#   sudo itinv-domain it.sekolah.sch.id [EMAIL] --with-ip  domain + IP publik VPS dalam satu sertifikat
#   sudo itinv-domain ip [EMAIL]                           IP publik VPS (dideteksi otomatis) + SSL
#   sudo itinv-domain 203.0.113.10 [EMAIL]                 IP tertentu + SSL
#   sudo itinv-domain HOST --no-ssl                        tanpa SSL (HTTP saja)
#   sudo itinv-domain --status                             lihat alamat & sertifikat sekarang
#   sudo itinv-domain --renew                              perpanjang bila perlu (dijalankan itinv-certbot.timer)
#
# Sertifikat untuk alamat IP dari Let's Encrypt hanya berlaku ±6 hari (profil "shortlived"); diperpanjang
# otomatis beberapa kali sehari oleh itinv-certbot.timer. Butuh Certbot >= 5.4 (dipasang otomatis).
# Gagal / hampir kedaluwarsa dicatat di Pengaturan > Log (sumber: SSL).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "jalankan sebagai root: sudo itinv-domain ..." >&2; exit 1; }
ENV_FILE=/etc/itinv/env
APP_DIR=/opt/itinv/app
SITE=/etc/nginx/sites-available/itinv.conf
ACME=/var/www/itinv-acme
CERT=itinv
LIVE=/etc/letsencrypt/live/$CERT
SELF=/usr/local/sbin/itinv-domain

envget() { sed -n "s/^$1=//p" "$ENV_FILE" 2>/dev/null | tail -1; }
PORT=$(envget PORT); PORT=${PORT:-3000}

# Catat ke Pengaturan > Log (diam saja bila aplikasi sedang mati).
applog() { # applog LEVEL PESAN [DETAIL]
  local key body
  key=$(printf '%s' itinv-cron | openssl dgst -sha256 -hmac "$(envget AUTH_SECRET)" -r | cut -d' ' -f1)
  body=$(python3 -c 'import json,sys; print(json.dumps({"level":sys.argv[1],"source":"ssl","message":sys.argv[2],"detail":sys.argv[3]}))' "$1" "$2" "${3:-}" 2>/dev/null) || return 0
  curl -sS -m 10 -o /dev/null -X POST -H "X-Cron-Key: $key" -H 'Content-Type: application/json' --data "$body" "http://127.0.0.1:$PORT/api/cron/log" 2>/dev/null || true
}
die() { echo "itinv-domain: $*" >&2; exit 1; }
usage() { sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }
cert_end() { openssl x509 -enddate -noout -in "$LIVE/cert.pem" 2>/dev/null | cut -d= -f2; }

is_ipv4() { [[ "$1" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] && [ "${BASH_REMATCH[1]}" -le 255 ] \
  && [ "${BASH_REMATCH[2]}" -le 255 ] && [ "${BASH_REMATCH[3]}" -le 255 ] && [ "${BASH_REMATCH[4]}" -le 255 ]; }
is_private() {
  case "$1" in
    10.*|127.*|0.*|169.254.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*) return 0 ;;
    100.6[4-9].*|100.[7-9][0-9].*|100.1[01][0-9].*|100.12[0-7].*) return 0 ;; # CGNAT
  esac
  return 1
}
# IP publik VPS: dari tabel routing; bila privat (VPS di belakang NAT), tanya layanan luar.
public_ip() {
  local ip
  ip=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<NF;i++) if ($i=="src") print $(i+1)}' | head -1)
  if [ -z "$ip" ] || is_private "$ip"; then ip=$(curl -fsS4 --max-time 5 https://api.ipify.org 2>/dev/null || true); fi
  is_ipv4 "$ip" && echo "$ip"
}

# ------------------------------------------------------------------ mode timer / hook / status
case "${1:-}" in
  --renew)
    command -v certbot >/dev/null || exit 0
    [ -d /etc/letsencrypt/renewal ] && [ -n "$(ls -A /etc/letsencrypt/renewal 2>/dev/null)" ] || exit 0
    if ! OUT=$(certbot renew -q --no-random-sleep-on-renew 2>&1); then
      applog error "Perpanjangan sertifikat SSL gagal" "$OUT"
      echo "$OUT" >&2
    fi
    if [ -f "$LIVE/cert.pem" ]; then
      if ! openssl x509 -checkend 0 -noout -in "$LIVE/cert.pem" >/dev/null; then
        applog error "Sertifikat SSL sudah kedaluwarsa ($(cert_end)); situs tampil tidak aman" "Cek: sudo itinv-domain --status"
      elif ! openssl x509 -checkend 86400 -noout -in "$LIVE/cert.pem" >/dev/null; then
        applog warning "Sertifikat SSL habis dalam kurang dari 24 jam ($(cert_end)) dan belum berhasil diperpanjang"
      fi
    fi
    exit 0 ;;
  --deployed) # deploy hook certbot: sertifikat baru / diperpanjang
    systemctl reload nginx
    applog info "Sertifikat SSL diperbarui, berlaku sampai $(cert_end)" "${RENEWED_DOMAINS:-}"
    exit 0 ;;
  --status)
    echo "APP_URL : $(envget APP_URL)"
    if [ -f "$LIVE/cert.pem" ]; then
      echo "Sertifikat: $(openssl x509 -noout -ext subjectAltName -in "$LIVE/cert.pem" 2>/dev/null | tail -n +2 | sed 's/^ *//')"
      echo "Berlaku s/d: $(cert_end)"
    else
      echo "Sertifikat: belum ada"
    fi
    command -v certbot >/dev/null && echo "Certbot : $(certbot --version 2>&1)"
    systemctl list-timers itinv-certbot.timer --no-pager 2>/dev/null | sed -n 2p
    exit 0 ;;
  -h|--help|"") usage 0 ;;
esac

# ------------------------------------------------------------------ pasang alamat
HOST="" EMAIL="" SSL=1 WITH_IP=0
for a in "$@"; do
  case "$a" in
    --no-ssl) SSL=0 ;;
    --with-ip) WITH_IP=1 ;;
    -*) usage 1 ;;
    *@*) EMAIL=$a ;;
    *) HOST=$(echo "$a" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#[/:].*$##') ;;
  esac
done
[ -n "$HOST" ] || usage 1
if [ "$HOST" = ip ]; then HOST=$(public_ip) || die "IP publik VPS tidak terdeteksi; sebutkan IP-nya: sudo itinv-domain 203.0.113.10"; fi

DOMAINS=() IPS=()
if is_ipv4 "$HOST"; then
  IPS+=("$HOST")
elif [[ "$HOST" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]]; then
  DOMAINS+=("$HOST")
  if [ "$WITH_IP" = 1 ]; then
    PIP=$(public_ip) || die "IP publik VPS tidak terdeteksi untuk --with-ip"
    IPS+=("$PIP")
  fi
else
  die "alamat tidak valid: $HOST (contoh: it.sekolah.sch.id atau 203.0.113.10)"
fi
if [ "$SSL" = 1 ]; then
  for ip in "${IPS[@]}"; do
    is_private "$ip" && die "$ip adalah IP privat; Let's Encrypt hanya untuk IP publik. Pakai IP publik atau --no-ssl."
  done
fi
NAMES="${DOMAINS[*]} ${IPS[*]}"; NAMES=$(echo $NAMES)

# Akses lewat IP: situs ini jadi default server (Host apa pun), situs bawaan nginx dilepas.
DEFAULT=""
if [ ${#IPS[@]} -gt 0 ]; then DEFAULT=" default_server"; rm -f /etc/nginx/sites-enabled/default; fi
NGV=$(nginx -v 2>&1 | grep -o '[0-9][0-9.]*' | head -1)
HTTP2=""
[ "$(printf '%s\n%s\n' 1.25.1 "$NGV" | sort -V | head -1)" = 1.25.1 ] && HTTP2="http2 on;"
render() { # render TEMPLATE
  sed -e "s#@SERVER_NAME@#$NAMES#g" -e "s#@PORT@#$PORT#g" -e "s#@DEFAULT@#$DEFAULT#g" -e "s#@HTTP2@#$HTTP2#g" \
    "$APP_DIR/deploy/$1" > "$SITE"
  ln -sf "$SITE" /etc/nginx/sites-enabled/itinv.conf
}
reload_nginx() { nginx -t 2>/dev/null || { nginx -t; return 1; }; systemctl reload nginx; }

install -d -m 0755 "$ACME" /var/www/itinv
# Konfigurasi HTTPS yang sudah ada untuk nama yang sama tetap dipakai selama meminta sertifikat (tanpa jeda HTTP).
if ! { grep -q "live/$CERT/" "$SITE" 2>/dev/null && grep -q "server_name $NAMES;" "$SITE"; }; then
  render nginx.conf
  reload_nginx || die "konfigurasi nginx tidak valid"
fi

SCHEME=http
if [ "$SSL" = 1 ]; then
  bash "$APP_DIR/deploy/certbot-install.sh" || die "Certbot terbaru gagal dipasang"
  ARGS=(certonly --webroot -w "$ACME" --cert-name "$CERT" --non-interactive --agree-tos --keep-until-expiring
    --deploy-hook "$SELF --deployed")
  for d in "${DOMAINS[@]}"; do ARGS+=(-d "$d"); done
  for ip in "${IPS[@]}"; do ARGS+=(--ip-address "$ip"); done
  # Sertifikat IP hanya tersedia di profil "shortlived" (±6 hari).
  [ ${#IPS[@]} -gt 0 ] && ARGS+=(--preferred-profile shortlived)
  if [ -n "$EMAIL" ]; then ARGS+=(-m "$EMAIL"); else ARGS+=(--register-unsafely-without-email); fi
  echo "Meminta sertifikat Let's Encrypt untuk: $NAMES"
  LOG=$(mktemp)
  if certbot "${ARGS[@]}" 2>&1 | tee "$LOG"; then # pipefail: status certbot
    render nginx-ssl.conf
    if reload_nginx; then
      SCHEME=https
    else
      render nginx.conf; reload_nginx || true
      echo "Konfigurasi HTTPS tidak valid; situs tetap HTTP." >&2
    fi
  else
    if [ ${#DOMAINS[@]} -gt 0 ]; then HINT="Pastikan DNS $HOST mengarah ke VPS ini dan port 80 terbuka"; else HINT="Pastikan $HOST adalah IP publik VPS ini dan port 80 terbuka"; fi
    echo "Sertifikat gagal. $HINT, lalu ulangi. Situs tetap HTTP." >&2
    applog error "Sertifikat SSL gagal dibuat untuk $NAMES" "$(tail -n 30 "$LOG")"
    # Sertifikat lama untuk nama lain jangan dipakai lagi.
    grep -q "live/$CERT/" "$SITE" && { render nginx.conf; reload_nginx || true; }
  fi
  rm -f "$LOG"
else
  render nginx.conf
  reload_nginx || die "konfigurasi nginx tidak valid"
fi

sed -i "s#^APP_URL=.*#APP_URL=$SCHEME://$HOST#" "$ENV_FILE"
systemctl restart itinv
for _ in $(seq 1 30); do curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 1; done
if [ "$SCHEME" = https ]; then
  applog info "Alamat ITinv: https://$HOST (SSL untuk $NAMES, berlaku sampai $(cert_end))"
  echo "Sertifikat berlaku sampai $(cert_end); diperpanjang otomatis (itinv-certbot.timer)."
  [ ${#IPS[@]} -gt 0 ] && echo "Catatan: sertifikat untuk IP hanya berlaku ±6 hari dan diperpanjang otomatis beberapa kali sehari."
fi
echo "Alamat ITinv sekarang: $SCHEME://$HOST"
if [ ${#DOMAINS[@]} -gt 0 ]; then
  echo "Bila memakai login Google, perbarui Authorized redirect URI menjadi: $SCHEME://$HOST/auth/callback"
else
  echo "Catatan: login Google butuh domain (Google tidak menerima alamat IP sebagai redirect URI); login PIN tetap bisa."
fi
