import type { AutomationConfig } from './automation'

export type AutomationActionType = 'none' | 'stop' | 'reset' | 'withdraw' | 'tip'

export interface AutomationAction {
  type: AutomationActionType
  reason: string
}

export interface AutomationOutcome {
  won: boolean
  bet: number
  pnl: number
}

export interface AutomationState {
  startBalance: number
  bets: number
  wins: number
  losses: number
  profit: number
  wagered: number
  winsInRow: number
  lossesInRow: number
  valueWonInRow: number
  valueLostInRow: number
  valueWon: number
  valueLost: number
  cycleBets: number
  cycleWins: number
  cycleLosses: number
  cycleValueWon: number
  cycleValueLost: number
  cycleProfit: number
  resets: number
}

const NO_ACTION: AutomationAction = { type: 'none', reason: '' }

export function createAutomationState(startBalance = 0): AutomationState {
  return {
    startBalance,
    bets: 0,
    wins: 0,
    losses: 0,
    profit: 0,
    wagered: 0,
    winsInRow: 0,
    lossesInRow: 0,
    valueWonInRow: 0,
    valueLostInRow: 0,
    valueWon: 0,
    valueLost: 0,
    cycleBets: 0,
    cycleWins: 0,
    cycleLosses: 0,
    cycleValueWon: 0,
    cycleValueLost: 0,
    cycleProfit: 0,
    resets: 0,
  }
}

function validNumber(v: number): boolean {
  return Number.isFinite(v) && v > 0
}

function label(v: number): string {
  return String(Math.round(v * 100000000) / 100000000)
}

export function clampBetForAutomation(bet: number, config: AutomationConfig): number {
  if (!config.enabled) return bet
  let next = bet
  const { minBet, maxBet } = config.advanced.minMaxBet
  if (minBet.enabled && validNumber(minBet.value)) next = Math.max(next, minBet.value)
  if (maxBet.enabled && validNumber(maxBet.value)) next = Math.min(next, maxBet.value)
  if (!Number.isFinite(next) || next <= 0) return bet
  return next
}

function metricValue(
  when: 'profit' | 'balance' | 'wagered' | 'bets',
  state: AutomationState,
): number {
  if (when === 'profit') return state.profit
  if (when === 'balance') return state.startBalance + state.profit
  if (when === 'wagered') return state.wagered
  return state.bets
}

const METRIC_LABEL: Record<string, string> = {
  profit: 'กำไร',
  balance: 'ยอดเงิน',
  wagered: 'ยอดเดิมพันสะสม',
  bets: 'จำนวนตา',
}

