/**
 * Fusion Auto-Calculation Logic Test Suite
 * 
 * Tests all auto-calculation formulas:
 * 1. Auto Base Bet (dynamic based on capital and divisor)
 * 2. Auto Allowed Losses (based on chance and risk alpha)
 * 3. Auto Loss Multiplier (based on chance, bonus%, house edge)
 * 
 * Run with: node dice-dashboard/tests/test-fusion-auto-calc.mjs
 */

// Inline implementations (no external imports)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ══════════════════════════════════════════════════════════════════
// FORMULA IMPLEMENTATIONS (for verification)
// ══════════════════════════════════════════════════════════════════

function _payoutFor(chancePct, houseEdge) {
  const cd = clamp(chancePct / 100, 0.0001, 0.9999);
  let payout = houseEdge > 0 ? (1 - houseEdge / 100) / cd : 0.99 / cd;
  if (payout <= 1) payout = 1.0001;
  return payout;
}

function _multiplierFor(chancePct, bonusPct, useHouseEdge, houseEdge) {
  const payout = _payoutFor(chancePct, useHouseEdge ? houseEdge : 0);
  return 1 + (1 + bonusPct / 100) / (payout - 1);
}

function _divisorByMul(mul, losses) {
  if (mul <= 1) return Math.max(1, losses);
  let total = 0;
  let term = 1;
  for (let i = 0; i < losses; i += 1) {
    total += term;
    term *= mul;
    if (!Number.isFinite(total)) return Number.POSITIVE_INFINITY;
  }
  return total;
}

function _allowedLossesFor(chancePct, alpha) {
  const p = clamp(chancePct / 100, 0.0001, 0.9999);
  const q = 1 - p;
  if (q >= 1) return 999;
  return Math.max(3, Math.ceil(Math.log(alpha) / Math.log(q)));
}

function _fmtMoney(v) {
  const a = Math.abs(v);
  let s;
  if (a >= 1000) s = v.toFixed(2);
  else if (a >= 1) s = v.toFixed(4);
  else if (a >= 0.01) s = v.toFixed(6);
  else s = v.toFixed(8);
  const [int, dec = ''] = s.split('.');
  const trimmed = dec.replace(/0+$/, '');
  return trimmed.length >= 2 ? `${int}.${trimmed}` : `${int}.${(dec + '00').slice(0, 2)}`;
}

// ══════════════════════════════════════════════════════════════════
// TEST SECTION 1: FORMULA UNIT TESTS
// ══════════════════════════════════════════════════════════════════

console.log('🔷'.repeat(35));
console.log('SECTION 1: FORMULA UNIT TESTS');
console.log('🔷'.repeat(35));

const formulaTests = [
  // Test allowedLossesFor
  { name: 'Allowed Losses - High chance (98%)', fn: () => _allowedLossesFor(98, 0.001), expected: 3, tolerance: 0 },
  { name: 'Allowed Losses - Medium chance (49.5%)', fn: () => _allowedLossesFor(49.5, 0.001), expected: 10, tolerance: 2 },
  { name: 'Allowed Losses - Low chance (0.5%)', fn: () => _allowedLossesFor(0.5, 0.001), expected: 1300, tolerance: 100 },
  { name: 'Allowed Losses - Very low alpha (0.0001)', fn: () => _allowedLossesFor(1, 0.0001), expected: 920, tolerance: 50 },
  
  // Test payoutFor
  { name: 'Payout - 49.5% chance, no HE', fn: () => _payoutFor(49.5, 0), expected: 2.0, tolerance: 0.01 },
  { name: 'Payout - 49.5% chance, 1% HE', fn: () => _payoutFor(49.5, 1), expected: 2.0, tolerance: 0.01 },
  { name: 'Payout - 1% chance, 1% HE', fn: () => _payoutFor(1, 1), expected: 99, tolerance: 1 },
  
  // Test multiplierFor
  { name: 'Multiplier - 49.5% chance, no bonus, no HE', fn: () => _multiplierFor(49.5, 0, false, 1), expected: 2.0, tolerance: 0.1 },
  { name: 'Multiplier - 49.5% chance, 10% bonus, no HE', fn: () => _multiplierFor(49.5, 10, false, 1), expected: 2.1, tolerance: 0.01 },
  { name: 'Multiplier - 1% chance, 10% bonus, 1% HE (Mode 2)', fn: () => _multiplierFor(1, 10, true, 1), expected: 1.0112, tolerance: 0.001 },
  
  // Test divisorByMul
  { name: 'Divisor - 2x multiplier, 10 losses', fn: () => _divisorByMul(2, 10), expected: 1023, tolerance: 1 },
  { name: 'Divisor - 1.05x multiplier, 50 losses', fn: () => _divisorByMul(1.05, 50), expected: 209, tolerance: 5 },
  { name: 'Divisor - 1.1x multiplier, 100 losses', fn: () => _divisorByMul(1.1, 100), expected: 137796, tolerance: 100 },
  { name: 'Divisor - 1x multiplier (edge case)', fn: () => _divisorByMul(1, 10), expected: 10, tolerance: 0 },
  { name: 'Divisor - 1.5x multiplier, 20 losses', fn: () => _divisorByMul(1.5, 20), expected: 6649, tolerance: 10 },
];

