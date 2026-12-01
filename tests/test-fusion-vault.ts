/**
 * Fusion Vault Mode Test Suite
 * 
 * Run with: npx ts-node dice-dashboard/tests/test-fusion-vault.ts
 * 
 * Tests:
 * 1. Mode 1 + Vault ON - Wager → Loss Cut → Profit Recovery → Vault
 * 2. Mode 1 + Vault OFF - Compound growth
 * 3. Mode 2 + Vault ON - Profit target hit → Vault
 * 4. Mode 2 + Vault OFF - Compound growth
 */

import {
    FusionConfig,
    FusionState,
    createFusionState,
    stepFusion,
    fusionTotalPnl,
    fmtMoney,
  } from '../frontend/src/lib/fusion'
  
  // ══════════════════════════════════════════════════════════════════
  // TEST CONFIGURATIONS
  // ══════════════════════════════════════════════════════════════════
  
  const createTestConfig = (overrides: Partial<FusionConfig>): FusionConfig => ({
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
  })
  
  // ══════════════════════════════════════════════════════════════════
  // TEST RUNNER
  // ══════════════════════════════════════════════════════════════════
  
  const runTest = (name: string, cfg: FusionConfig): void => {
    console.log(`\n${'='.repeat(70)}`)
    console.log(`🧪 TEST: ${name}`)
    console.log(`${'='.repeat(70)}`)
    console.log(`Config:`)
    console.log(`  Mode: ${cfg.mainMode} (${cfg.mainMode === 1 ? 'Wager+Recovery' : 'Profit Focus'})`)
    console.log(`  Vault: ${cfg.enableVault ? 'ON 🔒' : 'OFF ♻️'}`)
    console.log(`  Start Balance: ${cfg.startBalance}`)
    console.log(`  Min Bet: ${cfg.minBet}`)
    console.log(`  Loss Cut %: ${cfg.lossCutPct}% | Recover %: ${cfg.recoverProfitPct}%`)
    console.log(`  Stop Profit: ${cfg.stopProfit * 100}%`)
    console.log()
  
    const state = createFusionState(cfg)
    let round = 0
    const maxRounds = 200
    const vaultHistory: { round: number; vault: number; balance: number; totalPnl: number }[] = []
    const cycleHistory: { round: number; mode: string; balance: number; vault: number; event: string }[] = []
  
    // Record initial state
    cycleHistory.push({
      round: 0,
      mode: state.mode,
      balance: state.balance,
      vault: state.vault,
      event: 'START',
    })
  
    let stopReason: string | null = null
    
    while (round < maxRounds && !stopReason) {
      const prevVault = state.vault
      const prevBalance = state.balance
      const prevMode = state.mode
      
      stopReason = stepFusion(state, cfg)
      round = state.round
      
      // Track vault changes
      if (state.vault !== prevVault) {
        vaultHistory.push({
          round,
          vault: state.vault,
          balance: state.balance,
          totalPnl: fusionTotalPnl(state, cfg),
        })
        cycleHistory.push({
          round,
          mode: state.mode,
          balance: state.balance,
          vault: state.vault,
          event: `VAULT +${fmtMoney(state.vault - prevVault)}`,
        })
      }
      
      // Track mode changes
      if (state.mode !== prevMode) {
        cycleHistory.push({
          round,
          mode: state.mode,
          balance: state.balance,
          vault: state.vault,
          event: `SWITCH ${prevMode} → ${state.mode}`,
        })
      }
      
      // Track stop
      if (stopReason) {
        cycleHistory.push({
          round,
          mode: state.mode,
          balance: state.balance,
          vault: state.vault,
          event: `STOP: ${stopReason}`,
        })
      }
    }
  
    // ══════════════════════════════════════════════════════════════════
    // ASSERTIONS & VALIDATION
    // ══════════════════════════════════════════════════════════════════
    
    console.log('Cycle Events:')
    const summaryRows: string[] = []
    
    for (const h of cycleHistory) {
      const total = h.balance + h.vault
      const marker = h.event.includes('VAULT') ? '💎' : h.event.includes('SWITCH') ? '🔄' : h.event.includes('STOP') ? '🛑' : '🚀'
      summaryRows.push(
        `  ${marker} Round ${h.round.toString().padStart(3)} | ${h.mode.padEnd(6)} | ` +
        `Balance: ${fmtMoney(h.balance).padStart(12)} | Vault: ${fmtMoney(h.vault).padStart(12)} | ` +
        `Total: ${fmtMoney(total).padStart(12)} | ${h.event}`
      )
    }
    
    console.log(summaryRows.join('\n'))
    console.log()
    
    // Final summary
    const totalPnl = fusionTotalPnl(state, cfg)
    const expectedTotal = cfg.startBalance + totalPnl
    const vaultPlusBalance = state.balance + state.vault
    
    console.log('Final Results:')
    console.log(`  Rounds: ${state.round}`)
    console.log(`  Wins: ${state.wins} | Losses: ${state.losses}`)
    console.log(`  Final Balance: ${fmtMoney(state.balance)}`)
    console.log(`  Vault Balance: ${fmtMoney(state.vault)}`)
    console.log(`  Total Value: ${fmtMoney(vaultPlusBalance)}`)
    console.log(`  Session PnL: ${totalPnl >= 0 ? '+' : ''}${fmtMoney(totalPnl)}`)
    console.log(`  Start→Total consistency: ${(Math.abs(expectedTotal - vaultPlusBalance) < 0.0001) ? '✅ PASS' : '❌ FAIL'}`)
    
    // Vault-specific assertions
    if (cfg.enableVault) {
      console.log()
      console.log('Vault Mode Validation:')
      console.log(`  Vault deposits: ${vaultHistory.length} time(s)`)
      console.log(`  Final vault: ${state.vault > 0 ? '✅ Has vault balance' : '⚠️ No vault balance'}`)
      console.log(`  Working balance ≤ Original: ${state.balance <= cfg.startBalance ? '✅ PASS' : '❌ FAIL (should never exceed original in vault mode)'}`)
      
      // Check vault consistency
      let totalVaulted = 0
      for (const v of vaultHistory) {
        totalVaulted += v.vault - (vaultHistory[vaultHistory.indexOf(v) - 1]?.vault || 0)
      }
      const vaultFromHistory = vaultHistory[vaultHistory.length - 1]?.vault || 0
      console.log(`  Vault consistency: ${Math.abs(state.vault - vaultFromHistory) < 0.0001 ? '✅ PASS' : '❌ FAIL'}`)
    } else {
      console.log()
      console.log('Compound Mode Validation:')
      console.log(`  Vault should be 0: ${state.vault === 0 ? '✅ PASS' : '❌ FAIL'}`)
      console.log(`  Balance should grow: ${state.balance > cfg.startBalance ? '✅ Grew' : '⚠️ Did not grow'}`)
    }
    
    console.log()
    console.log(`Stop reason: ${stopReason}`)
  }
  
  // ══════════════════════════════════════════════════════════════════
  // RUN ALL TESTS
  // ══════════════════════════════════════════════════════════════════
  
  console.log('\n' + '🔷'.repeat(35))
  console.log('FUSION BOT VAULT MODE TEST SUITE')
  console.log('🔷'.repeat(35))
  
  // Test 1: Mode 1 + Vault ON
  runTest('Mode 1 (Wager+Recovery) + Vault ON', createTestConfig({
    mainMode: 1,
    enableVault: true,
    lossCutPct: 4.0,
    recoverProfitPct: 1.0,
  }))
  
  // Test 2: Mode 1 + Vault OFF (Compound)
  runTest('Mode 1 (Wager+Recovery) + Vault OFF (Compound)', createTestConfig({
    mainMode: 1,
    enableVault: false,
    lossCutPct: 4.0,
    recoverProfitPct: 1.0,
  }))
  
  // Test 3: Mode 2 + Vault ON
  runTest('Mode 2 (Profit Focus) + Vault ON', createTestConfig({
    mainMode: 2,
    enableVault: true,
    stopProfit: 0.1, // Lower to trigger vault sooner
  }))
  
  // Test 4: Mode 2 + Vault OFF (Compound)
  runTest('Mode 2 (Profit Focus) + Vault OFF (Compound)', createTestConfig({
    mainMode: 2,
    enableVault: false,
    stopProfit: 0.5,
  }))
  
  console.log('\n' + '='.repeat(70))
  console.log('✅ Test suite complete!')
  console.log('='.repeat(70))
