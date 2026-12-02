#!/usr/bin/env bash
# Local-dev smoke test — targets uvicorn directly, no Nginx, no TLS.
BASE="${1:-http://127.0.0.1:8000}"
API="$BASE/api/v1"                     # no /api/v1 prefix locally
U="smoke_$RANDOM"
P="CorrectHorse1"
JAR="$(mktemp)"
J="Content-Type: application/json"
code() { curl -s -o /dev/null -w "%{http_code}" "$@"; }
check() { printf "%-34s got %s (expected %s)\n" "$1" "$2" "$3"; }

check "GET /health"              "$(code "$API/health")" 200
check "register ok"              "$(code -X POST -H "$J" "$API/auth/register" -d "{\"username\":\"$U\",\"password\":\"$P\"}")" 201
check "register invalid input"   "$(code -X POST -H "$J" "$API/auth/register" -d '{"username":"a","password":"x"}')" 400
check "register duplicate"       "$(code -X POST -H "$J" "$API/auth/register" -d "{\"username\":\"$U\",\"password\":\"$P\"}")" 400
check "me without login"         "$(code "$API/auth/me")" 401
check "login wrong password"     "$(code -X POST -H "$J" "$API/auth/login" -d "{\"username\":\"$U\",\"password\":\"wrongwrong\"}")" 401

echo "--- login: look for Secure; HttpOnly; SameSite=strict ---"
curl -s -c "$JAR" -D - -o /dev/null -X POST -H "$J" \
  "$API/auth/login" -d "{\"username\":\"$U\",\"password\":\"$P\"}" \
  | grep -i -E "^HTTP|set-cookie"

check "me after login"           "$(code -b "$JAR" "$API/auth/me")" 200
check "admin route as normal user" "$(code -b "$JAR" "$API/admin/users")" 403
check "create channel"           "$(code -b "$JAR" -X POST -H "$J" "$API/channels" -d "{\"name\":\"ch_$RANDOM\",\"description\":\"test\",\"visibility\":\"public\"}")" 201
check "list channels"            "$(code -b "$JAR" "$API/channels")" 200
check "unknown route"            "$(code "$API/does-not-exist")" 404
rm -f "$JAR"