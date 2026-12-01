# 🔴 Fusion Live API Integration

Real-money dice betting from the dashboard, via the Stake GraphQL API.

> ⚠️ **This places real bets with real money.** Default behaviour everywhere else
> in this repo is simulation. Only the "🚀 Run Live" button (after an explicit
> confirm dialog) reaches the live endpoints.

## Architecture

```
FusionPanel (React)  --POST /api/...-->  Vite proxy :3000  -->  live_api.py :7374  -->  lib/stake_api.py  -->  stake.bz
```

| Piece | File | Notes |
|-------|------|-------|
| Backend | `dice-dashboard/backend/live_api.py` | FastAPI, binds `127.0.0.1:7374` (`DASHBOARD_API_PORT` overrides) |
| Stake client | `lib/stake_api.py` | Shared with `bin/fusion_native.py` — one implementation |
| Frontend UI | `frontend/src/components/FusionPanel.tsx` | Group **🔴 Live** |
| Proxy | `frontend/vite.config.ts` | `/api` → `http://127.0.0.1:7374` |
| Config | `frontend/src/lib/fusion.ts` | `currency` + `baseUrl` only (non-secret) |

The API key is **never persisted**: it lives in React component state, is sent
per request, and is dropped when the page reloads.

## Running it

```bash
# 1. Backend dependencies (once)
cd dice-dashboard/backend
pip install -r requirements.txt

# 2. Start the backend
python live_api.py          # http://127.0.0.1:7374

# 3. Start the frontend (separate terminal)
cd dice-dashboard/frontend
npm run dev                 # http://localhost:3000
```

Then open the dashboard → tab 💎 → group 🔴 Live.

> If the browser reports an empty response / HTTP 404 from `/api/...`, a second
> Vite instance is probably holding port 3000 on another interface without the
> proxy. Check `netstat -ano | findstr :3000` and keep only one dev server.

## Endpoints

### `GET /api/health`
```json
{ "status": "ok", "service": "dice-dashboard-live-api" }
```

### `POST /api/fusion/live/status`

Request:
```json
{ "apiKey": "...", "currency": "usdt", "baseUrl": "https://stake.bz" }
```

Response (success):
```json
{
  "ok": true,
  "balance": 0.00293748,
  "latency": 356,
  "currency": "usdt",
  "message": "Connected to https://stake.bz"
}
```

Response (failure): `{ "ok": false, "error": "Auth error: ..." }`

### `POST /api/fusion/live/run`

Request — every field except `apiKey` is optional:
```json
{
  "apiKey": "...",
  "currency": "usdt",
  "baseUrl": "https://stake.bz",
  "mode": 2,
  "rounds": 10,
  "baseBet": 0.0001,
  "chance": 50,
  "lossMul": 1.006,
  "stopProfit": 0.5,
  "stopLoss": 0
}
```

Response:
```json
{
  "ok": true,
  "currency": "usdt",
  "rounds": 10,
  "wins": 6,
  "losses": 4,
  "net_pnl": 0.00012,
  "start_balance": 0.00293748,
  "final_balance": 0.00305748,
  "total_wagered": 0.0011,
  "max_loss_streak": 2,
  "rolls": [ { "round": 1, "bet": 0.0001, "chance": 50, "roll": 71.4, "won": true, "pnl": 0.0001, "balance": 0.00303748 } ]
}
```

Failure: `{ "ok": false, "error": "Bet error: ...", "error_type": "..." }`

`rolls` is truncated to the first 20 entries in the response.

## Safety limits (server-side, not just UI)

| Limit | Value |
|-------|-------|
| Rounds per call | clamped to `1..50` |
| Bet size | clamped to the currency minimum from `STAKE_MIN_BETS` |
| Chance | clamped to `0.01..98` |
| Stop profit / loss | percentage of starting balance; loss disabled by default |
| Balance | bet is clamped to available balance; loop stops below the minimum bet |
| Bind address | `127.0.0.1` only — never exposed to the LAN |

## Failure you will hit with an empty account

```
Live run failed: Bet error: Stake API GraphQL error: Amount too small.
```

That means the currency balance is below `STAKE_MIN_BETS` for that currency
(e.g. POL minimum is `0.01`). The wiring is fine — the account needs funds.

## Tests

```bash
# engine math (no network)
node dice-dashboard/tests/test-fusion-vault.mjs
node dice-dashboard/tests/test-fusion-auto-calc.mjs

# live endpoints, without a browser
curl -s -X POST http://127.0.0.1:7374/api/fusion/live/status \
  -H "Content-Type: application/json" \
  -d '{"apiKey":"'$STAKE_API_KEY'","currency":"usdt","baseUrl":"https://stake.bz"}'
```

Results of the last manual pass are in `TEST_REPORT.md`.

## Known gaps

- `mode` is accepted but the backend loop is always the martingale/profit loop;
  Mode 1 wager-and-recover is not wired to the live path yet.
- No session persistence or bet history — `rolls` is in-memory only.
