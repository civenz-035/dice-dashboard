# 🔴 Fusion Live API Integration

Real-money dice betting from the dashboard, via the Stake GraphQL API.

> ⚠️ **This places real bets with real money.** Default behaviour everywhere else
> in this repo is simulation. Only the "🚀 Run Live" button (after an explicit
> confirm dialog) reaches the live endpoints.

## Architecture

```
FusionPanel (React)  --POST /api/...-->  Vite proxy :3000  -->  live_api.py :7374  -->  lib/stake_api.py  -->  stake.bz
                                             │
        deployed:  browser → Caddy (Lightsail, HTTPS) → Tailscale → live_api.py on the Termux phone
```

| Piece | File | Notes |
|-------|------|-------|
| Backend | `dice-dashboard/backend/live_api.py` | FastAPI; binds `127.0.0.1:7374` by default (`DASHBOARD_API_HOST` / `DASHBOARD_API_PORT` override) |
| Stake client | `lib/stake_api.py` | Shared with `bin/fusion_native.py` — one implementation, stdlib only |
| Frontend UI | `frontend/src/components/FusionPanel.tsx` | Group **🔴 Live** |
| Proxy | `frontend/vite.config.ts` | `/api` → `DASHBOARD_API_URL` (default `http://127.0.0.1:7374`) |
| Config | `frontend/src/lib/fusion.ts` | `currency` + `baseUrl` only (non-secret) |

The API key is **never persisted**: it lives in React component state, is sent
per request, and is dropped when the page reloads.

In production the backend runs on an **Android phone under Termux** (see
`docs/DEPLOY_LIGHTSAIL.md`). Dependencies there are pinned to **FastAPI 0.115.6 +
pydantic 1.x**, because pydantic v2 has no Android wheel and would have to
compile `pydantic-core` from Rust.

## Running it

Easiest — one command starts both sides (installs deps, frees stuck ports,
opens the browser, Ctrl+C stops everything):

```bash
cd dice-dashboard
start.bat                   # Windows (or ./start.sh on Linux/WSL/macOS)
start.bat -Sim              # frontend only, no real-bet backend
```

Manual alternative:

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

### Running on the Termux phone (production)

```bash
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16
export SVDIR="$PREFIX/var/service"    # non-login SSH shells need this
sv status dice-api                    # run: dice-api: (pid N) …
sv down dice-api && sv up dice-api    # restart
tail -f ~/dice-lab/logs/service/current
```

- App root `~/dice-lab` (`dice-dashboard/backend/live_api.py`, `lib/stake_api.py`,
  `config/fusion.env`), bound to `0.0.0.0:7374`, reached only over Tailscale.
- runit restarts the process if it dies; `termux-wake-lock` is taken inside the
  service so Android does not freeze it.
