#!/usr/bin/env bash
# Run on VM3:     bash deploy/docker/gen-cert.sh <rollnoA>-docker 192.168.XX.30
# Windows (Git Bash) local test: bash deploy/docker/gen-cert.sh localhost 127.0.0.1
set -euo pipefail
export MSYS_NO_PATHCONV=1          # stops Git Bash on Windows mangling "/CN=..."; harmless on Linux
HOST="${1:?hostname}"; IP="${2:?ip}"
DIR="$(cd "$(dirname "$0")" && pwd)/certs"
mkdir -p "$DIR"
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout "$DIR/web.key" -out "$DIR/web.crt" \
  -subj "/CN=$HOST" \
  -addext "subjectAltName=DNS:$HOST,IP:$IP"
chmod 600 "$DIR/web.key"
openssl x509 -in "$DIR/web.crt" -noout -subject -issuer -dates -ext subjectAltName
