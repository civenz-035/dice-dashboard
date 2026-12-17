#!/usr/bin/env bash
# ============================================================
# termux-sync.sh — push the live API to the Termux phone
# ============================================================
# The deployed dashboard's /api/* runs on an Android phone under Termux
# (see docs/DEPLOY_LIGHTSAIL.md). This copies the backend + the Stake
# client, then restarts the runit service.
#
#   bash dice-dashboard/deploy/termux-sync.sh            # code only
#   bash dice-dashboard/deploy/termux-sync.sh --config   # + seed config/fusion.env
#
# --config only writes the file when it is missing, so the phone's live
# config is never clobbered.
# ============================================================
set -euo pipefail

KEY="${TERMUX_KEY:-$HOME/.ssh/dice-termux}"
HOST="${TERMUX_HOST:-100.110.26.16}"
PORT="${TERMUX_PORT:-8022}"
REMOTE_USER="${TERMUX_USER:-u0_a331}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_OPTS=(-p "$PORT" -i "$KEY" -o StrictHostKeyChecking=accept-new)
TARGET="${REMOTE_USER}@${HOST}"

WITH_CONFIG=0
for arg in "$@"; do
    case "$arg" in
        --config) WITH_CONFIG=1 ;;
        -h|--help) sed -n '2,16p' "${BASH_SOURCE[0]}"; exit 0 ;;
        *) echo "unknown option: $arg" >&2; exit 2 ;;
    esac
done

echo "→ copying code to ${TARGET}:~/dice-lab"
tar -czf - -C "$ROOT" backend/live_api.py backend/bet_history.py backend/automation_engine.py backend/requirements.txt \
    | ssh "${SSH_OPTS[@]}" "$TARGET" 'mkdir -p ~/dice-lab/dice-dashboard && tar -xzf - -C ~/dice-lab/dice-dashboard'
tar -czf - -C "$ROOT" lib/stake_api.py \
    | ssh "${SSH_OPTS[@]}" "$TARGET" 'mkdir -p ~/dice-lab && tar -xzf - -C ~/dice-lab'

if [[ "$WITH_CONFIG" -eq 1 ]]; then
    echo "→ seeding config/fusion.env (only if missing)"
    ssh "${SSH_OPTS[@]}" "$TARGET" 'test -f ~/dice-lab/config/fusion.env && echo "   kept existing config" || echo "   needs seed"' \
        | grep -q "needs seed" && {
            ssh "${SSH_OPTS[@]}" "$TARGET" 'mkdir -p ~/dice-lab/config'
            scp -P "$PORT" -i "$KEY" -o StrictHostKeyChecking=accept-new \
                "$ROOT/config/fusion.env" "$TARGET:~/dice-lab/config/fusion.env"
        }
fi

echo "→ restarting dice-api"
ssh "${SSH_OPTS[@]}" "$TARGET" 'export SVDIR="$PREFIX/var/service"; sv restart dice-api >/dev/null; for i in $(seq 1 30); do curl -sf --max-time 2 http://127.0.0.1:7374/api/health >/dev/null && break; sleep 0.5; done; sv status dice-api'

echo "→ health"
ssh "${SSH_OPTS[@]}" "$TARGET" 'curl -s --max-time 8 http://127.0.0.1:7374/api/health'
echo
