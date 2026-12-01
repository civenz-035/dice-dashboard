# Fusion Engine Tests

Standalone test suites for the Fusion strategy math. No package manager, no
framework — plain Node scripts that print a PASS/FAIL summary and exit.

```bash
# Vault mode (Mode 1/2 × vault on/off) — self-contained port of the engine
node dice-dashboard/tests/test-fusion-vault.mjs

# Auto-calculation formulas (base bet, allowed losses, loss multiplier, chance)
node dice-dashboard/tests/test-fusion-auto-calc.mjs

# Same vault suite, but importing the real engine from the dashboard
# (requires ts-node: npm i -g ts-node)
npx ts-node dice-dashboard/tests/test-fusion-vault.ts
```

| File | Imports real engine? | Notes |
|------|----------------------|-------|
| `test-fusion-vault.mjs` | No (ported copy) | Runs with plain `node`. Canonical check. |
| `test-fusion-auto-calc.mjs` | No (ported copy) | Runs with plain `node`. |
| `test-fusion-vault.ts` | Yes (`../frontend/src/lib/fusion`) | Needs `ts-node`. Catches drift between the port and the app engine. |

> The `.mjs` files embed a copy of the engine math on purpose: they must run
> without a build step. If you change `frontend/src/lib/fusion.ts`, run the
> `.ts` variant too so the copy doesn't silently drift.

These are simulation-only tests. They never touch the Stake API, real balances,
or `config/fusion.env`.
