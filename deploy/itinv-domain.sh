#!/usr/bin/env bash
# itinv-domain — pasang / ganti alamat ITinv (domain atau alamat IP) dan sertifikat SSL Let's Encrypt.
#
#   sudo itinv-domain it.sekolah.sch.id [EMAIL]            domain + SSL (DNS A record harus ke VPS ini)
#   sudo itinv-domain it.sekolah.sch.id [EMAIL] --with-ip  domain + IP publik VPS dalam satu sertifikat
#   sudo itinv-domain ip [EMAIL]                           IP publik VPS (dideteksi otomatis) + SSL
#   sudo itinv-domain 203.0.113.10 [EMAIL]                 IP tertentu + SSL
#   sudo itinv-domain HOST --no-ssl                        tanpa SSL (HTTP saja)
#   sudo itinv-domain it.sekolah.sch.id --proxy            HTTPS diurus reverse proxy lain (aaPanel, Cloudflare,
#                                                          Nginx Proxy Manager): tanpa sertifikat di server ini,
#                                                          alamat aplikasi https://DOMAIN, IP asli dari X-Forwarded-For
#   sudo itinv-domain --status                             lihat alamat & sertifikat sekarang
#   sudo itinv-domain --renew                              perpanjang bila perlu (dijalankan itinv-certbot.timer)
#   sudo itinv-domain --auto-renew on|off                  nyalakan / matikan perpanjangan otomatis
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
# Permintaan dari halaman Pengaturan > Identitas & SSL: aplikasi (user itinv) menulis REQ_DIR/request.json,
# itinv-ssl.path menjalankan "itinv-domain --apply-request" sebagai root, hasilnya ke STATUS (dibaca aplikasi).
REQ_DIR=/var/lib/itinv/ssl-request
STATUS=/var/lib/itinv/ssl-status.json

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
usage() { sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }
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
    command -v certbot >/dev/null || { echo "certbot belum terpasang"; exit 0; }
    [ -d /etc/letsencrypt/renewal ] && [ -n "$(ls -A /etc/letsencrypt/renewal 2>/dev/null)" ] || { echo "Belum ada sertifikat."; exit 0; }
    RC=0
    if ! OUT=$(certbot renew --no-random-sleep-on-renew 2>&1); then
      applog error "Perpanjangan sertifikat SSL gagal" "$OUT"
      RC=1
    fi
    echo "$OUT"
    if [ -f "$LIVE/cert.pem" ]; then
      if ! openssl x509 -checkend 0 -noout -in "$LIVE/cert.pem" >/dev/null; then
        applog error "Sertifikat SSL sudah kedaluwarsa ($(cert_end)); situs tampil tidak aman" "Cek: sudo itinv-domain --status"
      elif ! openssl x509 -checkend 86400 -noout -in "$LIVE/cert.pem" >/dev/null; then
        applog warning "Sertifikat SSL habis dalam kurang dari 24 jam ($(cert_end)) dan belum berhasil diperpanjang"
      fi
      echo "Sertifikat berlaku sampai $(cert_end)."
    fi
    exit $RC ;;
  --auto-renew)
    case "${2:-}" in
      on) systemctl enable --now itinv-certbot.timer >/dev/null 2>&1
          applog info "Perpanjangan otomatis SSL dinyalakan"; echo "Perpanjangan otomatis: aktif (tiap 6 jam)." ;;
      off) systemctl disable --now itinv-certbot.timer >/dev/null 2>&1
          applog warning "Perpanjangan otomatis SSL dimatikan" "Sertifikat tidak diperpanjang sendiri; sertifikat IP habis dalam ±6 hari."
          echo "Perpanjangan otomatis: mati." ;;
      *) usage 1 ;;
    esac
    exit 0 ;;
  --apply-request)
    REQ=$REQ_DIR/request.json
    { [ -f "$REQ" ] && [ ! -L "$REQ" ]; } || exit 0
    RAW=$(head -c 4096 "$REQ" 2>/dev/null || true); rm -f "$REQ"
    # Validasi ulang di sisi root (jangan percaya isi dari aplikasi): aksi, alamat, email.
    mapfile -t P < <(python3 -c '
import json, re, sys
try:
    r = json.loads(sys.stdin.read())
    assert isinstance(r, dict)
except Exception:
    print("invalid"); print(""); print("Permintaan tidak terbaca."); sys.exit()
rid = str(r.get("id", ""))[:40]
rid = re.sub(r"[^A-Za-z0-9-]", "", rid)
act = r.get("action")
dom = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$")
ip4 = re.compile(r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$")
def ok_host(h):
    if not isinstance(h, str) or len(h) > 253: return False
    m = ip4.fullmatch(h)
    if m: return all(int(x) <= 255 for x in m.groups())
    return bool(dom.fullmatch(h))
if act == "apply":
    hosts = r.get("hosts")
    email = r.get("email") or ""
    if not isinstance(hosts, list) or not 1 <= len(hosts) <= 5 or not all(ok_host(h) for h in hosts):
        print("invalid"); print(rid); print("Alamat tidak valid."); sys.exit()
    if email and not (isinstance(email, str) and len(email) <= 120 and re.fullmatch(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", email)):
        print("invalid"); print(rid); print("Email tidak valid."); sys.exit()
    print("apply"); print(rid)
    for h in hosts: print(h)
    if email: print(email)
    if r.get("ssl") is False: print("--no-ssl")
    if r.get("ssl") == "proxy": print("--proxy")
elif act in ("renew", "auto_on", "auto_off"):
    print(act); print(rid)
else:
    print("invalid"); print(rid); print("Aksi tidak dikenal.")
' <<<"$RAW")
    ACT=${P[0]:-invalid}; RID=${P[1]:-}; ARGS=("${P[@]:2}")
    write_status() { # write_STATUS STATE PESAN [FILE_OUTPUT]
      python3 -c '
import json, os, sys, datetime
st, rid, act, msg, out = sys.argv[1:6]
text = ""
if out and os.path.exists(out):
    text = chr(10).join(open(out, errors="replace").read().splitlines()[-80:])
d = {"id": rid, "action": act, "state": st, "message": msg, "output": text,
     "at": datetime.datetime.now(datetime.timezone.utc).isoformat()}
tmp = sys.argv[6] + ".tmp"
with open(tmp, "w") as f: json.dump(d, f)
os.chmod(tmp, 0o644); os.replace(tmp, sys.argv[6])
' "$1" "$RID" "$ACT" "$2" "${3:-}" "$STATUS"
    }
    install -d -m 0755 "$(dirname "$STATUS")"
    if [ "$ACT" = invalid ]; then write_status error "${ARGS[0]:-Permintaan tidak valid.}"; exit 1; fi
    write_status running "Sedang diproses..."
    OUT=$(mktemp)
    case "$ACT" in
      apply) CMD=("$SELF" "${ARGS[@]}") ;;
      renew) CMD=("$SELF" --renew) ;;
      auto_on) CMD=("$SELF" --auto-renew on) ;;
      auto_off) CMD=("$SELF" --auto-renew off) ;;
    esac
    if "${CMD[@]}" >"$OUT" 2>&1; then
      write_status ok "Selesai." "$OUT"
    else
      write_status error "Gagal. Lihat keterangan di bawah." "$OUT"
    fi
    rm -f "$OUT"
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
# Argumen: satu atau lebih alamat (domain / IPv4 / "ip" = IP publik VPS); yang pertama jadi alamat utama (APP_URL).
HOSTS=() EMAIL="" SSL=1 WITH_IP=0 PROXY=0
for a in "$@"; do
  case "$a" in
    --no-ssl) SSL=0 ;;
    --proxy) PROXY=1 ;;
    --with-ip) WITH_IP=1 ;;
    -*) usage 1 ;;
    *@*) EMAIL=$a ;;
    *) HOSTS+=("$(echo "$a" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#[/:].*$##')") ;;
  esac
