#!/usr/bin/env bash
# Usage: tools/smoke_test.sh https://192.168.XX.10 (works against VM1 or the Docker VM)
BASE="${1:?usage: smoke_test.sh https://<host>}"
API="$BASE/api/v1"
U="smoke_$RANDOM"
P="CorrectHorse1"
JAR="$(mktemp)"
J="Content-Type: application/json"

code() { curl -sk -o /dev/null -w "%{http_code}" "$@"; }

check() {
    local name="$1" got="$2" want="$3"
    printf "%-34s got %s (expected %s)\n" "$name" "$got" "$want"
    if [ "$got" != "$want" ]; then
        FAILED=1
    fi
}

FAILED=0

check "GET /health" \
    "$(code "$API/health")" 200

check "register ok" \
    "$(code -X POST -H "$J" "$API/auth/register" \
        -d "{\"username\":\"$U\",\"password\":\"$P\"}")" 201

check "register invalid input" \
    "$(code -X POST -H "$J" "$API/auth/register" \
        -d '{"username":"a","password":"x"}')" 400

check "register duplicate" \
    "$(code -X POST -H "$J" "$API/auth/register" \
        -d "{\"username\":\"$U\",\"password\":\"$P\"}")" 400

check "me without login" \
    "$(code "$API/auth/me")" 401

check "login wrong password" \
    "$(code -X POST -H "$J" "$API/auth/login" \
        -d "{\"username\":\"$U\",\"password\":\"wrongwrong\"}")" 401

echo "--- login with cookie flags (look for Secure; HttpOnly; SameSite=strict) ---"
curl -sk -c "$JAR" -D - -o /dev/null -X POST -H "$J" \
    "$API/auth/login" \
    -d "{\"username\":\"$U\",\"password\":\"$P\"}" | grep -i -E "^HTTP|set-cookie"

check "me after login" \
    "$(code -b "$JAR" "$API/auth/me")" 200

check "admin route as normal user" \
    "$(code -b "$JAR" "$API/admin/users")" 403

check "create channel" \
    "$(code -b "$JAR" -X POST -H "$J" "$API/channels" \
        -d "{\"name\":\"ch_$RANDOM\",\"description\":\"test\",\"visibility\":\"public\"}")" 201

check "list channels" \
    "$(code -b "$JAR" "$API/channels")" 200

check "unknown route" \
    "$(code "$API/does-not-exist")" 404

rm -f "$JAR"

if [ "$FAILED" -ne 0 ]; then
    echo "RESULT: FAIL"
    exit 1
fi
echo "RESULT: PASS"