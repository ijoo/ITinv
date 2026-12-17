#!/usr/bin/env bash
# Pasang / perbarui Certbot versi terbaru (pip, di venv /opt/certbot) beserta plugin nginx.
# Certbot dari apt (Debian 13: 4.0, Ubuntu 24.04: 2.9) belum bisa meminta sertifikat SSL untuk alamat IP;
# itu butuh Certbot >= 5.4 (--ip-address + webroot). Paket apt certbot dilepas agar tidak ada dua certbot.
# Perpanjangan otomatis: itinv-certbot.timer (dipasang deploy/post-update.sh).
#
# Pakai (root): certbot-install.sh [--upgrade]   tanpa --upgrade hanya memasang bila belum ada / versi < 5.4.
set -euo pipefail
VENV=/opt/certbot
MIN=5.4
UPGRADE=0
[ "${1:-}" = "--upgrade" ] && UPGRADE=1

version() { "$VENV/bin/certbot" --version 2>/dev/null | awk '{print $2}'; }
ver_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -1)" = "$2" ]; }

CUR=$(version || true)
if [ -n "$CUR" ] && ver_ge "$CUR" "$MIN" && [ "$UPGRADE" = 0 ]; then
  echo "    certbot $CUR"
else
  export DEBIAN_FRONTEND=noninteractive
  if ! python3 -c 'import ensurepip, venv' 2>/dev/null; then
    apt-get install -y -qq python3-venv >/dev/null 2>&1 || { apt-get update -qq && apt-get install -y -qq python3-venv >/dev/null; }
  fi
  # Venv rusak / dibuat Python lama: buat ulang.
  if [ -d "$VENV" ] && ! "$VENV/bin/python" -c 'import sys' 2>/dev/null; then rm -rf "$VENV"; fi
  [ -x "$VENV/bin/pip" ] || python3 -m venv "$VENV"
  "$VENV/bin/pip" install -q --disable-pip-version-check --upgrade pip
  "$VENV/bin/pip" install -q --disable-pip-version-check --upgrade "certbot>=$MIN" "certbot-nginx>=$MIN"
  CUR=$(version)
  ver_ge "$CUR" "$MIN" || { echo "certbot $CUR terpasang, padahal butuh >= $MIN" >&2; exit 1; }
  echo "    certbot $CUR (pip, $VENV)"
fi
ln -sfn "$VENV/bin/certbot" /usr/local/bin/certbot

# Lepas certbot apt (beserta certbot.timer-nya); sertifikat & konfigurasi di /etc/letsencrypt tetap dipakai.
installed() { dpkg-query -W -f='${Status}' "$1" 2>/dev/null | grep -q 'install ok installed'; }
if installed certbot || installed python3-certbot-nginx; then
  DEBIAN_FRONTEND=noninteractive apt-get remove -y -qq certbot python3-certbot-nginx >/dev/null 2>&1 || true
  echo "    certbot apt dilepas (diganti certbot $CUR)"
fi
