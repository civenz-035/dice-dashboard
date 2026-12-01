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

## Project Structure

```
dice-dashboard/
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