console.log('\n📊 Formula Test Results:\n');
let passedFormulas = 0;
let failedFormulas = [];

for (const test of formulaTests) {
  const result = test.fn();
  const withinTolerance = Math.abs(result - test.expected) <= test.tolerance;
  const status = withinTolerance ? '✅' : '❌';
  
  if (withinTolerance) {
    passedFormulas++;
  } else {
    failedFormulas.push({ name: test.name, result, expected: test.expected });
  }
  
  const resultStr = typeof result === 'number' && result > 100 
    ? result.toFixed(0) 
    : result.toFixed(4);
  const expectedStr = typeof test.expected === 'number' && test.expected > 100 
    ? test.expected.toString() 
    : test.expected.toFixed(4);
    
  console.log(`  ${status} ${test.name.padEnd(55)} Got: ${resultStr.padStart(12)} Expected: ${expectedStr.padStart(12)}`);
}

console.log(`\nFormula Tests: ${passedFormulas}/${formulaTests.length} passed`);

// ══════════════════════════════════════════════════════════════════
// TEST SECTION 2: BASE BET CALCULATION SCENARIOS
// ══════════════════════════════════════════════════════════════════

console.log('\n' + '🔷'.repeat(35));
console.log('SECTION 2: BASE BET CALCULATION SCENARIOS');
console.log('🔷'.repeat(35));

function calculateBaseBet(capital, chance, bonusPct, useHe, houseEdge, allowedLosses, minBet) {
  const mul = _multiplierFor(chance, bonusPct, useHe, houseEdge);
  const d = _divisorByMul(mul, allowedLosses);
  const base = Number.isFinite(d) && d > 0 ? Math.max(capital / d, minBet) : minBet;
  return { base, mul, d };
}

