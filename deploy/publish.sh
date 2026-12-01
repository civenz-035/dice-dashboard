#!/usr/bin/env bash
# Deploy the dashboard to the Lightsail box: build the frontend here, upload it,
# then run the server-side setup (which also pulls the latest API code).
#
#   HOST=54.206.224.8 DOMAIN=54-206-224-8.sslip.io ./deploy/publish.sh
#
# Optional: KEY=/path/to/dice-lab.pem (default ~/.ssh/dice-lab.pem)
set -euo pipefail

HOST="${HOST:?set HOST=<static ip>}"
DOMAIN="${DOMAIN:?set DOMAIN=<dashed-ip>.sslip.io}"
KEY="${KEY:-$HOME/.ssh/dice-lab.pem}"
REMOTE="ubuntu@$HOST"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "== build frontend =="
cd "$ROOT/frontend"
npm run build

echo "== upload static build =="
ssh -i "$KEY" "$REMOTE" 'rm -rf /var/www/dice/assets'
scp -i "$KEY" -r "$ROOT/frontend/dist/." "$REMOTE:/var/www/dice/"

echo "== server setup (code + api + caddy) =="
scp -i "$KEY" "$ROOT/deploy/lightsail-setup.sh" "$REMOTE:/tmp/lightsail-setup.sh"
ssh -i "$KEY" "$REMOTE" "chmod +x /tmp/lightsail-setup.sh && sudo /tmp/lightsail-setup.sh '$DOMAIN'"

echo "== verify =="
curl -s -o /dev/null -w "no creds -> %{http_code} (expect 401)\n" "https://$DOMAIN/"
echo "done: https://$DOMAIN"
