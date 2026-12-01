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
4. Config tab values live in the browser (`localStorage`), not in git. Set them
   again, or copy `dice-lab-fusion-config` / `dice-lab-fusion-metrics` from the
   old machine's DevTools (F12 → Console).
5. The Stake API key is never stored: paste it into the LIVE bar each session.

### Hosting (AWS Amplify)

The dashboard is live at **<https://master.dch8ar6k6umqb.amplifyapp.com>**
(Amplify project `dice-lab`, region `ap-southeast-2`).

- Push to `master` → Amplify rebuilds and redeploys automatically. `amplify.yml`
  at the repo root is a monorepo spec: it builds only `dice-dashboard/frontend`
  and publishes `dist/`.
- Cost: static hosting on the Amplify free tier (1000 build minutes, 5 GB
  storage, 15 GB served per month) — effectively $0 for personal use.
- **SIM works everywhere** — all engine math runs in the browser.
- **LIVE needs a backend.** The UI probes `/api/health`; with no backend the
  LIVE tab explains that and disables Run Live. Use the Lightsail box below (or
  localhost) for real betting.
- Manual redeploy:
  `aws amplify start-job --app-id dch8ar6k6umqb --branch-name master --job-type RELEASE --region ap-southeast-2`
- Build log: AWS console → Amplify → `dice-lab` → `master` → Build history.

### Full app + LIVE (AWS Lightsail)

**<https://16-176-110-229.sslip.io>** — Lightsail `micro` in `ap-southeast-2`
serves the built frontend *and* the FastAPI live API from one HTTPS origin.
Basic-auth protected (`joe` + password in `/etc/dice-lab/credentials` on the
box), ~$7/month covered by AWS credits.

> ⚠️ **LIVE still fails from this box**: Cloudflare on `stake.bz` rejects AWS
> datacenter IPs with a 403 challenge (any key). Simulations are fine. Real
> betting has to leave from a residential IP — see the limitation section in
> [`docs/DEPLOY_LIGHTSAIL.md`](docs/DEPLOY_LIGHTSAIL.md).

Redeploy / rotate password / teardown: [`docs/DEPLOY_LIGHTSAIL.md`](docs/DEPLOY_LIGHTSAIL.md).

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `404` from `/api/...` | a second Vite instance is on port 3000 without the proxy — `netstat -ano \| findstr :3000`, kill the extra PID (or just re-run the launcher) |
| Port 7374 stuck | `netstat -ano \| findstr :7374` then `taskkill /PID <pid> /F` |
| `Amount too small` in LIVE | balance is under the currency minimum (POL 0.01, USDT 0.0001) |
| Live bar never connects | backend not running — `cd backend && python live_api.py` |

## Project Structure

```
dice-dashboard/
├── start.ps1           # one-command launcher (Windows)
├── start.bat           # double-click wrapper for start.ps1
├── start.sh            # one-command launcher (Linux / WSL / macOS)
├── frontend/           # React app
│   └── src/lib/fusion.ts   # config SSOT + engine math
├── backend/
│   ├── live_api.py     # FastAPI live endpoints
│   └── lambda_functions/  # AWS Lambda variant
├── tests/              # Node test suites for the fusion engine
├── docs/               # Live API docs, test report, design archive
├── infra/              # CDK/Amplify config
└── README.md
```

## Documentation

- `docs/FUSION_LIVE_API.md` — live betting endpoints, safety limits, how to run
- `docs/TEST_REPORT.md` — last manual verification pass
- `tests/README.md` — how to run the engine tests