const baseBetScenarios = [
  // Mode 1 scenarios (Wager + Recovery) - typically uses manual base bet
  { name: 'Mode 1: Manual base bet', capital: 100, mode: 1, autoBase: false, manualBase: 0.01, chance: 98, bonus: 10, he: 1, losses: 10, minBet: 0.001 },
  { name: 'Mode 1: Auto base bet (high chance)', capital: 100, mode: 1, autoBase: true, manualBase: 0, chance: 98, bonus: 10, he: 1, losses: 3, minBet: 0.001 },
  
  // Mode 2 scenarios (Profit Focus) - uses auto calculation
  { name: 'Mode 2: Low chance (0.5%), default bonus', capital: 100, mode: 2, autoBase: true, manualBase: 0, chance: 0.5, bonus: 10, he: 1, losses: 1300, minBet: 0.001 },
  { name: 'Mode 2: Low chance (0.5%), high bonus (20%)', capital: 100, mode: 2, autoBase: true, manualBase: 0, chance: 0.5, bonus: 20, he: 1, losses: 1300, minBet: 0.001 },
  { name: 'Mode 2: Low chance (1%), 10% bonus', capital: 100, mode: 2, autoBase: true, manualBase: 0, chance: 1, bonus: 10, he: 1, losses: 700, minBet: 0.001 },
  { name: 'Mode 2: Low chance (2%), 10% bonus', capital: 100, mode: 2, autoBase: true, manualBase: 0, chance: 2, bonus: 10, he: 1, losses: 350, minBet: 0.001 },
  
  // Large capital
  { name: 'Mode 2: Large capital (10000), low chance', capital: 10000, mode: 2, autoBase: true, manualBase: 0, chance: 0.5, bonus: 10, he: 1, losses: 1300, minBet: 0.001 },
  
  // Small capital (sub-1 for DOGE)
  { name: 'Mode 2: Small capital (10 DOGE)', capital: 10, mode: 2, autoBase: true, manualBase: 0, chance: 1, bonus: 10, he: 1, losses: 700, minBet: 0.001 },
];

console.log('\n🎯 Base Bet Scenarios:\n');
for (const s of baseBetScenarios) {
  const { base, mul, d } = calculateBaseBet(
    s.capital, s.chance, s.bonus, s.mode === 2, s.he, s.losses, s.minBet
  );
  
  const useHe = s.mode === 2 ? 'YES' : 'NO';
  const algo = s.autoBase ? 'AUTO' : 'MANUAL';
  
  console.log(`  ${s.name}`);
  console.log(`     Capital: ${_fmtMoney(s.capital)} | Mode: ${s.mode} | Calc: ${algo} | House Edge: ${useHe}`);
  console.log(`     Chance: ${s.chance}% | Bonus: ${s.bonus}% | Allowed Losses: ${s.losses}`);
  console.log(`     → Multiplier: ${mul.toFixed(6)}x | Divisor: ${Number.isFinite(d) ? d.toFixed(0) : '∞'}`);
  console.log(`     → Base Bet: ${_fmtMoney(base)} (${(base / s.capital * 100).toFixed(4)}% of capital)`);
  console.log();
}

// ══════════════════════════════════════════════════════════════════
// TEST SECTION 3: EDGE CASES & VALIDATION
// ══════════════════════════════════════════════════════════════════

console.log('🔷'.repeat(35));
console.log('SECTION 3: EDGE CASES & VALIDATION');
console.log('🔷'.repeat(35));

const edgeCases = [
  // Extreme values
  { name: 'Extreme: 0.01% chance', fn: () => _allowedLossesFor(0.01, 0.001), check: (v) => v > 600 },
  { name: 'Extreme: 0.01% chance, 50% risk', fn: () => _allowedLossesFor(0.01, 0.5), check: (v) => v > 6000 && v < 8000 },
  { name: 'Extreme: 98% chance (near max)', fn: () => _allowedLossesFor(98, 0.001), check: (v) => v === 3 },
  { name: 'Extreme: Large multiplier (5x), 10 losses', fn: () => _divisorByMul(5, 10), check: (v) => v > 1000000 },
  { name: 'Edge: Multiplier barely > 1', fn: () => _divisorByMul(1.001, 1000), check: (v) => v > 1000 && v < 3000 },
  
  // Safety checks
  { name: 'Safety: Payout at minimum chance', fn: () => _payoutFor(0.01, 1), check: (v) => v > 9000 },
  { name: 'Safety: Multiplier with 0% bonus', fn: () => _multiplierFor(1, 0, true, 1), check: (v) => v > 1 && v < 2 },
  { name: 'Safety: Divisor with exactly 1.0', fn: () => _divisorByMul(1, 100), check: (v) => v === 100 },
];

