# 🎲 Dice Lab Dashboard

Web dashboard for the dice simulator in the parent repo: configure the bot,
run simulations, watch live results, and (optionally) bet real money through the
Stake API.

## Architecture

| Layer | Tech | Location |
|-------|------|----------|
| Frontend | React + TypeScript + Vite + TailwindCSS | `frontend/` |
| Live API | Python FastAPI (uvicorn) | `backend/live_api.py` |
| Simulation API | Python stdlib HTTP server (legacy, port 7373) | `../server/dice-server.py` |
| Engine math | TypeScript port of the fusion/roll strategies | `frontend/src/lib/fusion.ts` |
| Config | `../config/dice.env` + `../config/fusion.env` (SSOT) | parent repo |

### Runtime topology (production)

| Layer | Runs on | Notes |
|-------|---------|-------|
| Static build + Caddy/TLS | **Lightsail** `dice-lab` → `32.236.222.3` | web root `/var/www/dice`, HTTPS via sslip.io |
| `/api/*` (FastAPI) | **Android phone, Termux** → `100.110.26.16:7374` | reverse-proxied over Tailscale, supervised by runit |
| `config/fusion.env` (LIVE SSOT) | same phone → `~/dice-lab/config/fusion.env` | the 💎 Fusion tab writes it through `POST /api/fusion/config` |
| Home PC | — | nothing needs to stay switched on |

Why the split: Stake sits behind Cloudflare and rejects bets from AWS
datacenter IPs, so the live API has to leave from a residential connection. A
phone on the home Wi-Fi can stay up 24/7 without a desktop running. The static
site stays on Lightsail, so the dashboard still loads (SIM works) when the
phone is asleep — only LIVE and config writes need the API.

Deployment, service control and recovery: [`docs/DEPLOY_LIGHTSAIL.md`](docs/DEPLOY_LIGHTSAIL.md).

Deployment scaffolding for AWS Amplify/CDK lives in `infra/` and
`backend/lambda_functions/` — the local FastAPI server is what the dashboard
actually uses today.

## Features

1. Configurable field/menu system — choose what the HUD shows
2. Fullscreen live monitor with real-time HUD
3. Game controls: Pause / Resume / Stop / Stop on Hit
4. Speed control (1× / 2× / 5× / 10×)
5. Preset management (defined once in `../bin/presets.py`)
6. Fusion config panel with auto-calculated base bet, allowed losses, loss multiplier
   — edits are written back to `config/fusion.env` (the SSOT file), not just saved
   in the browser
7. **Live mode** — real Stake betting (see `docs/FUSION_LIVE_API.md`)

## Getting Started

Prerequisites: Node.js 18+, Python 3.9+.

### One command (recommended)

```bash
cd dice-dashboard

./start.sh          # Linux / WSL / macOS
start.bat           # Windows (double-click, or run from a terminal)
```

The launcher:

1. checks Node.js and Python
2. installs `frontend/node_modules` and the backend requirements on first run
3. frees ports 3000 / 7374 if a previous run is still holding them — it only
   takes a port back from `node` / `python`, anything else aborts with a message
4. starts the live API in the background (log in
   `%TEMP%\dice-dashboard\live-api.log`, or `$TMPDIR/dice-dashboard/`)
5. starts Vite and opens <http://localhost:3000>

Ctrl+C stops the frontend and the backend together. If the backend does not
come up, the launcher prints the tail of its log and continues in
simulation-only mode.

| Windows | Linux / macOS | Effect |
|---------|---------------|--------|
| `start.bat -Sim` | `./start.sh --sim` | frontend only, no live-bet backend |
| `start.bat -NoOpen` | `./start.sh --no-open` | don't open the browser |

### Manual (two terminals)

```bash
# Frontend
cd frontend
npm install
npm run dev            # http://localhost:3000

# Live API backend (separate terminal)
cd backend
pip install -r requirements.txt
python live_api.py     # http://127.0.0.1:7374
```

The Vite dev server proxies `/api` to the backend, so both must be running for
the 🔴 Live group to work. Simulation features work with the frontend alone.

```bash
npm run build          # production build (also runs tsc)
```

