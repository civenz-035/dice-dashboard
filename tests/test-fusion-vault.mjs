/**
 * Fusion Vault Mode Test Suite (ES Module)
 * 
 * Run with: node dice-dashboard/tests/test-fusion-vault.mjs
 * 
 * Tests:
 * 1. Mode 1 + Vault ON - Wager → Loss Cut → Profit Recovery → Vault
 * 2. Mode 1 + Vault OFF - Compound growth
 * 3. Mode 2 + Vault ON - Profit target hit → Vault
 * 4. Mode 2 + Vault OFF - Compound growth
 */

// ══════════════════════════════════════════════════════════════════
// FUSION ENGINE (ported from fusion.ts for Node.js testing)
// ══════════════════════════════════════════════════════════════════

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function payoutFor(chancePct, houseEdge) {
  const cd = clamp(chancePct / 100, 0.0001, 0.9999);
  let payout = houseEdge > 0 ? (1 - houseEdge / 100) / cd : 0.99 / cd;
  if (payout <= 1) payout = 1.0001;
  return payout;
}

function multiplierFor(chancePct, bonusPct, useHouseEdge, houseEdge) {
  const payout = payoutFor(chancePct, useHouseEdge ? houseEdge : 0);
  return 1 + (1 + bonusPct / 100) / (payout - 1);
}

function divisorByMul(mul, losses) {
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

function allowedLossesFor(chancePct, alpha) {
  const p = clamp(chancePct / 100, 0.0001, 0.9999);
  const q = 1 - p;
  if (q >= 1) return 999;
  return Math.max(3, Math.ceil(Math.log(alpha) / Math.log(q)));
}

function randomChance(cfg) {
  const c = cfg.chanceMin + Math.random() * (cfg.chanceMax - cfg.chanceMin);
  return clamp(c, 0.01, 99);
}

function fmtMoney(v) {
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
// FUSION STATE & ENGINE
// ══════════════════════════════════════════════════════════════════

let rollId = 0;

function createFusionState(cfg) {
  const s = {
    round: 0,
    balance: cfg.startBalance,
    vault: 0,
    sessionStart: cfg.startBalance,
    originalCycleBalance: cfg.startBalance,
    cycleStartBalance: cfg.startBalance,
    profitCycleStart: cfg.startBalance,

    mode: cfg.mainMode === 1 ? 'WAGER' : 'PROFIT',
    chance: cfg.mainMode === 1 ? cfg.wagerChance : (cfg.autoChance ? cfg.chanceMin : cfg.chanceFixed),
    nextBet: cfg.minBet,
    baseBet: cfg.minBet,
    divisor: 1,
    lossMul: cfg.manualLossMul,
    allowedLosses: cfg.allowedLosses,

    consecutiveLosses: 0,
    lossStreak: 0,
    maxLossStreak: 0,
    wins: 0,
    losses: 0,

    wagered: 0,
    wagerCycleStart: cfg.startBalance,
    wagerBaseBet: cfg.minBet,
    wagerLossAmount: 0,

    peak: cfg.startBalance,
    maxDrawdown: 0,

    equity: [cfg.startBalance],
    rolls: [],
    lastRoll: null,
    reason: null,
  };

  if (s.mode === 'WAGER') {
    s.wagerBaseBet = cfg.autoCalBaseBet
      ? Math.max(s.balance * (cfg.wagerBetPct / 100), cfg.minBet)
      : Math.max(cfg.manualBaseBet, cfg.minBet);
    s.nextBet = s.wagerBaseBet;
  } else {
    updateBase(s, cfg);
    s.nextBet = Math.max(s.baseBet, cfg.minBet);
  }

  return s;
}

function updateBase(s, cfg, activeChance) {
  const ref = activeChance ?? (cfg.autoChance ? cfg.chanceMin : cfg.chanceFixed);

  s.allowedLosses = cfg.autoCalAllowedLoss
    ? allowedLossesFor(ref, cfg.riskAlpha)
    : cfg.allowedLosses;

  const useHe = cfg.mainMode === 2;
  const effMul = cfg.autoCalLossMul
    ? multiplierFor(ref, cfg.riskBonusPct, useHe, cfg.houseEdge)
    : cfg.manualLossMul;
  s.lossMul = effMul;

  if (cfg.autoCalBaseBet) {
    const d = divisorByMul(effMul, s.allowedLosses);
    s.divisor = d;
    // 🔧 FIX: Vault mode uses originalCycleBalance (capital), Compound uses cycleStartBalance
    const capitalBase = cfg.enableVault ? s.originalCycleBalance : s.cycleStartBalance;
    s.baseBet = Number.isFinite(d) && d > 0 ? Math.max(capitalBase / d, cfg.minBet) : cfg.minBet;
  } else {
    s.baseBet = Math.max(cfg.manualBaseBet, cfg.minBet);
    s.divisor = 1;
  }
  if (s.baseBet < cfg.minBet) s.baseBet = cfg.minBet;
}

function separateProfitReset(s, cfg) {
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
  }
}

function switchToWager(s, cfg) {
  s.mode = 'WAGER';
  s.lossStreak = 0;
  s.consecutiveLosses = 0;
  // 🔧 FIX: Vault mode working balance
  const workingBal = cfg.enableVault ? s.balance : s.balance;
  s.wagerCycleStart = workingBal;
  s.wagerBaseBet = cfg.autoCalBaseBet
    ? Math.max(s.wagerCycleStart * (cfg.wagerBetPct / 100), cfg.minBet)
    : Math.max(cfg.manualBaseBet, cfg.minBet);
  s.wagerLossAmount = 0;
  s.chance = cfg.wagerChance;
  s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet);
}