console.log('\n🛡️ Edge Case Results:\n');
let passedEdges = 0;
for (const test of edgeCases) {
  const result = test.fn();
  const passed = test.check(result);
  const status = passed ? '✅' : '❌';
  if (passed) passedEdges++;
  
  const resultStr = result > 1000000 
    ? result.toExponential(2) 
    : (result > 100 ? result.toFixed(0) : result.toFixed(6));
  console.log(`  ${status} ${test.name.padEnd(40)} Result: ${resultStr.padStart(15)}`);
}

console.log(`\nEdge Cases: ${passedEdges}/${edgeCases.length} passed`);

// ══════════════════════════════════════════════════════════════════
// TEST SECTION 4: INTEGRATION TESTS
// ══════════════════════════════════════════════════════════════════

console.log('\n' + '🔷'.repeat(35));
console.log('SECTION 4: INTEGRATION TESTS (Full Simulations)');
console.log('🔷'.repeat(35));

// Inline fusion engine for testing (same as vault test)
function randomChance(cfg) {
  return cfg.chanceMin + Math.random() * (cfg.chanceMax - cfg.chanceMin);
}

function createFusionStateInline(cfg) {
  const s = {
    round: 0, balance: cfg.startBalance, vault: 0,
    sessionStart: cfg.startBalance, originalCycleBalance: cfg.startBalance,
    cycleStartBalance: cfg.startBalance, profitCycleStart: cfg.startBalance,
    mode: cfg.mainMode === 1 ? 'WAGER' : 'PROFIT',
    chance: cfg.mainMode === 1 ? cfg.wagerChance : (cfg.autoChance ? cfg.chanceMin : cfg.chanceFixed),
    nextBet: cfg.minBet, baseBet: cfg.minBet, divisor: 1,
    lossMul: cfg.manualLossMul, allowedLosses: cfg.autoCalAllowedLoss 
      ? _allowedLossesFor(cfg.mainMode === 1 ? cfg.wagerChance : cfg.chanceFixed, cfg.riskAlpha)
      : cfg.allowedLosses,
    consecutiveLosses: 0, lossStreak: 0, maxLossStreak: 0,
    wins: 0, losses: 0, wagered: 0,
    wagerCycleStart: cfg.startBalance, wagerBaseBet: cfg.minBet, wagerLossAmount: 0,
    peak: cfg.startBalance, maxDrawdown: 0,
    equity: [cfg.startBalance], rolls: [], lastRoll: null, reason: null,
  };
  
  if (s.mode === 'WAGER') {
    s.wagerBaseBet = cfg.autoCalBaseBet
      ? Math.max(s.balance * (cfg.wagerBetPct / 100), cfg.minBet)
      : Math.max(cfg.manualBaseBet, cfg.minBet);
    s.nextBet = s.wagerBaseBet;
  } else {
    updateBaseInline(s, cfg);
    s.nextBet = Math.max(s.baseBet, cfg.minBet);
  }
  
  return s;
}

function updateBaseInline(s, cfg, activeChance) {
  const ref = activeChance ?? (cfg.autoChance ? cfg.chanceMin : cfg.chanceFixed);
  s.allowedLosses = cfg.autoCalAllowedLoss
    ? _allowedLossesFor(ref, cfg.riskAlpha)
    : cfg.allowedLosses;
  
  const useHe = cfg.mainMode === 2;
  const effMul = cfg.autoCalLossMul
    ? _multiplierFor(ref, cfg.riskBonusPct, useHe, cfg.houseEdge)
    : cfg.manualLossMul;
  s.lossMul = effMul;
  
  if (cfg.autoCalBaseBet) {
    const d = _divisorByMul(effMul, s.allowedLosses);
    s.divisor = d;
    const capitalBase = cfg.enableVault ? s.originalCycleBalance : s.cycleStartBalance;
    s.baseBet = Number.isFinite(d) && d > 0 ? Math.max(capitalBase / d, cfg.minBet) : cfg.minBet;
  } else {
    s.baseBet = Math.max(cfg.manualBaseBet, cfg.minBet);
    s.divisor = 1;
  }
  if (s.baseBet < cfg.minBet) s.baseBet = cfg.minBet;
}