- Push code updates from the PC: `bash dice-dashboard/deploy/termux-sync.sh`
  (never overwrites the phone's `config/fusion.env`). First-time setup or a
  rebuilt phone: pipe `dice-dashboard/deploy/termux-setup.sh` over ssh (deps +
  runit service + Termux:Boot hook, idempotent).
- After a phone reboot the service returns when Termux is opened; install
  **Termux:Boot** (F-Droid) for zero-touch start via
  `~/.termux/boot/10-dice-lab.sh`.

## Monitor tab (SIM / LIVE)

The 💎 Fusion Bot monitor has two run modes:

| Mode | What 🚀 Run does | Source of the rounds |
|------|------------------|----------------------|
| SIM (default) | runs the engine in the browser | `frontend/src/lib/fusion.ts` |
| LIVE | `POST /api/fusion/live/run` | real Stake bets, then replayed on screen |

Monitor features:

- **🎯 Stop on Hit** — stops on the first winning round. In LIVE it is also sent
  to the backend (`stopOnHit`), so the server stops betting immediately.
- **Display panel** (hamburger, right edge) — presets (Core / Risk / Money /
  Session) plus per-metric toggles, persisted in `localStorage`
  (`dice-lab-fusion-metrics`). The KPI grid is fixed at **4 columns × 2 rows**,
  so at most **8** values can be shown; toggles stay disabled at the cap.
- **Balance readout** — large, green on profit, red on loss.
- **⛶ Fullscreen** on the equity chart — expands to the whole viewport. Its stat
  strip uses the same 8 selected values (Start / Wins / Losses included), so
  the panel controls both views (Esc closes).
- **Bet information** — click any roll chip in the fullscreen strip, the big
  live roll, or a row in the Live Roll list to inspect one round: roll vs
  target, chance, bet, payout, P/L, balance, equity. LIVE rounds also carry
  the Stake `betId` and `nonce` returned by the bet mutation (SIM rounds have
  no bet id).

## Endpoints

### `GET /api/health`
```json
{ "status": "ok", "service": "dice-dashboard-live-api" }
```

### `GET /api/fusion/config`

Read-only view of `config/fusion.env` (`FUSION_CONFIG` overrides the path).
Only whitelisted, non-secret keys are returned — the live `STAKE_API_KEY`
never leaves the server.

```json
{
  "ok": true,
  "path": "config/fusion.env",
  "mtime": 1796088279.68,
  "keys": 33,
  "config": { "startBalance": 70.88530943, "mainMode": 2, "enableVault": false }
}
```

The 💎 Fusion tab calls this on mount and on **⟳ fusion.env**; the Monitor tab
force re-reads it before every SIM and every LIVE run, so it never runs on a
stale snapshot.

### `POST /api/fusion/config`

Writes whitelisted, non-secret fields back into `config/fusion.env` — the SSOT
file used by the live engine.

```json
{ "config": { "maxRounds": 20000, "stopProfit": 0.55 } }
```

```json
{ "ok": true, "written": 2, "valid": 2, "path": "config/fusion.env", "config": { ... } }
```

Behaviour:

- Only keys in `_FUSION_ENV_MAP` (dashboard field → env key) are writable.
- Secret keys are rejected by pattern (`API_KEY`/`TOKEN`/`SECRET`/…), so a
  browser can never overwrite `STAKE_API_KEY`.
- The file is rewritten **atomically** (temp file + replace) and keeps its line
  order, sections and inline Thai comments.
- Values that already match are skipped, so saving the whole form does not churn
  the file (`written: 0` when nothing changed).
- Floats go through `repr()`, ints through `str(int(float(x)))`, bools as `1`/`0`.

The panel debounces edits ~600 ms, the **Save → fusion.env** button writes
immediately, and presets/reset write immediately. Status shows
`saving… / Saved <time> / error`.

### Named strategies

A **strategy** is a named snapshot of the full `FusionConfig`. It is stored in
`config/strategies.json` beside `fusion.env` (same directory → same backup,
`termux-sync.sh` never touches it), and mirrored in the browser's
`localStorage` as an offline fallback.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/fusion/strategies` | List `{ name, createdAt, updatedAt, config }` |
| `POST` | `/api/fusion/strategies` | Upsert `{ "name": "...", "config": { ... } }` |
| `DELETE` | `/api/fusion/strategies/{name}` | Delete by name (URL-encoded) |

Behaviour:

- The name is the key: posting an existing name updates it.
- Values pass through the same whitelist/sanitizer as `fusion.env`, so
  `STAKE_API_KEY` and unknown fields can never be stored.
- Names are 1–60 chars and cannot contain `/` or `\`.
- Writes are atomic; a missing/corrupt file reads as an empty list.
- All three responses include the full `strategies` list, so the UI updates
  without a second request.

In the 💎 Fusion tab, **💾 Save current** stores the values on screen under the
typed name; clicking a chip loads that snapshot **and writes it to
`fusion.env`** (the engine's SSOT), so the next SIM/LIVE round uses it. A
`● modified` hint appears when the form drifts from the loaded strategy.
If `/api` is down, saves go to `localStorage` + a pending queue and are pushed
on the next successful **⟳** refresh.

```bash
curl -s https://32-236-222-3.sslip.io/api/fusion/strategies
curl -s -X POST https://32-236-222-3.sslip.io/api/fusion/strategies \
  -H 'Content-Type: application/json' \
  -d '{"name":"Vault-5%","config":{"mainMode":2,"enableVault":true}}'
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
  "stopLoss": 0,
  "stopOnHit": false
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
  "reason": null,
  "rolls": [ { "round": 1, "bet": 0.0001, "chance": 50, "roll": 71.4, "won": true, "pnl": 0.0001, "balance": 0.00303748 } ]
}
```

Failure: `{ "ok": false, "error": "Bet error: ...", "error_type": "..." }`

`reason` is `null` when the loop ran all requested rounds, otherwise one of
`stop on hit`, `profit target hit`, `loss limit hit`, or
`balance below minimum bet`.

`rolls` is truncated to the first 20 entries in the response.

## Safety limits (server-side, not just UI)

| Limit | Value |
|-------|-------|
| Rounds per call | clamped to `1..50` |
| Bet size | clamped to the currency minimum from `STAKE_MIN_BETS` |
| Chance | clamped to `0.01..98` |
| Stop profit / loss | percentage of starting balance; loss disabled by default |
| Stop on hit | `stopOnHit: true` ends the loop on the first winning round |
| Balance | bet is clamped to available balance; loop stops below the minimum bet |
| Bind address | loopback locally (`127.0.0.1`); the phone binds `0.0.0.0` but only Tailscale + Caddy can reach port 7374 |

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