export function evaluateAutomation(
  state: AutomationState,
  config: AutomationConfig,
  outcome: AutomationOutcome,
): AutomationAction {
  const won = outcome.won
  const bet = Number.isFinite(outcome.bet) ? Math.max(0, outcome.bet) : 0
  const pnl = Number.isFinite(outcome.pnl) ? outcome.pnl : 0

  state.bets += 1
  state.cycleBets += 1
  state.wagered += bet
  state.profit += pnl
  state.cycleProfit += pnl

  if (won) {
    const gain = Math.max(0, pnl)
    state.wins += 1
    state.cycleWins += 1
    state.winsInRow += 1
    state.lossesInRow = 0
    state.valueWonInRow += gain
    state.valueLostInRow = 0
    state.valueWon += gain
    state.cycleValueWon += gain
  } else {
    const lost = Math.max(0, -pnl)
    state.losses += 1
    state.cycleLosses += 1
    state.lossesInRow += 1
    state.winsInRow = 0
    state.valueLostInRow += lost
    state.valueWonInRow = 0
    state.valueLost += lost
    state.cycleValueLost += lost
  }

  if (!config.enabled) return NO_ACTION

  const r = config.reset
  const stop = (reason: string): AutomationAction => ({ type: 'stop', reason })
  const reset = (reason: string): AutomationAction => {
    state.cycleBets = 0
    state.cycleWins = 0
    state.cycleLosses = 0
    state.cycleValueWon = 0
    state.cycleValueLost = 0
    state.cycleProfit = 0
    state.winsInRow = 0
    state.lossesInRow = 0
    state.valueWonInRow = 0
    state.valueLostInRow = 0
    state.resets += 1
    return { type: 'reset', reason }
  }

  // 1) Stop rules always win over reset rules.
  if (r.general.stopAfterBets.enabled && validNumber(r.general.stopAfterBets.value) && state.bets >= r.general.stopAfterBets.value) {
    return stop(`ครบ ${label(r.general.stopAfterBets.value)} ตาแล้วหยุด`)
  }
  if (r.onLoss.stopAfterLossesInRow.enabled && validNumber(r.onLoss.stopAfterLossesInRow.value) && state.lossesInRow >= r.onLoss.stopAfterLossesInRow.value) {
    return stop(`แพ้ติดกัน ${label(r.onLoss.stopAfterLossesInRow.value)} ตาแล้วหยุด`)
  }
  if (r.onLoss.stopAfterLosses.enabled && validNumber(r.onLoss.stopAfterLosses.value) && state.losses >= r.onLoss.stopAfterLosses.value) {
    return stop(`แพ้รวม ${label(r.onLoss.stopAfterLosses.value)} ตาแล้วหยุด`)
  }
  if (r.onLoss.stopAfterValueLostInRow.enabled && validNumber(r.onLoss.stopAfterValueLostInRow.value) && state.valueLostInRow >= r.onLoss.stopAfterValueLostInRow.value) {
    return stop(`เสียติดกันครบ ${label(r.onLoss.stopAfterValueLostInRow.value)} แล้วหยุด`)
  }
  if (r.onLoss.stopAfterValueLost.enabled && validNumber(r.onLoss.stopAfterValueLost.value) && state.valueLost >= r.onLoss.stopAfterValueLost.value) {
    return stop(`เสียสะสมครบ ${label(r.onLoss.stopAfterValueLost.value)} แล้วหยุด`)
  }
  if (r.onWin.stopAfterWinsInRow.enabled && validNumber(r.onWin.stopAfterWinsInRow.value) && state.winsInRow >= r.onWin.stopAfterWinsInRow.value) {
    return stop(`ชนะติดกัน ${label(r.onWin.stopAfterWinsInRow.value)} ตาแล้วหยุด`)
  }
  if (r.onWin.stopAfterWins.enabled && validNumber(r.onWin.stopAfterWins.value) && state.wins >= r.onWin.stopAfterWins.value) {
    return stop(`ชนะรวม ${label(r.onWin.stopAfterWins.value)} ตาแล้วหยุด`)
  }
  if (r.onWin.stopAfterValueWonInRow.enabled && validNumber(r.onWin.stopAfterValueWonInRow.value) && state.valueWonInRow >= r.onWin.stopAfterValueWonInRow.value) {
    return stop(`ได้ติดกันครบ ${label(r.onWin.stopAfterValueWonInRow.value)} แล้วหยุด`)
  }
  if (r.onWin.stopAfterValueWon.enabled && validNumber(r.onWin.stopAfterValueWon.value) && state.valueWon >= r.onWin.stopAfterValueWon.value) {
    return stop(`ได้สะสมครบ ${label(r.onWin.stopAfterValueWon.value)} แล้วหยุด`)
  }

  const aw = config.advanced.autoWithdraw
  if (aw.enabled) {
    const lowerVal = metricValue(aw.lowerLimit.when, state)
    if (aw.lowerLimit.then === 'stop' && lowerVal < aw.lowerLimit.isLessThan) {
      return stop(`${METRIC_LABEL[aw.lowerLimit.when]}ต่ำกว่า ${label(aw.lowerLimit.isLessThan)} แล้วหยุด`)
    }
    const upperVal = metricValue(aw.upperLimit.when, state)
    if (upperVal > aw.upperLimit.isMoreThan) {
      const base = `${METRIC_LABEL[aw.upperLimit.when]}เกิน ${label(aw.upperLimit.isMoreThan)}`
      if (aw.upperLimit.then === 'withdraw') return { type: 'withdraw', reason: `${base} — ถอนอัตโนมัติ` }
      if (aw.upperLimit.then === 'tip') return { type: 'tip', reason: `${base} — ทิปอัตโนมัติ` }
      return stop(`${base} แล้วหยุด`)
    }
  }

  // 2) Reset rules: first match fires once and clears the cycle counters.
  if (r.general.resetAfterBets.enabled && validNumber(r.general.resetAfterBets.value) && state.cycleBets >= r.general.resetAfterBets.value) {
    return reset(`รีเซ็ตทุก ${label(r.general.resetAfterBets.value)} ตา`)
  }
  if (r.onLoss.resetAfterLossesInRow.enabled && validNumber(r.onLoss.resetAfterLossesInRow.value) && state.lossesInRow >= r.onLoss.resetAfterLossesInRow.value) {
    return reset(`รีเซ็ตเมื่อแพ้ติดกัน ${label(r.onLoss.resetAfterLossesInRow.value)} ตา`)
  }
  if (r.onLoss.resetAfterEveryLosses.enabled && validNumber(r.onLoss.resetAfterEveryLosses.value) && state.cycleLosses >= r.onLoss.resetAfterEveryLosses.value) {
    return reset(`รีเซ็ตทุก ${label(r.onLoss.resetAfterEveryLosses.value)} ครั้งที่แพ้`)
  }
  if (r.onLoss.resetAfterValueLostInRow.enabled && validNumber(r.onLoss.resetAfterValueLostInRow.value) && state.valueLostInRow >= r.onLoss.resetAfterValueLostInRow.value) {
    return reset(`รีเซ็ตเมื่อเสียติดกันครบ ${label(r.onLoss.resetAfterValueLostInRow.value)}`)
  }
  if (r.onLoss.resetAfterEveryValueLost.enabled && validNumber(r.onLoss.resetAfterEveryValueLost.value) && state.cycleValueLost >= r.onLoss.resetAfterEveryValueLost.value) {
    return reset(`รีเซ็ตทุกยอดเสียสะสม ${label(r.onLoss.resetAfterEveryValueLost.value)}`)
  }
  if (r.onWin.resetAfterWinsInRow.enabled && validNumber(r.onWin.resetAfterWinsInRow.value) && state.winsInRow >= r.onWin.resetAfterWinsInRow.value) {
    return reset(`รีเซ็ตเมื่อชนะติดกัน ${label(r.onWin.resetAfterWinsInRow.value)} ตา`)
  }
  if (r.onWin.resetAfterEveryWins.enabled && validNumber(r.onWin.resetAfterEveryWins.value) && state.cycleWins >= r.onWin.resetAfterEveryWins.value) {
    return reset(`รีเซ็ตทุก ${label(r.onWin.resetAfterEveryWins.value)} ครั้งที่ชนะ`)
  }
  if (r.onWin.resetAfterValueWonInRow.enabled && validNumber(r.onWin.resetAfterValueWonInRow.value) && state.valueWonInRow >= r.onWin.resetAfterValueWonInRow.value) {
    return reset(`รีเซ็ตเมื่อได้ติดกันครบ ${label(r.onWin.resetAfterValueWonInRow.value)}`)
  }
  if (r.onWin.resetAfterEveryValueWon.enabled && validNumber(r.onWin.resetAfterEveryValueWon.value) && state.cycleValueWon >= r.onWin.resetAfterEveryValueWon.value) {
    return reset(`รีเซ็ตทุกยอดได้สะสม ${label(r.onWin.resetAfterEveryValueWon.value)}`)
  }

  const seed = config.advanced.resetSeed
  if (seed.afterEveryBets.enabled && validNumber(seed.afterEveryBets.value) && state.cycleBets >= seed.afterEveryBets.value) {
    return reset(`Seed: รีเซ็ตทุก ${label(seed.afterEveryBets.value)} ตา`)
  }
  if (seed.afterEveryWins.enabled && validNumber(seed.afterEveryWins.value) && state.cycleWins >= seed.afterEveryWins.value) {
    return reset(`Seed: รีเซ็ตทุก ${label(seed.afterEveryWins.value)} ครั้งที่ชนะ`)
  }
  if (seed.afterEveryWinsInRow.enabled && validNumber(seed.afterEveryWinsInRow.value) && state.winsInRow >= seed.afterEveryWinsInRow.value) {
    return reset(`Seed: รีเซ็ตเมื่อชนะติดกัน ${label(seed.afterEveryWinsInRow.value)} ตา`)
  }
  if (seed.afterEveryLosses.enabled && validNumber(seed.afterEveryLosses.value) && state.cycleLosses >= seed.afterEveryLosses.value) {
    return reset(`Seed: รีเซ็ตทุก ${label(seed.afterEveryLosses.value)} ครั้งที่แพ้`)
  }
  if (seed.afterEveryLossesInRow.enabled && validNumber(seed.afterEveryLossesInRow.value) && state.lossesInRow >= seed.afterEveryLossesInRow.value) {
    return reset(`Seed: รีเซ็ตเมื่อแพ้ติดกัน ${label(seed.afterEveryLossesInRow.value)} ตา`)
  }
  if (seed.afterEveryProfit.enabled && validNumber(seed.afterEveryProfit.value) && state.cycleProfit >= seed.afterEveryProfit.value) {
    return reset(`Seed: รีเซ็ตเมื่อกำไรครบ ${label(seed.afterEveryProfit.value)}`)
  }

  return NO_ACTION
}