function stepFusionInline(s, cfg) {
  if (s.round >= cfg.maxRounds) return 'max rounds';
  if (s.balance <= cfg.minBet) return 'balance exhausted';
  
  s.round++;
  const bet = Math.min(s.nextBet, s.balance);
  const chance = s.chance;
  const roll = Math.round(Math.random() * 9999) / 100;
  const target = 100 - chance;
  const win = roll >= target;
  const payout = _payoutFor(chance, cfg.houseEdge);
  const pnl = win ? bet * (payout - 1) : -bet;
  
  s.balance += pnl;
  s.wagered += bet;
  
  if (win) {
    s.wins++;
    s.lossStreak = 0;
    s.consecutiveLosses = 0;
    
    if (s.mode === 'WAGER') {
      s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet);
      s.chance = cfg.wagerChance;
    } else {
      if (cfg.autoChance && cfg.randomOnWin) s.chance = randomChance(cfg);
      else s.chance = cfg.chanceFixed;
      
      // 🔴 KEY TEST: Update base with auto-calculated values
      updateBaseInline(s, cfg, s.chance);
      s.nextBet = Math.max(s.baseBet, cfg.minBet);
      
      const cp = s.balance - s.originalCycleBalance;
      if (cp > 0) {
        if (cfg.enableVault) {
          s.vault += cp;
          s.balance = s.originalCycleBalance;
          s.cycleStartBalance = s.originalCycleBalance;
        } else {
          s.originalCycleBalance = s.balance;
          s.cycleStartBalance = s.balance;
        }
        updateBaseInline(s, cfg, s.chance);
        s.nextBet = Math.max(s.baseBet, cfg.minBet);
      }
    }
  } else {
    s.losses++;
    s.lossStreak++;
    s.consecutiveLosses++;
    s.maxLossStreak = Math.max(s.maxLossStreak, s.lossStreak);
    
    if (s.mode === 'WAGER') {
      const cycleLoss = s.wagerCycleStart - s.balance;
      const lossPct = s.wagerCycleStart > 0 ? (cycleLoss / s.wagerCycleStart) * 100 : 0;
      if (cfg.mainMode === 1 && lossPct >= cfg.lossCutPct) {
        s.wagerLossAmount = cycleLoss;
        s.mode = 'PROFIT';
        s.lossStreak = 0;
        s.consecutiveLosses = 0;
        s.profitCycleStart = s.balance;
        s.cycleStartBalance = s.balance;
        s.chance = cfg.autoChance ? randomChance(cfg) : cfg.chanceFixed;
        updateBaseInline(s, cfg, s.chance);
        s.nextBet = Math.max(s.baseBet, cfg.minBet);
      } else {
        s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet);
        s.chance = cfg.wagerChance;
      }
    } else {
      if (cfg.autoChance && cfg.randomOnLose) s.chance = randomChance(cfg);
      
      const useHe = cfg.mainMode === 2;
      const mul = cfg.autoCalLossMul
        ? _multiplierFor(s.chance, cfg.riskBonusPct, useHe, cfg.houseEdge)
        : cfg.manualLossMul;
      s.lossMul = mul;
      
      let newBet = bet * mul;
      if (newBet > s.balance) newBet = s.balance * 0.9;
      s.nextBet = Math.max(newBet, cfg.minBet);
      
      if (s.consecutiveLosses >= s.allowedLosses) {
        updateBaseInline(s, cfg, s.chance);
        s.consecutiveLosses = 0;
        s.nextBet = Math.max(s.baseBet, cfg.minBet);
      }
    }
  }
  
  if (s.nextBet < cfg.minBet) s.nextBet = cfg.minBet;
  
  const totalPnl = cfg.enableVault
    ? s.vault + (s.balance - s.originalCycleBalance)
    : s.balance - s.sessionStart;
  const ratio = s.sessionStart > 0 ? totalPnl / s.sessionStart : 0;
  
  if (cfg.stopProfit > 0 && ratio >= cfg.stopProfit) return 'profit target hit';
  if (cfg.stopLoss > 0 && ratio <= -cfg.stopLoss) return 'loss limit hit';
  
  return null;
}

