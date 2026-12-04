#!/usr/bin/env bash
# Dice Lab Dashboard launcher — Linux / WSL / macOS.
# Starts the Vite frontend and (unless --sim) the FastAPI live API, frees the
# ports if an old run is stuck, and opens the browser. Ctrl+C stops both.
#
#   ./start.sh            # frontend + live API
#   ./start.sh --sim      # frontend only (no real-bet endpoints)
#   ./start.sh --no-open  # do not open a browser
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND="$ROOT/frontend"
BACKEND="$ROOT/backend"
FRONT_PORT=3000
API_PORT="${DASHBOARD_API_PORT:-7374}"

# Bind the API where the Lightsail Caddy can reach it: the Tailscale IP, not
# loopback. Caddy reverse-proxies /api/* here so LIVE bets leave from the home
# IP. Vite's proxy follows the same host so localhost:3000 keeps working.
API_HOST="${DASHBOARD_API_HOST:-}"
if [ -z "$API_HOST" ] && command -v tailscale >/dev/null 2>&1; then
  API_HOST="$(tailscale ip -4 2>/dev/null | head -n1 | tr -d '\r' || true)"
fi
[ -n "$API_HOST" ] || API_HOST="127.0.0.1"
export DASHBOARD_API_HOST="$API_HOST"
export DASHBOARD_API_URL="${DASHBOARD_API_URL:-http://${API_HOST}:${API_PORT}}"
HEALTH_HOST="$API_HOST"
[ "$HEALTH_HOST" = "0.0.0.0" ] && HEALTH_HOST="127.0.0.1"
URL="http://localhost:${FRONT_PORT}"
HEALTH="http://${HEALTH_HOST}:${API_PORT}/api/health"
LOG_DIR="${TMPDIR:-/tmp}/dice-dashboard"
SIM=0
OPEN=1

for arg in "$@"; do
  case "$arg" in
    --sim|-Sim|--Sim) SIM=1 ;;
    --no-open|-NoOpen) OPEN=0 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

step() { printf '  %s\n' "$*"; }
ok()   { printf '  [ok] %s\n' "$*"; }
warn() { printf '  [!]  %s\n' "$*"; }
fail() { printf '  [x]  %s\n' "$*" >&2; exit 1; }

PYTHON="${PYTHON:-}"
if [ -z "$PYTHON" ]; then
  for cand in python3 python; do
    command -v "$cand" >/dev/null 2>&1 && { PYTHON="$cand"; break; }
  done
fi

printf '\n  Dice Lab Dashboard\n'
printf '  frontend : %s\n' "$URL"
if [ "$SIM" -eq 1 ]; then
  printf '  live api : off (--sim)\n'
else
  printf '  live api : http://%s:%s\n' "$API_HOST" "$API_PORT"
fi
printf '\n'

# ── prerequisites ───────────────────────────────────────────────────────
step 'Checking prerequisites...'
command -v npm >/dev/null 2>&1 || fail 'Node.js not found. Install Node.js 18+ first.'
[ -n "$PYTHON" ] || fail 'Python 3.9+ not found (set PYTHON=/path/to/python).'
ok "Node $(node -v)"
ok "Python $("$PYTHON" -c 'import sys; print(sys.version.split()[0])')"

if [ ! -d "$FRONTEND/node_modules" ]; then
  warn 'frontend/node_modules missing - running npm install (first run only)'
  ( cd "$FRONTEND" && npm install ) || fail 'npm install failed'
fi
ok 'frontend dependencies present'

# ── ports ───────────────────────────────────────────────────────────────
port_pids() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -ti "tcp:${port}" -sTCP:LISTEN 2>/dev/null || true
  elif command -v fuser >/dev/null 2>&1; then
    fuser -n tcp "$port" 2>/dev/null | tr -s ' ' '\n' | grep -E '^[0-9]+$' || true
  fi
}

clear_port() {
  local port="$1" label="$2" pids
  pids="$(port_pids "$port")"
  [ -z "$pids" ] && return 0
  for pid in $pids; do
    local cmd
    cmd="$(ps -p "$pid" -o comm= 2>/dev/null || echo unknown)"
    case "$cmd" in
      node*|python*|uvicorn*) ;;
      *) fail "$label port $port is held by '$cmd' (PID $pid). Close it, then run again." ;;
    esac
    warn "$label port $port was still held by $cmd (PID $pid) - stopping it"
    kill -9 "$pid" 2>/dev/null || true
  done
  sleep 0.5
  ok "$label port $port is free"
}

step 'Checking ports...'
clear_port "$FRONT_PORT" 'frontend'
[ "$SIM" -eq 1 ] || clear_port "$API_PORT" 'live api'

# ── backend ─────────────────────────────────────────────────────────────
BACKEND_PID=""
cleanup() {
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill -9 "$BACKEND_PID" 2>/dev/null || true
    printf '\n  live API stopped\n'
  fi
}
trap cleanup EXIT INT TERM

if [ "$SIM" -eq 0 ]; then
  if ! "$PYTHON" -c 'import fastapi, uvicorn' >/dev/null 2>&1; then
    warn 'FastAPI missing - installing backend requirements'
    ( cd "$BACKEND" && "$PYTHON" -m pip install -r requirements.txt ) || fail 'pip install failed'
  fi

  mkdir -p "$LOG_DIR"
  step 'Starting live API...'
  ( cd "$BACKEND" && "$PYTHON" live_api.py >"$LOG_DIR/live-api.log" 2>&1 ) &
  BACKEND_PID=$!

  ready=0
  for _ in $(seq 1 50); do
    if command -v curl >/dev/null 2>&1; then
      curl -fsS "$HEALTH" >/dev/null 2>&1 && { ready=1; break; }
    elif "$PYTHON" - "$HEALTH" <<'PY' >/dev/null 2>&1; then
import sys, urllib.request
urllib.request.urlopen(sys.argv[1], timeout=2).read()
PY
      ready=1; break
    fi
    sleep 0.4
  done

  if [ "$ready" -eq 1 ]; then
    ok "live API ready (PID $BACKEND_PID)"
  else
    warn "live API did not answer in 20s - see $LOG_DIR/live-api.log"
    tail -n 12 "$LOG_DIR/live-api.log" 2>/dev/null || true
    warn 'Continuing in simulation-only mode (LIVE tab will not work).'
    cleanup
    BACKEND_PID=""
  fi
fi

# ── frontend ────────────────────────────────────────────────────────────
if [ "$OPEN" -eq 1 ]; then
  (
    sleep 4
    if command -v wslview >/dev/null 2>&1; then wslview "$URL"
    elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"
    elif command -v open >/dev/null 2>&1; then open "$URL"
    fi
  ) >/dev/null 2>&1 &
fi

printf '\n  Dashboard: %s   (Ctrl+C stops everything)\n\n' "$URL"
cd "$FRONTEND"
npm run dev
