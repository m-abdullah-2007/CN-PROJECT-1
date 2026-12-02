#!/usr/bin/env bash
# Usage: tools/ratelimit_test.sh https://192.168.NN.10
# With rate=5r/m burst=3 nodelay, about the first 4 requests return 401, then Nginx returns 429.
BASE="${1:?usage: ratelimit_test.sh https://<host>}"
for i in $(seq 1 20); do
  curl -sk -o /dev/null -w "%{http_code}\n" -X POST "$BASE/api/v1/auth/login" \
       -H "Content-Type: application/json" \
       -d '{"username":"nobody","password":"nobodynobody"}'
done
echo "Now show the Nginx log lines: sudo grep -E ' 429 ' /var/log/nginx/access.log | tail"
