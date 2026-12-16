#!/usr/bin/env bash
# itinv-domain DOMAIN [EMAIL] — pasang / ganti domain ITinv dan sertifikat SSL Let's Encrypt.
# DNS A record domain harus sudah mengarah ke VPS ini. Tanpa SSL: itinv-domain DOMAIN --no-ssl
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "jalankan sebagai root: sudo itinv-domain DOMAIN [EMAIL]" >&2; exit 1; }
DOMAIN=$(echo "${1:-}" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##')
EMAIL=${2:-}
SSL=1
[ "$EMAIL" = "--no-ssl" ] && { SSL=0; EMAIL=""; }
[[ "$DOMAIN" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || { echo "Pakai: sudo itinv-domain it.sekolah.sch.id [email@sekolah.sch.id]" >&2; exit 1; }
ENV_FILE=/etc/itinv/env
APP_DIR=/opt/itinv/app
PORT=$(sed -n 's/^PORT=//p' "$ENV_FILE" | tail -1); PORT=${PORT:-3000}
SITE=/etc/nginx/sites-available/itinv.conf

sed -e "s#@SERVER_NAME@#$DOMAIN#g" -e "s#@PORT@#$PORT#g" "$APP_DIR/deploy/nginx.conf" > "$SITE"
ln -sf "$SITE" /etc/nginx/sites-enabled/itinv.conf
nginx -t && systemctl reload nginx
SCHEME=http
if [ "$SSL" = 1 ]; then
  ARGS=(--nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect --keep-until-expiring)
  if [ -n "$EMAIL" ]; then ARGS+=(-m "$EMAIL"); else ARGS+=(--register-unsafely-without-email); fi
  if certbot "${ARGS[@]}"; then SCHEME=https; else echo "Sertifikat gagal; situs tetap HTTP. Cek DNS lalu ulangi." >&2; fi
fi
sed -i "s#^APP_URL=.*#APP_URL=$SCHEME://$DOMAIN#" "$ENV_FILE"
systemctl restart itinv
echo "Alamat ITinv sekarang: $SCHEME://$DOMAIN"
echo "Bila memakai login Google, perbarui Authorized redirect URI menjadi: $SCHEME://$DOMAIN/auth/callback"
