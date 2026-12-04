#!/usr/bin/env bash
# ============================================================
# start-live-api.sh — run the dashboard's Stake live API
# ============================================================
# The Lightsail box proxies /api/* to this process over Tailscale, so by
# default we bind to this machine's Tailscale IP (100.x.y.z), not loopback.
#
#   ./start-live-api.sh                          # auto Tailscale IP on Windows
#   DASHBOARD_API_HOST=127.0.0.1 ./start-live-api.sh   # local only
#   DASHBOARD_API_PORT=7375 ./start-live-api.sh
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PORT="${DASHBOARD_API_PORT:-7374}"

# Pick a bind address: explicit env > Tailscale on Git Bash > loopback.
if [[ -z "${DASHBOARD_API_HOST:-}" ]]; then
    case "${OSTYPE:-}" in
        msys*|cygwin*|win32*)
            if command -v tailscale >/dev/null 2>&1; then
                DASHBOARD_API_HOST="$(tailscale ip -4 2>/dev/null | head -n1 || true)"
            fi
            ;;
    esac
fi
DASHBOARD_API_HOST="${DASHBOARD_API_HOST:-127.0.0.1}"
export DASHBOARD_API_HOST DASHBOARD_API_PORT="$PORT"

# Python: SSOT's PYTHON_BIN first, then the OS-appropriate default. On Windows
# `python3` is often the Microsoft Store stub, so prefer `python` there.
_candidates=()
[[ -n "${PYTHON_BIN:-}" ]] && _candidates+=("$PYTHON_BIN")
case "${OSTYPE:-}" in
    msys*|cygwin*|win32*) _candidates+=(python) ;;
    *)                   _candidates+=(python3 python) ;;
esac

PY=""
for _cand in "${_candidates[@]}"; do
    command -v "$_cand" >/dev/null 2>&1 || continue
    if "$_cand" -S -c 'import sysconfig' >/dev/null 2>&1; then
        PY="$_cand"
        break
    fi
done

if [[ -z "$PY" ]]; then
    echo "x no usable Python found" >&2
    exit 1
fi

# Windows-only: a stale editable-install .pth can point at a WSL UNC path and
# make every `python -c` hang while `site` scans it. Run with -S and point
# PYTHONPATH at the real site-packages instead.
PYFLAGS=()
case "${OSTYPE:-}" in
    msys*|cygwin*|win32*)
        _site="$("$PY" -S -c 'import sysconfig; print(sysconfig.get_paths()["purelib"])' 2>/dev/null || true)"
        if [[ -n "$_site" ]]; then
            export PYTHONPATH="$_site${PYTHONPATH:+;$PYTHONPATH}"
            PYFLAGS=(-S)
        fi
        ;;
esac

if ! "$PY" "${PYFLAGS[@]}" -c 'import fastapi, uvicorn' >/dev/null 2>&1; then
    echo "x Python is missing fastapi/uvicorn" >&2
    echo "  install: python -m pip install -r dice-dashboard/backend/requirements.txt" >&2
    exit 1
fi

if [[ ! -f "$ROOT/dice-dashboard/backend/live_api.py" ]]; then
    echo "x backend not found: $ROOT/dice-dashboard/backend/live_api.py" >&2
    exit 1
fi

PUBLIC_URL="${DASHBOARD_PUBLIC_URL:-https://32-236-222-3.sslip.io}"

cat <<EOF
============================================================
  Stake Live API
------------------------------------------------------------
  bind    : ${DASHBOARD_API_HOST}:${PORT}
  health  : http://${DASHBOARD_API_HOST}:${PORT}/api/health
  public  : ${PUBLIC_URL}
  python  : ${PY}
------------------------------------------------------------
  Ctrl+C stops the API (and any running bet loop).
  Closing the browser tab does NOT stop it.
============================================================
EOF

exec "$PY" "${PYFLAGS[@]}" dice-dashboard/backend/live_api.py