### Another machine

1. Clone the **whole** repo — the dashboard needs the parent repo for
   `lib/stake_api.py` and `config/`, not just `dice-dashboard/`.
2. Install Node.js 18+ and Python 3.9+.
3. Run the launcher; dependencies install themselves.
4. Fusion settings now live in `config/fusion.env` and are written through the
   API. If a second machine runs its own API, it edits **its own copy** of the
   file; the deployed site always uses the phone's copy.
5. The Stake API key is never stored: paste it into the LIVE bar each session.

### Hosting

The production site is **<https://32-236-222-3.sslip.io>** (Lightsail box
`dice-lab`, `ap-southeast-2`, ~$7/month on AWS credits).

- Static build lives on the box (`/var/www/dice`); `/api/*` is proxied over
  Tailscale to the **phone** (Termux), which is where real betting happens.
- `SIM works everywhere` — all engine math runs in the browser.
- `LIVE and config saves need the phone` — if `/api/health` returns 502, the
  phone is asleep, Termux was killed, or Tailscale dropped.
- Frontend deploy = `npm run build` + copy `dist/` to `/var/www/dice` (see
  `docs/DEPLOY_LIGHTSAIL.md`). Backend deploy = `deploy/termux-setup.sh`
  (one-time service setup) + `deploy/termux-sync.sh` (code updates). Or run
  `bash deploy.sh` from `dice-dashboard/` for the guided split deploy
  (builds frontend, syncs git, backs up & uploads `dist/` to Lightsail, and
  optionally runs `deploy/termux-sync.sh` for the phone).
- The old Amplify project (`master.dch8ar6k6umqb.amplifyapp.com`) and the
  previous Lightsail box (`16-176-110-229.sslip.io`) are **gone**; do not use
  those URLs.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `404` from `/api/...` | a second Vite instance is on port 3000 without the proxy — `netstat -ano \| findstr :3000`, kill the extra PID (or just re-run the launcher) |
| `502` on `https://32-236-222-3.sslip.io/api/*` | the phone API is down — check `curl -s http://100.110.26.16:7374/api/health`; open Termux and run `~/dice-lab/start-api.sh` |
| Fusion settings snap back | `POST /api/fusion/config` failed (no backend, or `config/fusion.env` not writable) — the panel shows a red error line |
| Port 7374 stuck (PC) | `netstat -ano \| findstr :7374` then `taskkill /PID <pid> /F` |
| `Amount too small` in LIVE | balance is under the currency minimum (POL 0.01, USDT 0.0001) |
| Live bar never connects | backend not running — locally `cd backend && python live_api.py`, deployed check the phone |

## Project Structure

```
dice-dashboard/
├── start.ps1           # one-command launcher (Windows)
├── start.bat           # double-click wrapper for start.ps1
├── start.sh            # one-command launcher (Linux / WSL / macOS)
├── start-live-api.sh   # backend only, binds the Tailscale IP (SSOT alias `stakeapi`)
├── deploy.sh           # guided split deploy: frontend → Lightsail, backend → Termux
├── frontend/           # React app
│   └── src/lib/fusion.ts   # config SSOT + engine math
├── backend/
│   ├── live_api.py     # FastAPI live endpoints + config write-back
│   └── lambda_functions/  # AWS Lambda variant (unused)
├── deploy/
│   ├── termux-setup.sh      # one-time: deps + runit service + boot hook
│   └── termux-sync.sh       # push backend → phone, restart runit service
├── tests/              # Node test suites for the fusion engine
├── docs/               # Live API docs, deploy guide, test report
├── infra/              # CDK/Amplify config
└── README.md
```

## Documentation

- `../docs/RUNBOOK.md` — **operations runbook**: inventory, health checks, deploy, recovery, failure table, QA checklist
- `docs/DEPLOY_LIGHTSAIL.md` — production topology (Lightsail + Termux phone), deploy, troubleshooting
- `docs/FUSION_LIVE_API.md` — live betting endpoints, safety limits, how to run
- `docs/TEST_REPORT.md` — last manual verification pass
- `tests/README.md` — how to run the engine tests
