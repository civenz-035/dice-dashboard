import assert from 'node:assert/strict'
import {
  createAutomationState,
  clampBetForAutomation,
  evaluateAutomation,
  validateAutomationConfig,
} from '../frontend/src/lib/automationEngine.ts'
import { DEFAULT_AUTOMATION, cloneAutomationConfig } from '../frontend/src/lib/automation.ts'

function cfgWith(mutate) {
  const cfg = cloneAutomationConfig(DEFAULT_AUTOMATION)
  cfg.enabled = true
  mutate(cfg)
  return cfg
}

const results = []
function test(name, fn) {
  try {
    fn()
    results.push({ name, ok: true })
  } catch (e) {
    results.push({ name, ok: false, error: e })
  }
}

test('stop wins over reset on the same bet', () => {
  const cfg = cfgWith((c) => {
    c.reset.general.stopAfterBets = { enabled: true, value: 2 }
    c.reset.general.resetAfterBets = { enabled: true, value: 2 }
  })
  const s = createAutomationState(100)
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'none')
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'stop')
})

test('reset clears streak and does not fire on every later bet', () => {
  const cfg = cfgWith((c) => {
    c.reset.onLoss.resetAfterLossesInRow = { enabled: true, value: 2 }
  })
  const s = createAutomationState(100)
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'none')
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'reset')
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'none')
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'reset')
})

test('win breaks a loss streak', () => {
  const cfg = cfgWith((c) => {
    c.reset.onLoss.stopAfterLossesInRow = { enabled: true, value: 2 }
  })
  const s = createAutomationState(100)
  evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 })
  evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 1 })
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'none')
})

test('min/max bet clamps only when Auto is enabled', () => {
  const cfg = cfgWith((c) => {
    c.advanced.minMaxBet.minBet = { enabled: true, value: 2 }
    c.advanced.minMaxBet.maxBet = { enabled: true, value: 10 }
  })
  assert.equal(clampBetForAutomation(0.5, cfg), 2)
  assert.equal(clampBetForAutomation(25, cfg), 10)
  assert.equal(clampBetForAutomation(5, cfg), 5)
  const off = cloneAutomationConfig(cfg)
  off.enabled = false
  assert.equal(clampBetForAutomation(25, off), 25)
})

test('auto withdraw returns withdraw/tip action above upper limit', () => {
  const cfg = cfgWith((c) => {
    c.advanced.autoWithdraw.enabled = true
    c.advanced.autoWithdraw.upperLimit = { when: 'profit', isMoreThan: 5, then: 'withdraw' }
    c.advanced.autoWithdraw.lowerLimit = { when: 'profit', isLessThan: -50, then: 'stop' }
  })
  const s = createAutomationState(100)
  assert.equal(evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 6 }).type, 'withdraw')
})

test('lower limit stops when metric falls below threshold', () => {
  const cfg = cfgWith((c) => {
    c.advanced.autoWithdraw.enabled = true
    c.advanced.autoWithdraw.lowerLimit = { when: 'balance', isLessThan: 95, then: 'stop' }
  })
  const s = createAutomationState(100)
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 6, pnl: -6 }).type, 'stop')
})

test('disabled Auto still counts but never acts', () => {
  const cfg = cfgWith((c) => {
    c.enabled = false
    c.reset.general.stopAfterBets = { enabled: true, value: 1 }
  })
  const s = createAutomationState(100)
  assert.equal(evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 1 }).type, 'none')
  assert.equal(s.bets, 1)
})

test('total-bet stop survives a cycle reset', () => {
  const cfg = cfgWith((c) => {
    c.reset.general.stopAfterBets = { enabled: true, value: 4 }
    c.reset.general.resetAfterBets = { enabled: true, value: 2 }
  })
  const s = createAutomationState(100)
  evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 1 })
  assert.equal(evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 1 }).type, 'reset')
  evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 1 })
  assert.equal(evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 1 }).type, 'stop')
})

test('every-N-losses reset counter restarts after firing', () => {
  const cfg = cfgWith((c) => {
    c.reset.onLoss.resetAfterEveryLosses = { enabled: true, value: 2 }
  })
  const s = createAutomationState(100)
  evaluateAutomation(s, cfg, { won: true, bet: 1, pnl: 1 })
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'none')
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'reset')
  assert.equal(evaluateAutomation(s, cfg, { won: false, bet: 1, pnl: -1 }).type, 'none')
})

test('validation rejects zero thresholds and inverted min/max', () => {
  const bad = cfgWith((c) => {
    c.reset.general.stopAfterBets = { enabled: true, value: 0 }
    c.advanced.minMaxBet.minBet = { enabled: true, value: 10 }
    c.advanced.minMaxBet.maxBet = { enabled: true, value: 5 }
  })
  assert.ok(validateAutomationConfig(bad).length >= 2)
  assert.equal(validateAutomationConfig(DEFAULT_AUTOMATION).length, 0)
})

let failed = 0
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.name}`)
  else {
    failed += 1
    console.log(`FAIL  ${r.name}\n      ${r.error?.message ?? r.error}`)
  }
}
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