export interface ActiveRule {
  id: string
  label: string
  group: 'use' | 'advanced'
}

export function listActiveRules(config: AutomationConfig): ActiveRule[] {
  const rules: ActiveRule[] = []
  const r = config.reset
  const add = (id: string, on: boolean, value: number, label: string, group: ActiveRule['group']) => {
    if (on && validNumber(value)) rules.push({ id, label, group })
  }
  add('stopAfterBets', r.general.stopAfterBets.enabled, r.general.stopAfterBets.value, `หยุดเมื่อครบ ${label(r.general.stopAfterBets.value)} ตา`, 'use')
  add('resetAfterBets', r.general.resetAfterBets.enabled, r.general.resetAfterBets.value, `รีเซ็ตทุก ${label(r.general.resetAfterBets.value)} ตา`, 'use')
  add('stopAfterLossesInRow', r.onLoss.stopAfterLossesInRow.enabled, r.onLoss.stopAfterLossesInRow.value, `หยุดเมื่อแพ้ติดกัน ${label(r.onLoss.stopAfterLossesInRow.value)} ตา`, 'use')
  add('resetAfterLossesInRow', r.onLoss.resetAfterLossesInRow.enabled, r.onLoss.resetAfterLossesInRow.value, `รีเซ็ตเมื่อแพ้ติดกัน ${label(r.onLoss.resetAfterLossesInRow.value)} ตา`, 'use')
  add('stopAfterWinsInRow', r.onWin.stopAfterWinsInRow.enabled, r.onWin.stopAfterWinsInRow.value, `หยุดเมื่อชนะติดกัน ${label(r.onWin.stopAfterWinsInRow.value)} ตา`, 'advanced')
  add('resetAfterWinsInRow', r.onWin.resetAfterWinsInRow.enabled, r.onWin.resetAfterWinsInRow.value, `รีเซ็ตเมื่อชนะติดกัน ${label(r.onWin.resetAfterWinsInRow.value)} ตา`, 'advanced')
  add('stopAfterLosses', r.onLoss.stopAfterLosses.enabled, r.onLoss.stopAfterLosses.value, `หยุดเมื่อแพ้รวม ${label(r.onLoss.stopAfterLosses.value)} ตา`, 'advanced')
  add('resetAfterEveryLosses', r.onLoss.resetAfterEveryLosses.enabled, r.onLoss.resetAfterEveryLosses.value, `รีเซ็ตทุก ${label(r.onLoss.resetAfterEveryLosses.value)} ครั้งที่แพ้`, 'advanced')
  add('stopAfterWins', r.onWin.stopAfterWins.enabled, r.onWin.stopAfterWins.value, `หยุดเมื่อชนะรวม ${label(r.onWin.stopAfterWins.value)} ตา`, 'advanced')
  add('resetAfterEveryWins', r.onWin.resetAfterEveryWins.enabled, r.onWin.resetAfterEveryWins.value, `รีเซ็ตทุก ${label(r.onWin.resetAfterEveryWins.value)} ครั้งที่ชนะ`, 'advanced')
  add('stopAfterValueLostInRow', r.onLoss.stopAfterValueLostInRow.enabled, r.onLoss.stopAfterValueLostInRow.value, `หยุดเมื่อเสียติดกัน ${label(r.onLoss.stopAfterValueLostInRow.value)}`, 'advanced')
  add('resetAfterValueLostInRow', r.onLoss.resetAfterValueLostInRow.enabled, r.onLoss.resetAfterValueLostInRow.value, `รีเซ็ตเมื่อเสียติดกัน ${label(r.onLoss.resetAfterValueLostInRow.value)}`, 'advanced')
  add('stopAfterValueLost', r.onLoss.stopAfterValueLost.enabled, r.onLoss.stopAfterValueLost.value, `หยุดเมื่อเสียสะสม ${label(r.onLoss.stopAfterValueLost.value)}`, 'advanced')
  add('resetAfterEveryValueLost', r.onLoss.resetAfterEveryValueLost.enabled, r.onLoss.resetAfterEveryValueLost.value, `รีเซ็ตทุกยอดเสีย ${label(r.onLoss.resetAfterEveryValueLost.value)}`, 'advanced')
  add('stopAfterValueWonInRow', r.onWin.stopAfterValueWonInRow.enabled, r.onWin.stopAfterValueWonInRow.value, `หยุดเมื่อได้ติดกัน ${label(r.onWin.stopAfterValueWonInRow.value)}`, 'advanced')
  add('resetAfterValueWonInRow', r.onWin.resetAfterValueWonInRow.enabled, r.onWin.resetAfterValueWonInRow.value, `รีเซ็ตเมื่อได้ติดกัน ${label(r.onWin.resetAfterValueWonInRow.value)}`, 'advanced')
  add('stopAfterValueWon', r.onWin.stopAfterValueWon.enabled, r.onWin.stopAfterValueWon.value, `หยุดเมื่อได้สะสม ${label(r.onWin.stopAfterValueWon.value)}`, 'advanced')
  add('resetAfterEveryValueWon', r.onWin.resetAfterEveryValueWon.enabled, r.onWin.resetAfterEveryValueWon.value, `รีเซ็ตทุกยอดได้ ${label(r.onWin.resetAfterEveryValueWon.value)}`, 'advanced')
  const a = config.advanced
  add('minBet', a.minMaxBet.minBet.enabled, a.minMaxBet.minBet.value, `เดิมพันขั้นต่ำ ${label(a.minMaxBet.minBet.value)}`, 'advanced')
  add('maxBet', a.minMaxBet.maxBet.enabled, a.minMaxBet.maxBet.value, `เดิมพันสูงสุด ${label(a.minMaxBet.maxBet.value)}`, 'advanced')
  if (a.autoWithdraw.enabled) {
    rules.push({
      id: 'autoWithdraw',
      label: `ถอน/ทิปเมื่อ${METRIC_LABEL[a.autoWithdraw.upperLimit.when]}เกิน ${label(a.autoWithdraw.upperLimit.isMoreThan)}`,
      group: 'advanced',
    })
  }
  const seed = a.resetSeed
  add('seedBets', seed.afterEveryBets.enabled, seed.afterEveryBets.value, `Seed: ทุก ${label(seed.afterEveryBets.value)} ตา`, 'advanced')
  add('seedWins', seed.afterEveryWins.enabled, seed.afterEveryWins.value, `Seed: ทุก ${label(seed.afterEveryWins.value)} ครั้งที่ชนะ`, 'advanced')
  add('seedWinsInRow', seed.afterEveryWinsInRow.enabled, seed.afterEveryWinsInRow.value, `Seed: ชนะติดกัน ${label(seed.afterEveryWinsInRow.value)} ตา`, 'advanced')
  add('seedLosses', seed.afterEveryLosses.enabled, seed.afterEveryLosses.value, `Seed: ทุก ${label(seed.afterEveryLosses.value)} ครั้งที่แพ้`, 'advanced')
  add('seedLossesInRow', seed.afterEveryLossesInRow.enabled, seed.afterEveryLossesInRow.value, `Seed: แพ้ติดกัน ${label(seed.afterEveryLossesInRow.value)} ตา`, 'advanced')
  add('seedProfit', seed.afterEveryProfit.enabled, seed.afterEveryProfit.value, `Seed: กำไรครบ ${label(seed.afterEveryProfit.value)}`, 'advanced')
  return rules
}

