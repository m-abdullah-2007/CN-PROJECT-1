#!/usr/bin/env bash
# Usage: sudo ./gen-cert.sh <hostname> <ip> [output-dir]
set -euo pipefail
HOST="${1:?hostname}"; IP="${2:?ip}"; OUT="${3:-/etc/ssl/lab}"
mkdir -p "$OUT"
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
    -keyout "$OUT/web.key" -out "$OUT/web.crt" \
    -subj "/CN=$HOST" \
    -addext "subjectAltName=DNS:$HOST,IP:$IP"
chmod 600 "$OUT/web.key"
openssl x509 -in "$OUT/web.crt" -noout -subject -issuer -dates -ext subjectAltName
