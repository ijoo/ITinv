#!/usr/bin/env bash
# itinv-reset-pin — atur ulang PIN admin (bila lupa). PIN ditanyakan di terminal.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "jalankan sebagai root: sudo itinv-reset-pin" >&2; exit 1; }
cd /opt/itinv/app
exec runuser -u itinv -- env HOME=/opt/itinv bash -c 'set -a; . /etc/itinv/env; set +a; exec node scripts/reset-pin.mjs "$@"' _ "$@"
