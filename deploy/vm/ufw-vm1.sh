#!/usr/bin/env bash
# Run on VM1:      ADMIN_IP=192.168.NN.1 sudo -E bash ufw-vm1.sh
# Keep your SSH session open while testing. The SSH rule is added BEFORE enabling the firewall.
set -euo pipefail
ADMIN_IP="${ADMIN_IP:?set ADMIN_IP, e.g. 192.168.NN.1}"
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$ADMIN_IP" to any port 22 proto tcp
ufw allow 443/tcp
ufw allow 80/tcp
ufw --force enable
ufw status verbose
ufw status numbered
