#!/usr/bin/env bash
# ============================================================
# termux-setup.sh — one-time / idempotent setup of the dice live API
#                   on the Android phone (Termux + runit)
# ============================================================
# Run ON THE PHONE (from the phone's shell, or piped over ssh):
#
#   ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16 'bash -s' \
#       < dice-dashboard/deploy/termux-setup.sh
#
# What it does:
#   1. installs the Python deps pinned for Android
#      (FastAPI 0.115.6 + pydantic 1.x — pydantic v2 has no wheel and
#      would compile pydantic-core from Rust)
#   2. writes $PREFIX/var/service/dice-api/{run,log/run} for runit
#   3. enables + starts the service, holds a wakelock
#   4. creates ~/.termux/boot/10-dice-lab.sh for Termux:Boot
#   5. drops ~/dice-lab/{start,stop}-api.sh helpers
#
# Safe to re-run: it rewrites the service files and restarts the service,
# but never touches ~/dice-lab/config/fusion.env.
# ============================================================
set -eu

APP_DIR="${HOME}/dice-lab"
CONFIG="${APP_DIR}/config/fusion.env"
SVC_DIR="${PREFIX}/var/service/dice-api"
LOG_DIR="${APP_DIR}/logs"
export SVDIR="${PREFIX}/var/service"

echo "→ installing Python deps (pinned for Android/Termux)"
pkg install -y python >/dev/null 2>&1 || true
pip install --only-binary=:all: \
    "fastapi==0.115.6" "pydantic==1.*" "uvicorn==0.52.4" >/dev/null

python - <<'PY'
from fastapi import FastAPI
from pydantic import BaseModel
FastAPI()
BaseModel()
print("   deps ok")
PY

mkdir -p "$APP_DIR" "$LOG_DIR" "$LOG_DIR/service" "$SVC_DIR/log"

echo "→ writing runit service"
cat > "$SVC_DIR/run" <<'RUN'
#!/data/data/com.termux/files/usr/bin/sh
exec 2>&1
export PATH="$PREFIX/bin:$PATH"
termux-wake-lock 2>/dev/null || true
export DASHBOARD_API_HOST=0.0.0.0
export DASHBOARD_API_PORT=7374
export PYTHONUNBUFFERED=1
cd "$HOME/dice-lab" || exit 1
exec python dice-dashboard/backend/live_api.py
RUN

cat > "$SVC_DIR/log/run" <<'LOGRUN'
#!/data/data/com.termux/files/usr/bin/sh
exec svlogd -tt "$HOME/dice-lab/logs/service"
LOGRUN

chmod 700 "$SVC_DIR/run" "$SVC_DIR/log/run"

echo "→ enabling service"
sv-enable dice-api >/dev/null 2>&1 || true
# restart (not just `up`) so an edited run file actually takes effect
sv restart dice-api >/dev/null 2>&1 || sv up dice-api >/dev/null 2>&1 || true
sv-enable sshd >/dev/null 2>&1 || true
sv up sshd >/dev/null 2>&1 || true

echo "→ boot hook (needs the Termux:Boot app from F-Droid)"
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/10-dice-lab.sh" <<'BOOT'
#!/data/data/com.termux/files/usr/bin/sh
export SVDIR="$PREFIX/var/service"
termux-wake-lock 2>/dev/null
sv up dice-api
BOOT
chmod 700 "$HOME/.termux/boot/10-dice-lab.sh"

cat > "$APP_DIR/start-api.sh" <<'START'
#!/data/data/com.termux/files/usr/bin/bash
export SVDIR="$PREFIX/var/service"
sv up dice-api && sv status dice-api
START
cat > "$APP_DIR/stop-api.sh" <<'STOP'
#!/data/data/com.termux/files/usr/bin/bash
export SVDIR="$PREFIX/var/service"
sv down dice-api && sv status dice-api
STOP
chmod 700 "$APP_DIR/start-api.sh" "$APP_DIR/stop-api.sh"

if [[ -f "$CONFIG" ]]; then
    echo "→ config present, left untouched: $CONFIG"
else
    echo "! WARNING: $CONFIG is missing."
    echo "  Run: bash dice-dashboard/deploy/termux-sync.sh --config"
fi

echo "→ waiting for health"
for _ in $(seq 1 30); do
    curl -sf --max-time 2 http://127.0.0.1:7374/api/health >/dev/null 2>&1 && break
    sleep 0.5
done

sv status dice-api || true
curl -s --max-time 5 http://127.0.0.1:7374/api/health || echo "HEALTH FAIL — check $LOG_DIR/service/current"
echo