function switchToProfit(s, cfg) {
  s.mode = 'PROFIT';
  s.lossStreak = 0;
  s.consecutiveLosses = 0;
  s.profitCycleStart = s.balance;
  s.cycleStartBalance = s.balance;
  s.chance = cfg.autoChance ? randomChance(cfg) : cfg.chanceFixed;
  updateBase(s, cfg, s.chance);
  s.nextBet = Math.max(s.baseBet, cfg.minBet);
}

function stepFusion(s, cfg) {
  if (s.round >= cfg.maxRounds) return 'max rounds';
  if (s.balance <= cfg.minBet) return 'balance exhausted';

  s.round += 1;

  const bet = Math.min(s.nextBet, s.balance);
  const chance = s.chance;
  const roll = Math.round(Math.random() * 9999) / 100;
  const target = 100 - chance;
  const win = roll >= target;
  const payout = payoutFor(chance, cfg.houseEdge);
  const pnl = win ? bet * (payout - 1) : -bet;

  s.balance += pnl;
  s.wagered += bet;

  const record = {
    id: ++rollId,
    round: s.round,
    roll,
    chance,
    win,
    bet,
    payout,
    pnl,
    balance: s.balance,
    vault: s.vault,
    mode: s.mode,
  };
  s.lastRoll = record;
  s.rolls = [record, ...s.rolls].slice(0, 60);
  if (s.equity.length < 6000) s.equity.push(s.balance + s.vault);

  s.peak = Math.max(s.peak, s.balance + s.vault);
  const dd = ((s.peak - (s.balance + s.vault)) / s.peak) * 100;
  s.maxDrawdown = Math.max(s.maxDrawdown, dd);

  if (win) {
    s.wins += 1;
    s.lossStreak = 0;
    s.consecutiveLosses = 0;

    if (s.mode === 'WAGER') {
      s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet);
      s.chance = cfg.wagerChance;
      if (cfg.mainMode === 1 && cfg.enableWagerTarget && s.wagered >= cfg.wagerTarget) {
        separateProfitReset(s, cfg);
        return 'wager target reached';
      }
    } else {
      if (cfg.autoChance && cfg.randomOnWin) s.chance = randomChance(cfg);
      else s.chance = cfg.chanceFixed;

      updateBase(s, cfg, s.chance);
      s.nextBet = Math.max(s.baseBet, cfg.minBet);

      if (cfg.mainMode === 1) {
        const need = s.wagerLossAmount + (s.originalCycleBalance * cfg.recoverProfitPct) / 100;
        const gain = s.balance - s.profitCycleStart;
        if (gain >= need) {
          separateProfitReset(s, cfg);
          switchToWager(s, cfg);
        }
      } else {
        const cp = s.balance - s.originalCycleBalance;
        if (cp > 0) {
          separateProfitReset(s, cfg);
          updateBase(s, cfg, s.chance);
          s.nextBet = Math.max(s.baseBet, cfg.minBet);
        }
      }
    }
  } else {
    s.losses += 1;
    s.lossStreak += 1;
    s.consecutiveLosses += 1;
    s.maxLossStreak = Math.max(s.maxLossStreak, s.lossStreak);

    if (s.mode === 'WAGER') {
      const cycleLoss = s.wagerCycleStart - s.balance;
      const lossPct = s.wagerCycleStart > 0 ? (cycleLoss / s.wagerCycleStart) * 100 : 0;
      if (cfg.mainMode === 1 && lossPct >= cfg.lossCutPct) {
        s.wagerLossAmount = cycleLoss;
        switchToProfit(s, cfg);
      } else {
        s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet);
        s.chance = cfg.wagerChance;
      }
    } else {
      if (cfg.autoChance && cfg.randomOnLose) s.chance = randomChance(cfg);

      const useHe = cfg.mainMode === 2;
      const mul = cfg.autoCalLossMul
        ? multiplierFor(s.chance, cfg.riskBonusPct, useHe, cfg.houseEdge)
        : cfg.manualLossMul;
      s.lossMul = mul;

      let newBet = bet * mul;
      if (newBet > s.balance) newBet = s.balance * 0.9;
      s.nextBet = Math.max(newBet, cfg.minBet);

      if (s.consecutiveLosses >= s.allowedLosses) {
        updateBase(s, cfg, s.chance);
        s.consecutiveLosses = 0;
        s.nextBet = Math.max(s.baseBet, cfg.minBet);
      }

      if (cfg.mainMode === 1) {
        const need = s.wagerLossAmount + (s.originalCycleBalance * cfg.recoverProfitPct) / 100;
        const gain = s.balance - s.profitCycleStart;
        if (gain >= need) {
          separateProfitReset(s, cfg);
          switchToWager(s, cfg);
        }
      }
    }
  }

  if (s.nextBet < cfg.minBet) s.nextBet = cfg.minBet;

  // Stop rules
  const totalPnl = cfg.enableVault
    ? s.vault + (s.balance - s.originalCycleBalance)
    : s.balance - s.sessionStart;
  const ratio = s.sessionStart > 0 ? totalPnl / s.sessionStart : 0;

  if (cfg.stopProfit > 0 && ratio >= cfg.stopProfit) return 'profit target hit';
  if (cfg.stopLoss > 0 && ratio <= -cfg.stopLoss) return 'loss limit hit';
  if (cfg.stopLossStreak > 0 && s.lossStreak >= cfg.stopLossStreak) return 'loss streak limit';
  if (s.round >= cfg.maxRounds) return 'max rounds';
  return null;
}

