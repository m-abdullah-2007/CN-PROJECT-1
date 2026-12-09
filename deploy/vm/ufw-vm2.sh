#!/usr/bin/env bash
# Run on VM2:     ADMIN_IP=192.168.NN.1 WEB_IP=192.168.NN.10 sudo -E bash ufw-vm2.sh
# No rule for 5432: the database is local to VM2 and must never be opened.
set -euo pipefail
ADMIN_IP="${ADMIN_IP:?set ADMIN_IP}"
WEB_IP="${WEB_IP:?set WEB_IP}"
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$ADMIN_IP" to any port 22 proto tcp
ufw allow from "$WEB_IP" to any port 8000 proto tcp
ufw --force enable
ufw status verbose
ufw status numbered