export function validateAutomationConfig(config: AutomationConfig): string[] {
  const errors: string[] = []
  const check = (on: boolean, value: number, name: string) => {
    if (on && (!Number.isFinite(value) || value <= 0)) errors.push(`${name}ต้องมากกว่า 0`)
  }
  const r = config.reset
  check(r.general.stopAfterBets.enabled, r.general.stopAfterBets.value, 'หยุดเมื่อครบจำนวนตา')
  check(r.general.resetAfterBets.enabled, r.general.resetAfterBets.value, 'รีเซ็ตทุกจำนวนตา')
  check(r.onLoss.stopAfterLossesInRow.enabled, r.onLoss.stopAfterLossesInRow.value, 'หยุดเมื่อแพ้ติดกัน')
  check(r.onLoss.resetAfterLossesInRow.enabled, r.onLoss.resetAfterLossesInRow.value, 'รีเซ็ตเมื่อแพ้ติดกัน')
  check(r.onLoss.resetAfterEveryLosses.enabled, r.onLoss.resetAfterEveryLosses.value, 'รีเซ็ตทุกครั้งที่แพ้')
  check(r.onLoss.resetAfterValueLostInRow.enabled, r.onLoss.resetAfterValueLostInRow.value, 'รีเซ็ตเมื่อเสียติดกัน')
  check(r.onLoss.resetAfterEveryValueLost.enabled, r.onLoss.resetAfterEveryValueLost.value, 'รีเซ็ตทุกยอดเสีย')
  check(r.onLoss.stopAfterLosses.enabled, r.onLoss.stopAfterLosses.value, 'หยุดเมื่อแพ้รวม')
  check(r.onLoss.stopAfterValueLostInRow.enabled, r.onLoss.stopAfterValueLostInRow.value, 'หยุดเมื่อเสียติดกัน')
  check(r.onLoss.stopAfterValueLost.enabled, r.onLoss.stopAfterValueLost.value, 'หยุดเมื่อเสียสะสม')
  check(r.onWin.stopAfterWinsInRow.enabled, r.onWin.stopAfterWinsInRow.value, 'หยุดเมื่อชนะติดกัน')
  check(r.onWin.resetAfterWinsInRow.enabled, r.onWin.resetAfterWinsInRow.value, 'รีเซ็ตเมื่อชนะติดกัน')
  check(r.onWin.resetAfterEveryWins.enabled, r.onWin.resetAfterEveryWins.value, 'รีเซ็ตทุกครั้งที่ชนะ')
  check(r.onWin.resetAfterValueWonInRow.enabled, r.onWin.resetAfterValueWonInRow.value, 'รีเซ็ตเมื่อได้ติดกัน')
  check(r.onWin.resetAfterEveryValueWon.enabled, r.onWin.resetAfterEveryValueWon.value, 'รีเซ็ตทุกยอดได้')
  check(r.onWin.stopAfterWins.enabled, r.onWin.stopAfterWins.value, 'หยุดเมื่อชนะรวม')
  check(r.onWin.stopAfterValueWonInRow.enabled, r.onWin.stopAfterValueWonInRow.value, 'หยุดเมื่อได้ติดกัน')
  check(r.onWin.stopAfterValueWon.enabled, r.onWin.stopAfterValueWon.value, 'หยุดเมื่อได้สะสม')
  const a = config.advanced
  check(a.minMaxBet.minBet.enabled, a.minMaxBet.minBet.value, 'เดิมพันขั้นต่ำ')
  check(a.minMaxBet.maxBet.enabled, a.minMaxBet.maxBet.value, 'เดิมพันสูงสุด')
  if (
    a.minMaxBet.minBet.enabled &&
    a.minMaxBet.maxBet.enabled &&
    a.minMaxBet.minBet.value > a.minMaxBet.maxBet.value
  ) {
    errors.push('เดิมพันขั้นต่ำต้องไม่มากกว่าเดิมพันสูงสุด')
  }
  check(a.resetSeed.afterEveryBets.enabled, a.resetSeed.afterEveryBets.value, 'Seed ต่อจำนวนตา')
  check(a.resetSeed.afterEveryWins.enabled, a.resetSeed.afterEveryWins.value, 'Seed ต่อจำนวนครั้งที่ชนะ')
  check(a.resetSeed.afterEveryWinsInRow.enabled, a.resetSeed.afterEveryWinsInRow.value, 'Seed ต่อชนะติดกัน')
  check(a.resetSeed.afterEveryLosses.enabled, a.resetSeed.afterEveryLosses.value, 'Seed ต่อจำนวนครั้งที่แพ้')
  check(a.resetSeed.afterEveryLossesInRow.enabled, a.resetSeed.afterEveryLossesInRow.value, 'Seed ต่อแพ้ติดกัน')
  check(a.resetSeed.afterEveryProfit.enabled, a.resetSeed.afterEveryProfit.value, 'Seed ต่อกำไร')
  return errors
}