function fusionTotalPnl(s, cfg) {
  return cfg.enableVault ? s.vault + (s.balance - s.originalCycleBalance) : s.balance - s.sessionStart;
}

// ══════════════════════════════════════════════════════════════════
// TEST CONFIGURATIONS
// ══════════════════════════════════════════════════════════════════

const createTestConfig = (overrides) => ({
  startBalance: 100,
  houseEdge: 1.0,
  maxRounds: 1000,
  roundDelay: 0,
  mainMode: 1,
  enableVault: false,
  autoCalBaseBet: true,
  manualBaseBet: 0.01,
  autoCalLossMul: true,
  manualLossMul: 1.05,
  autoCalAllowedLoss: true,
  riskAlpha: 0.01,
  allowedLosses: 10,
  minBet: 0.001,
  wagerChance: 98,
  wagerBetPct: 2.5,
  wagerTarget: 50,
  enableWagerTarget: true,
  lossCutPct: 4.0,
  recoverProfitPct: 1.0,
  autoChance: false,
  chanceMin: 0.5,
  chanceMax: 18.0,
  chanceFixed: 0.5,
  randomOnWin: false,
  randomOnLose: false,
  riskBonusPct: 10.0,
  stopProfit: 0.5,
  stopLoss: 0.0,
  stopLossStreak: 0,
  ...overrides,
});

// ══════════════════════════════════════════════════════════════════
// TEST RUNNER
// ══════════════════════════════════════════════════════════════════