// Test scenarios (JS object structure without TypeScript types)

const integrationTests = [
  {
    name: 'Mode 2 + Auto Base Bet + Auto Allowed Losses',
    cfg: {
      startBalance: 100, houseEdge: 1, maxRounds: 100, enableVault: false,
      mainMode: 2, autoCalBaseBet: true, manualBaseBet: 0.01,
      autoCalAllowedLoss: true, riskAlpha: 0.01, allowedLosses: 10,
      autoCalLossMul: true, manualLossMul: 1.05, riskBonusPct: 10,
      autoChance: false, chanceFixed: 0.5, chanceMin: 0.5, chanceMax: 18,
      minBet: 0.001, stopProfit: 1.0, stopLoss: 0,
    },
    expectedBehavior: 'Auto calculates base bet and allowed losses based on 0.5% chance',
    validations: (s, cfg) => {
      const expectedLosses = _allowedLossesFor(0.5, 0.01);
      const expectedMul = _multiplierFor(0.5, 10, true, 1);
      return [
        { pass: s.allowedLosses === expectedLosses, msg: `Allowed losses: got ${s.allowedLosses}, expected ${expectedLosses}` },
        { pass: Math.abs(s.lossMul - expectedMul) < 0.001, msg: `Loss multiplier: got ${s.lossMul.toFixed(6)}, expected ${expectedMul.toFixed(6)}` },
        { pass: s.baseBet > cfg.minBet, msg: `Base bet > min: got ${s.baseBet.toFixed(6)}` },
      ];
    }
  },
  {
    name: 'Mode 2 + Manual Base Bet (should ignore auto)',
    cfg: {
      startBalance: 100, houseEdge: 1, maxRounds: 50, enableVault: false,
      mainMode: 2, autoCalBaseBet: false, manualBaseBet: 0.05,
      autoCalAllowedLoss: true, riskAlpha: 0.001, allowedLosses: 10,
      autoCalLossMul: true, manualLossMul: 1.05, riskBonusPct: 10,
      autoChance: false, chanceFixed: 1, chanceMin: 0.5, chanceMax: 18,
      minBet: 0.001, stopProfit: 1.0, stopLoss: 0,
    },
    expectedBehavior: 'Uses manual base bet (0.05) instead of calculated value',
    validations: (s, cfg) => [
      { pass: Math.abs(s.baseBet - 0.05) < 0.0001, msg: `Manual base bet used: got ${s.baseBet.toFixed(6)}, expected 0.05` },
      { pass: s.divisor === 1, msg: `Divisor should be 1 for manual: got ${s.divisor}` },
    ]
  },
  {
    name: 'Mode 2 + Auto Chance (randomized)',
    cfg: {
      startBalance: 100, houseEdge: 1, maxRounds: 50, enableVault: false,
      mainMode: 2, autoCalBaseBet: true,
      autoCalAllowedLoss: true, riskAlpha: 0.01, allowedLosses: 10,
      autoCalLossMul: true, manualLossMul: 1.05, riskBonusPct: 10,
      autoChance: true, chanceFixed: 1, chanceMin: 0.5, chanceMax: 2,
      randomOnWin: true, randomOnLose: false,
      minBet: 0.001, stopProfit: 1.0, stopLoss: 0,
    },
    expectedBehavior: 'Randomizes chance between 0.5% and 2%, recalculates base bet each time',
    validations: (s, cfg) => [
      { pass: s.chance >= cfg.chanceMin && s.chance <= cfg.chanceMax, msg: `Chance in range: got ${s.chance.toFixed(2)}%` },
    ]
  },
  {
    name: 'Mode 2 + High Risk Alpha (more conservative)',
    cfg: {
      startBalance: 100, houseEdge: 1, maxRounds: 100, enableVault: false,
      mainMode: 2, autoCalBaseBet: true,
      autoCalAllowedLoss: true, riskAlpha: 0.5, allowedLosses: 10, // 50% risk!
      autoCalLossMul: true, manualLossMul: 1.05, riskBonusPct: 10,
      autoChance: false, chanceFixed: 1, chanceMin: 0.5, chanceMax: 18,
      minBet: 0.001, stopProfit: 1.0, stopLoss: 0,
    },
    expectedBehavior: 'High risk alpha = fewer allowed losses = higher base bet',
    validations: (s, cfg) => {
      const highRiskLosses = _allowedLossesFor(1, 0.5); // ~6-7 losses
      const lowRiskLosses = _allowedLossesFor(1, 0.001); // ~10 losses
      return [
        { pass: s.allowedLosses < lowRiskLosses, msg: `High risk alpha reduces losses: got ${s.allowedLosses} (low risk would be ${lowRiskLosses})` },
        { pass: s.allowedLosses === highRiskLosses, msg: `Allowed losses match calculation: ${s.allowedLosses}` },
      ];
    }
  },
  {
    name: 'Mode 2 + Vault + Auto Recalculation',
    cfg: {
      startBalance: 100, houseEdge: 1, maxRounds: 100, enableVault: true,
      mainMode: 2, autoCalBaseBet: true,
      autoCalAllowedLoss: true, riskAlpha: 0.01, allowedLosses: 10,
      autoCalLossMul: true, manualLossMul: 1.05, riskBonusPct: 10,
      autoChance: false, chanceFixed: 0.5, chanceMin: 0.5, chanceMax: 18,
      minBet: 0.001, stopProfit: 0.3, stopLoss: 0,
    },
    expectedBehavior: 'After vault deposit, base bet recalculated using original cycle balance',
    validations: (s, cfg) => [
      { pass: s.originalCycleBalance === cfg.startBalance, msg: `Original cycle preserved: ${s.originalCycleBalance}` },
      { pass: s.vault >= 0, msg: `Vault exists: ${s.vault.toFixed(6)}` },
      { pass: s.balance <= cfg.startBalance + 0.01, msg: `Working balance ≤ original: ${s.balance.toFixed(6)}` },
    ]
  },
];

