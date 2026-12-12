/**
 * Fusion min-bet cap regression test
 *
 * Bug: when the money-based base bet falls below MIN BET, the engine forces
 * MIN BET but kept the theoretical allowed-losses count (e.g. 699). The card
 * then showed a streak the balance could never survive (62/699).
 *
 * Fix: allowedLosses is capped by what MIN BET can actually survive.
 *
 * Imports the real engine (frontend/src/lib/fusion.ts).
 * Run with: npx tsx tests/test-fusion-minbet-cap.mjs
 */

import {
  DEFAULT_FUSION,
  affordableLosses,
  allowedLossesFor,
  createFusionState,
  divisorByMul,
} from '../frontend/src/lib/fusion.ts'

let pass = 0
let fail = 0
const check = (name, cond, extra = '') => {
  if (cond) {
    pass += 1
    console.log(`  ✅ ${name}`)
  } else {
    fail += 1
    console.log(`  ❌ ${name}${extra ? ` — ${extra}` : ''}`)
  }
}

console.log('\nFusion min-bet cap\n')

// ── 1. affordableLosses contract ────────────────────────────────────
{
  const bet = 0.001
  const mul = 1.006
  const capital = 0.056
  const n = affordableLosses(bet, mul, capital, 699)
  const ladder = divisorByMul(mul, n) * bet
  const next = divisorByMul(mul, n + 1) * bet
  console.log(`affordableLosses(${bet}, ${mul}, ${capital}) = ${n}`)
  check('ladder fits the capital', ladder <= capital, `${ladder} > ${capital}`)
  check('one more loss busts the capital', next > capital, `${next} <= ${capital}`)
  check('bounded by the cap', n <= 699)
  check('flat multiplier behaves like floor(capital/bet)', affordableLosses(0.01, 1, 0.056, 999) === 5)
  check('zero capital -> 1', affordableLosses(0.01, 2, 0, 999) === 1)
  check('zero bet -> 1', affordableLosses(0, 2, 1, 999) === 1)
}

// ── 2. engine: base bet below MIN BET gets capped streak ────────────
{
  const cfg = {
    ...DEFAULT_FUSION,
    startBalance: 0.056,
    mainMode: 2,
    enableVault: false,
    autoCalBaseBet: true,
    autoCalLossMul: false,
    manualLossMul: 1.006,
    autoCalAllowedLoss: true,
    riskAlpha: 0.01,
    minBet: 0.001,
    autoChance: false,
    chanceFixed: 0.66,
    chanceMin: 0.66,
    chanceMax: 0.66,
    maxRounds: 300,
  }
  const s = createFusionState(cfg)
  const theoretical = allowedLossesFor(0.66, 0.01)
  console.log(`baseBet=${s.baseBet} minBet=${cfg.minBet} allowed=${s.allowedLosses} theoretical=${theoretical}`)

  check('base bet is floored at MIN BET', Math.abs(s.baseBet - cfg.minBet) < 1e-12)
  check('allowed losses capped below theoretical', s.allowedLosses < theoretical)
  check(
    'ladder at MIN BET fits the capital',
    divisorByMul(1.006, s.allowedLosses) * cfg.minBet <= s.cycleStartBalance,
  )
}

// ── 3. engine: no clamp -> theoretical count untouched ──────────────
{
  const cfg = {
    ...DEFAULT_FUSION,
    startBalance: 50,
    mainMode: 2,
    autoCalBaseBet: true,
    autoCalLossMul: false,
    manualLossMul: 1.006,
    autoCalAllowedLoss: true,
    riskAlpha: 0.01,
    minBet: 0.001,
    autoChance: false,
    chanceFixed: 0.66,
    chanceMin: 0.66,
    chanceMax: 0.66,
  }
  const s = createFusionState(cfg)
  const theoretical = allowedLossesFor(0.66, 0.01)
  console.log(`baseBet=${s.baseBet} allowed=${s.allowedLosses} theoretical=${theoretical}`)
  check('no cap when money-based bet clears MIN BET', s.allowedLosses === theoretical)
  check('base bet above MIN BET', s.baseBet > cfg.minBet)
}

// ── 4. manual base bet below MIN BET is also capped ─────────────────
{
  const cfg = {
    ...DEFAULT_FUSION,
    startBalance: 0.05,
    mainMode: 2,
    autoCalBaseBet: false,
    manualBaseBet: 0.001,
    autoCalLossMul: false,
    manualLossMul: 1.006,
    autoCalAllowedLoss: false,
    allowedLosses: 700,
    minBet: 0.002,
    autoChance: false,
  }
  const s = createFusionState(cfg)
  console.log(`manual baseBet=${s.baseBet} allowed=${s.allowedLosses} (was 700)`)
  check('manual base bet floored at MIN BET', Math.abs(s.baseBet - cfg.minBet) < 1e-12)
  check('manual mode also caps allowed losses', s.allowedLosses < 700)
  check(
    'manual ladder at MIN BET fits the capital',
    divisorByMul(1.006, s.allowedLosses) * s.baseBet <= s.cycleStartBalance,
  )
}

console.log(`\n${fail === 0 ? '✅ ALL PASS' : '❌ FAILURES'} — ${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
