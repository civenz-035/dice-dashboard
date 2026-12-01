#!/usr/bin/env bash
# Server-side setup for the dice-lab Lightsail box (Ubuntu 24.04, micro).
#
# Run it through deploy/publish.sh, or by hand:
#   scp deploy/lightsail-setup.sh ubuntu@<ip>:/tmp/
#   ssh ubuntu@<ip> "sudo /tmp/lightsail-setup.sh <domain>"
#
# It is idempotent: re-running it is how you deploy a new commit of the API.
# The web build is uploaded separately (deploy/publish.sh) to /var/www/dice.
#
#   $1 domain       e.g. 54-206-224-8.sslip.io
#   $2 auth user    default: joe
#   $3 auth pass    default: reuse /etc/dice-lab/credentials, else generate
set -euo pipefail

DOMAIN="${1:?usage: lightsail-setup.sh <domain> [user] [password]}"
AUTH_USER="${2:-joe}"
AUTH_PASS="${3:-}"
REPO="${REPO:-https://github.com/civenz-035/math-simulator}"
APP_DIR=/opt/dice-lab
WEB_DIR=/var/www/dice
CRED_FILE=/etc/dice-lab/credentials

export DEBIAN_FRONTEND=noninteractive

if [ -z "$AUTH_PASS" ] && [ -f "$CRED_FILE" ]; then
  AUTH_PASS="$(sed -n 's/^pass=//p' "$CRED_FILE")"
fi
if [ -z "$AUTH_PASS" ]; then
  AUTH_PASS="$(python3 -c "import secrets;print(''.join(secrets.choice('abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789') for _ in range(16)))")"
  echo "generated dashboard password: $AUTH_PASS"
fi

echo "== 1/7 packages =="
apt-get update -qq
apt-get install -y -qq git python3-venv python3-pip curl ca-certificates debian-keyring \
  debian-archive-keyring apt-transport-https gnupg >/dev/null

echo "== 2/7 swap (pip needs headroom on 1 GB) =="
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== 3/7 caddy (official repo) =="
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy >/dev/null
fi

echo "== 4/7 code + venv =="
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --depth 1 origin master
  git -C "$APP_DIR" reset --hard origin/master
else
  git clone --depth 1 "$REPO" "$APP_DIR"
fi
python3 -m venv "$APP_DIR/.venv" 2>/dev/null || true
"$APP_DIR/.venv/bin/pip" install -q --upgrade pip
"$APP_DIR/.venv/bin/pip" install -q -r "$APP_DIR/dice-dashboard/backend/requirements.txt"

echo "== 5/7 api service (127.0.0.1:7374 only) =="
cat > /etc/systemd/system/dice-api.service <<'UNIT'
[Unit]
Description=Dice Lab live API (FastAPI)
After=network-online.target
Wants=network-online.target

[Service]
User=ubuntu
Group=ubuntu
WorkingDirectory=/opt/dice-lab
Environment=PYTHONUNBUFFERED=1
Environment=DASHBOARD_API_PORT=7374
ExecStart=/opt/dice-lab/.venv/bin/python dice-dashboard/backend/live_api.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

echo "== 6/7 web root + caddy site (basic auth + TLS) =="
mkdir -p "$WEB_DIR"
chown -R ubuntu:ubuntu "$APP_DIR" "$WEB_DIR"
HASH="$(caddy hash-password --plaintext "$AUTH_PASS")"
mkdir -p /etc/dice-lab
printf 'user=%s\npass=%s\n' "$AUTH_USER" "$AUTH_PASS" > "$CRED_FILE"
chmod 600 "$CRED_FILE"

cat > /etc/caddy/Caddyfile <<CADDY
{
	admin off
	email admin@example.com
}

https://$DOMAIN {
	encode zstd gzip
	basic_auth {
		$AUTH_USER $HASH
	}
	handle /api/* {
		reverse_proxy 127.0.0.1:7374
	}
	handle {
		root * $WEB_DIR
		try_files {path} /index.html
		file_server
	}
	log {
		output file /var/log/caddy/access.log {
			roll_size 5mb
			roll_keep 3
		}
	}
}
CADDY
mkdir -p /var/log/caddy && chown -R caddy:caddy /var/log/caddy

systemctl daemon-reload
systemctl enable --now dice-api >/dev/null
systemctl restart caddy
systemctl is-active dice-api caddy

echo "== 7/7 checks =="
sleep 3
curl -fsS http://127.0.0.1:7374/api/health && echo " <- api health OK"
echo "dashboard: https://$DOMAIN  (user: $AUTH_USER)"