console.log('\n🔄 Running Integration Tests...\n');

let passedIntegration = 0;
let totalValidations = 0;
let passedValidations = 0;

for (const test of integrationTests) {
  console.log(`\n${'─'.repeat(70)}`);
  console.log(`🧪 ${test.name}`);
  console.log(`Expected: ${test.expectedBehavior}`);
  console.log('─'.repeat(70));
  
  // Run simulation
  Math.random = (function(seed) {
    return function() {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
  })(12345);
  
  const state = createFusionStateInline(test.cfg);
  let stopReason = null;
  let rounds = 0;
  const maxRounds = test.cfg.maxRounds;
  
  // Initial validation
  console.log(`  Initial state:`);
  console.log(`    Allowed Losses: ${state.allowedLosses}`);
  console.log(`    Loss Multiplier: ${state.lossMul.toFixed(6)}x`);
  console.log(`    Divisor: ${Number.isFinite(state.divisor) ? state.divisor.toFixed(0) : '∞'}`);
  console.log(`    Base Bet: ${_fmtMoney(state.baseBet)}`);
  console.log(`    Calc Mode: ${test.cfg.autoCalBaseBet ? 'AUTO' : 'MANUAL'}`);
  
  // Run for a few rounds
  while (rounds < maxRounds && !stopReason && rounds < 50) {
    const prevAllowed = state.allowedLosses;
    const prevMul = state.lossMul;
    const prevBase = state.baseBet;
    
    stopReason = stepFusionInline(state, test.cfg);
    rounds = state.round;
    
    // Detect recalculations
    if (state.allowedLosses !== prevAllowed) {
      console.log(`  📊 Round ${state.round}: Allowed losses recalculated: ${prevAllowed} → ${state.allowedLosses}`);
    }
    if (Math.abs(state.lossMul - prevMul) > 0.0001) {
      console.log(`  📊 Round ${state.round}: Loss multiplier updated: ${prevMul.toFixed(6)} → ${state.lossMul.toFixed(6)}`);
    }
    if (Math.abs(state.baseBet - prevBase) > 0.0001) {
      console.log(`  📊 Round ${state.round}: Base bet updated: ${_fmtMoney(prevBase)} → ${_fmtMoney(state.baseBet)}`);
    }
  }
  
  // Run validations
  const results = test.validations(state, test.cfg);
  console.log(`\n  Validations:`);
  let testPassed = true;
  for (const r of results) {
    const status = r.pass ? '✅' : '❌';
    if (!r.pass) testPassed = false;
    console.log(`    ${status} ${r.msg}`);
    totalValidations++;
    if (r.pass) passedValidations++;
  }
  
  console.log(`\n  Final Results:`);
  console.log(`    Rounds: ${state.round} | Stop: ${stopReason || 'max rounds'}`);
  console.log(`    Balance: ${_fmtMoney(state.balance)} | Vault: ${_fmtMoney(state.vault)}`);
  console.log(`    Wins: ${state.wins} | Losses: ${state.losses} | Max Streak: ${state.maxLossStreak}`);
  
  if (testPassed) {
    passedIntegration++;
    console.log(`\n  ✅ TEST PASSED`);
  } else {
    console.log(`\n  ❌ TEST FAILED`);
  }
}

console.log(`\n${'='.repeat(70)}`);
console.log('📊 FINAL SUMMARY');
console.log('='.repeat(70));
console.log(`Formula Tests: ${passedFormulas}/${formulaTests.length}`);
console.log(`Edge Cases: ${passedEdges}/${edgeCases.length}`);
console.log(`Integration Tests: ${passedIntegration}/${integrationTests.length}`);
console.log(`Individual Validations: ${passedValidations}/${totalValidations}`);

const totalScore = passedFormulas + passedEdges + passedIntegration + Math.floor(passedValidations / 3);
const totalPossible = formulaTests.length + edgeCases.length + integrationTests.length + Math.floor(totalValidations / 3);

console.log(`\nOverall Score: ${totalScore}/${totalPossible}`);

if (passedFormulas === formulaTests.length && passedEdges === edgeCases.length && passedIntegration === integrationTests.length && passedValidations === totalValidations) {
  console.log('\n🎉 ALL CRITICAL TESTS PASSED!');
} else {
  console.log('\n⚠️ Some tests failed. Review output above.');
}

// ══════════════════════════════════════════════════════════════════
// RECOMMENDATION SUMMARY
// ══════════════════════════════════════════════════════════════════

console.log(`\n${'─'.repeat(70)}`);
console.log('💡 RECOMMENDED SETTINGS BY USE CASE');
console.log('─'.repeat(70));

const recommendations = [
  { scenario: 'Conservative (Low Risk)', 
    settings: 'chance: 2%, riskAlpha: 0.0001, bonus: 5%', 
    expected: 'More allowed losses, safer but slower growth' },
  { scenario: 'Aggressive (High Risk)', 
    settings: 'chance: 0.5%, riskAlpha: 0.01, bonus: 20%', 
    expected: 'Fewer allowed losses, higher base bet, faster but riskier' },
  { scenario: 'Balanced Mode 2', 
    settings: 'chance: 1%, riskAlpha: 0.001, bonus: 10%', 
    expected: 'Good balance between safety and growth' },
  { scenario: 'Vault Mode Accumulation', 
    settings: 'enableVault: true, stopProfit: 0.1', 
    expected: 'Takes profit frequently, compound vault separately' },
];

for (const rec of recommendations) {
  console.log(`\n🏷️  ${rec.scenario}`);
  console.log(`   Settings: ${rec.settings}`);
  console.log(`   Result: ${rec.expected}`);
}

console.log(`\n${'='.repeat(70)}`);

process.exit(
  passedFormulas === formulaTests.length &&
  passedEdges === edgeCases.length &&
  passedIntegration === integrationTests.length &&
  passedValidations === totalValidations ? 0 : 1,
);