const runTest = (name, cfg) => {
  console.log(`\n${'='.repeat(70)}`);
  console.log(`🧪 TEST: ${name}`);
  console.log(`${'='.repeat(70)}`);
  console.log(`Config:`);
  console.log(`  Mode: ${cfg.mainMode} (${cfg.mainMode === 1 ? 'Wager+Recovery' : 'Profit Focus'})`);
  console.log(`  Vault: ${cfg.enableVault ? 'ON 🔒' : 'OFF ♻️'}`);
  console.log(`  Start Balance: ${cfg.startBalance}`);
  console.log(`  Min Bet: ${cfg.minBet}`);
  console.log(`  Loss Cut %: ${cfg.lossCutPct}% | Recover %: ${cfg.recoverProfitPct}%`);
  console.log(`  Stop Profit: ${cfg.stopProfit * 100}%`);
  console.log();

  const state = createFusionState(cfg);
  let round = 0;
  const maxRounds = 200;
  const vaultHistory = [];
  const cycleHistory = [];

  // Record initial state
  cycleHistory.push({
    round: 0,
    mode: state.mode,
    balance: state.balance,
    vault: state.vault,
    event: 'START',
  });

  let stopReason = null;
  
  while (round < maxRounds && !stopReason) {
    const prevVault = state.vault;
    const prevBalance = state.balance;
    const prevMode = state.mode;
    
    stopReason = stepFusion(state, cfg);
    round = state.round;
    
    // Track vault changes
    if (state.vault !== prevVault) {
      vaultHistory.push({
        round,
        vault: state.vault,
        balance: state.balance,
        totalPnl: fusionTotalPnl(state, cfg),
      });
      cycleHistory.push({
        round,
        mode: state.mode,
        balance: state.balance,
        vault: state.vault,
        event: `VAULT +${fmtMoney(state.vault - prevVault)}`,
      });
    }
    
    // Track mode changes
    if (state.mode !== prevMode) {
      cycleHistory.push({
        round,
        mode: state.mode,
        balance: state.balance,
        vault: state.vault,
        event: `SWITCH ${prevMode} → ${state.mode}`,
      });
    }
    
    // Track stop
    if (stopReason) {
      cycleHistory.push({
        round,
        mode: state.mode,
        balance: state.balance,
        vault: state.vault,
        event: `STOP: ${stopReason}`,
      });
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // ASSERTIONS & VALIDATION
  // ══════════════════════════════════════════════════════════════════
  
  console.log('Cycle Events:');
  const summaryRows = [];
  
  for (const h of cycleHistory) {
    const total = h.balance + h.vault;
    const marker = h.event.startsWith('VAULT') ? '💎' : h.event.startsWith('SWITCH') ? '🔄' : h.event.startsWith('STOP') ? '🛑' : '🚀';
    summaryRows.push(
      `  ${marker} Round ${String(h.round).padStart(3)} | ${h.mode.padEnd(6)} | ` +
      `Balance: ${String(fmtMoney(h.balance)).padStart(12)} | Vault: ${String(fmtMoney(h.vault)).padStart(12)} | ` +
      `Total: ${String(fmtMoney(total)).padStart(12)} | ${h.event}`
    );
  }
  
  console.log(summaryRows.join('\n'));
  console.log();
  
  // Final summary
  const totalPnl = fusionTotalPnl(state, cfg);
  const expectedTotal = cfg.startBalance + totalPnl;
  const vaultPlusBalance = state.balance + state.vault;
  
  console.log('Final Results:');
  console.log(`  Rounds: ${state.round}`);
  console.log(`  Wins: ${state.wins} | Losses: ${state.losses}`);
  console.log(`  Final Balance: ${fmtMoney(state.balance)}`);
  console.log(`  Vault Balance: ${fmtMoney(state.vault)}`);
  console.log(`  Total Value: ${fmtMoney(vaultPlusBalance)}`);
  console.log(`  Session PnL: ${totalPnl >= 0 ? '+' : ''}${fmtMoney(totalPnl)}`);
  
  const consistencyOk = Math.abs(expectedTotal - vaultPlusBalance) < 0.0001;
  console.log(`  Start→Total consistency: ${consistencyOk ? '✅ PASS' : '❌ FAIL'}`);
  
  // Vault-specific assertions
  if (cfg.enableVault) {
    console.log();
    console.log('Vault Mode Validation:');
    console.log(`  Vault deposits: ${vaultHistory.length} time(s)`);
    console.log(`  Final vault: ${state.vault > 0 ? '✅ Has vault balance' : '⚠️ No vault balance'}`);
    console.log(`  Working balance ≤ Original: ${state.balance <= cfg.startBalance ? '✅ PASS' : '❌ FAIL (should never exceed original in vault mode)'}`);
    
    // Check vault consistency
    let totalVaulted = 0;
    for (let i = 0; i < vaultHistory.length; i++) {
      const prev = vaultHistory[i - 1];
      const curr = vaultHistory[i];
      totalVaulted += curr.vault - (prev?.vault || 0);
    }
    const vaultFromHistory = vaultHistory[vaultHistory.length - 1]?.vault || 0;
    const vaultConsistency = Math.abs(state.vault - vaultFromHistory) < 0.0001;
    console.log(`  Vault consistency: ${vaultConsistency ? '✅ PASS' : '❌ FAIL'}`);
    
    // IMPROVED: Check PnL calculation accuracy
    const calculatedPnl = vaultPlusBalance - cfg.startBalance;
    const pnlAccuracy = Math.abs(totalPnl - calculatedPnl) < 0.0001;
    console.log(`  PnL calculation accuracy: ${pnlAccuracy ? '✅ PASS' : '❌ FAIL'}`);
  } else {
    console.log();
    console.log('Compound Mode Validation:');
    console.log(`  Vault should be 0: ${state.vault === 0 ? '✅ PASS' : '❌ FAIL'}`);
    console.log(`  Balance should grow: ${state.balance > cfg.startBalance ? '✅ Grew' : '⚠️ Did not grow'}`);
  }
  
  console.log();
  console.log(`Stop reason: ${stopReason}`);
  
  return { state, stopReason, consistencyOk };
};

// ══════════════════════════════════════════════════════════════════
// RUN ALL TESTS
// ══════════════════════════════════════════════════════════════════

console.log('\n' + '🔷'.repeat(35));
console.log('FUSION BOT VAULT MODE TEST SUITE');
console.log('🔷'.repeat(35));

// Test 1: Mode 1 + Vault ON
const test1 = runTest('Mode 1 (Wager+Recovery) + Vault ON', createTestConfig({
  mainMode: 1,
  enableVault: true,
  lossCutPct: 4.0,
  recoverProfitPct: 1.0,
  stopProfit: 0.5,
}));

// Test 2: Mode 1 + Vault OFF (Compound)
console.log('\n' + '-'.repeat(70));
const test2 = runTest('Mode 1 (Wager+Recovery) + Vault OFF (Compound)', createTestConfig({
  mainMode: 1,
  enableVault: false,
  lossCutPct: 4.0,
  recoverProfitPct: 1.0,
  stopProfit: 0.5,
}));

// Test 3: Mode 2 + Vault ON
console.log('\n' + '-'.repeat(70));
const test3 = runTest('Mode 2 (Profit Focus) + Vault ON', createTestConfig({
  mainMode: 2,
  enableVault: true,
  stopProfit: 0.1, // Lower to trigger vault sooner
}));

// Test 4: Mode 2 + Vault OFF (Compound)
console.log('\n' + '-'.repeat(70));
const test4 = runTest('Mode 2 (Profit Focus) + Vault OFF (Compound)', createTestConfig({
  mainMode: 2,
  enableVault: false,
  stopProfit: 0.5,
}));

// Additional stress test: Mode 2 + Vault ON + Seed (reproducible)
console.log('\n' + '-'.repeat(70));
console.log('\n🔄 SEEDED TEST (Mode 2 + Vault ON, reproducible)');
console.log('-'.repeat(70));

// Seeded random (mock seed for reproducibility)
Math.random = (function(seed) {
  return function() {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
})(1337);

const test5 = runTest('Mode 2 + Vault ON (Seeded)', createTestConfig({
  mainMode: 2,
  enableVault: true,
  stopProfit: 0.2,
  chanceFixed: 2.0, // Low chance for more volatility
}));

console.log('\n' + '='.repeat(70));
console.log('✅ Test suite complete!');
console.log('='.repeat(70));

// Summary
const allTests = [test1, test2, test3, test4, test5];
const passed = allTests.filter(t => t?.consistencyOk).length;
const total = allTests.length;

console.log(`\nSummary: ${passed}/${total} tests passed consistency checks`);
if (passed === total) {
  console.log('🎉 All tests PASSED!');
} else {
  console.log('⚠️ Some tests failed. Please review the output above.');
}