done
[ ${#HOSTS[@]} -gt 0 ] || usage 1
[ "$PROXY" = 1 ] && SSL=0 # sertifikat dipasang di reverse proxy, bukan di sini
[ "$WITH_IP" = 1 ] && HOSTS+=(ip)
if [ -n "$EMAIL" ] && ! [[ "$EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then die "email tidak valid: $EMAIL"; fi

DOMAINS=() IPS=() ORDER=()
for h in "${HOSTS[@]}"; do
  if [ "$h" = ip ]; then h=$(public_ip) || die "IP publik VPS tidak terdeteksi; sebutkan IP-nya, mis.: sudo itinv-domain 203.0.113.10"; fi
  [[ " ${ORDER[*]} " == *" $h "* ]] && continue
  if is_ipv4 "$h"; then
    IPS+=("$h")
  elif [[ "$h" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] && [ ${#h} -le 253 ]; then
    DOMAINS+=("$h")
  else
    die "alamat tidak valid: $h (contoh: it.sekolah.sch.id atau 203.0.113.10)"
  fi
  ORDER+=("$h")
done
HOST=${ORDER[0]}
if [ "$SSL" = 1 ]; then
  for ip in "${IPS[@]}"; do
    is_private "$ip" && die "$ip adalah IP privat; Let's Encrypt hanya untuk IP publik. Pakai IP publik atau tanpa SSL."
  done
fi
NAMES="${DOMAINS[*]} ${IPS[*]}"; NAMES=$(echo $NAMES)

# Akses lewat IP: situs ini jadi default server (Host apa pun), situs bawaan nginx dilepas.
# Di belakang reverse proxy juga: header Host dari proxy bisa berupa IP LAN server ini.
DEFAULT=""
if [ ${#IPS[@]} -gt 0 ] || [ "$PROXY" = 1 ]; then DEFAULT=" default_server"; rm -f /etc/nginx/sites-enabled/default; fi
# Reverse proxy di jaringan lokal: IP pengunjung asli dibaca dari X-Forwarded-For (log, batas percobaan PIN).
REALIP=""
if [ "$PROXY" = 1 ]; then
  REALIP="set_real_ip_from 10.0.0.0/8; set_real_ip_from 172.16.0.0/12; set_real_ip_from 192.168.0.0/16; set_real_ip_from 100.64.0.0/10; set_real_ip_from 127.0.0.1; real_ip_header X-Forwarded-For; real_ip_recursive on;"
fi
NGV=$(nginx -v 2>&1 | grep -o '[0-9][0-9.]*' | head -1)
HTTP2=""
[ "$(printf '%s\n%s\n' 1.25.1 "$NGV" | sort -V | head -1)" = 1.25.1 ] && HTTP2="http2 on;"
render() { # render TEMPLATE
  sed -e "s#@SERVER_NAME@#$NAMES#g" -e "s#@PORT@#$PORT#g" -e "s#@DEFAULT@#$DEFAULT#g" -e "s#@HTTP2@#$HTTP2#g" -e "s#@REALIP@#$REALIP#g" \
    "$APP_DIR/deploy/$1" > "$SITE"
  ln -sf "$SITE" /etc/nginx/sites-enabled/itinv.conf
}
reload_nginx() { nginx -t 2>/dev/null || { nginx -t; return 1; }; systemctl reload nginx; }

install -d -m 0755 "$ACME" /var/www/itinv
OLD_SITE=$(mktemp); cp "$SITE" "$OLD_SITE" 2>/dev/null || : > "$OLD_SITE"
restore_old() { if [ -s "$OLD_SITE" ]; then cp "$OLD_SITE" "$SITE"; reload_nginx || true; fi; }
# HTTPS yang sedang jalan tetap dipakai selama meminta sertifikat: blok port 80-nya sudah melayani validasi
# Let's Encrypt. Bila belum ada HTTPS, pasang konfigurasi HTTP untuk nama baru dulu.
HAD_SSL=0
grep -q "live/$CERT/" "$SITE" 2>/dev/null && [ -f "$LIVE/fullchain.pem" ] && HAD_SSL=1
RC=0
SCHEME=http
if [ "$SSL" = 1 ]; then
  # Sudah HTTPS: konfigurasi HTTPS dengan nama baru (sertifikat lama) supaya validasi untuk nama baru sampai ke
  # sini, bukan ke situs bawaan nginx. Belum HTTPS: konfigurasi HTTP dengan nama baru.
  if [ "$HAD_SSL" = 1 ]; then render nginx-ssl.conf; else render nginx.conf; fi
  reload_nginx || { restore_old; die "konfigurasi nginx tidak valid"; }
  bash "$APP_DIR/deploy/certbot-install.sh" || die "Certbot terbaru gagal dipasang"
  ARGS=(certonly --webroot -w "$ACME" --cert-name "$CERT" --non-interactive --agree-tos --keep-until-expiring
    --deploy-hook "$SELF --deployed")
  for d in "${DOMAINS[@]}"; do ARGS+=(-d "$d"); done
  for ip in "${IPS[@]}"; do ARGS+=(--ip-address "$ip"); done
  # Sertifikat IP hanya tersedia di profil "shortlived" (±6 hari).
  [ ${#IPS[@]} -gt 0 ] && ARGS+=(--preferred-profile shortlived)
  if [ -n "$EMAIL" ]; then ARGS+=(-m "$EMAIL"); else ARGS+=(--register-unsafely-without-email); fi
  # Akun Let's Encrypt yang sudah ada: perbarui emailnya (best effort).
  if [ -n "$EMAIL" ] && [ -d /etc/letsencrypt/accounts ]; then
    certbot update_account -m "$EMAIL" --non-interactive >/dev/null 2>&1 || true
  fi
  echo "Meminta sertifikat Let's Encrypt untuk: $NAMES"
  LOG=$(mktemp)
  if certbot "${ARGS[@]}" 2>&1 | tee "$LOG"; then # pipefail: status certbot
    render nginx-ssl.conf
    if reload_nginx; then
      SCHEME=https
    else
      restore_old; RC=1
      echo "Konfigurasi HTTPS tidak valid; konfigurasi sebelumnya dipakai lagi." >&2
    fi
  else
    RC=1
    if [ ${#DOMAINS[@]} -gt 0 ]; then HINT="Pastikan DNS ${DOMAINS[*]} mengarah ke VPS ini dan port 80 terbuka"; else HINT="Pastikan ${IPS[*]} adalah IP publik VPS ini dan port 80 terbuka"; fi
    applog error "Sertifikat SSL gagal dibuat untuk $NAMES" "$(tail -n 30 "$LOG")"
    if [ "$HAD_SSL" = 1 ]; then
      restore_old
      echo "Sertifikat gagal. $HINT, lalu ulangi. Alamat & sertifikat sebelumnya tetap dipakai." >&2
      rm -f "$LOG" "$OLD_SITE"; exit 1
    fi
    echo "Sertifikat gagal. $HINT, lalu ulangi. Situs memakai HTTP." >&2
  fi
  rm -f "$LOG"
else
  render nginx.conf
  reload_nginx || { restore_old; die "konfigurasi nginx tidak valid"; }
fi
rm -f "$OLD_SITE"

if [ "$PROXY" = 1 ]; then
  SCHEME=https
  # Tidak ada sertifikat di server ini: perpanjangan otomatis dimatikan supaya tidak mencatat error.
  systemctl disable --now itinv-certbot.timer >/dev/null 2>&1 || true
fi
sed -i "s#^APP_URL=.*#APP_URL=$SCHEME://$HOST#" "$ENV_FILE"
sed -i '/^SSL_MODE=/d' "$ENV_FILE"
[ "$PROXY" = 1 ] && echo "SSL_MODE=proxy" >> "$ENV_FILE"
systemctl restart itinv
for _ in $(seq 1 30); do curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 1; done
if [ "$PROXY" = 1 ]; then
  applog info "Alamat ITinv: https://$HOST (HTTPS lewat reverse proxy)"
  echo "HTTPS diurus reverse proxy. Arahkan proxy ke http://<IP server ini> (port 80), kirim header Host dan X-Forwarded-For."
elif [ "$SCHEME" = https ]; then
  applog info "Alamat ITinv: https://$HOST (SSL untuk $NAMES, berlaku sampai $(cert_end))"
  echo "Sertifikat berlaku sampai $(cert_end); diperpanjang otomatis (itinv-certbot.timer)."
  [ ${#IPS[@]} -gt 0 ] && echo "Catatan: sertifikat untuk IP hanya berlaku ±6 hari dan diperpanjang otomatis beberapa kali sehari."
elif [ "$SSL" = 0 ]; then
  applog warning "HTTPS dimatikan; alamat ITinv: http://$HOST"
fi
echo "Alamat ITinv sekarang: $SCHEME://$HOST"
if [ ${#DOMAINS[@]} -gt 0 ]; then
  echo "Bila memakai login Google, perbarui Authorized redirect URI menjadi: $SCHEME://${DOMAINS[0]}/auth/callback"
else
  echo "Catatan: login Google butuh domain (Google tidak menerima alamat IP sebagai redirect URI); login PIN tetap bisa."
fi
exit $RC
