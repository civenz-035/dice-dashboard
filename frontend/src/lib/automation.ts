export interface ResetSettings {
  general: {
    stopAfterBets: { enabled: boolean; value: number }
    resetAfterBets: { enabled: boolean; value: number }
  }
  onLoss: {
    resetAfterLossesInRow: { enabled: boolean; value: number }
    resetAfterEveryLosses: { enabled: boolean; value: number }
    resetAfterValueLostInRow: { enabled: boolean; value: number }
    resetAfterEveryValueLost: { enabled: boolean; value: number }
    resetAfterValueLostSinceN: { enabled: boolean; value: number }
    stopAfterLossesInRow: { enabled: boolean; value: number }
    stopAfterLosses: { enabled: boolean; value: number }
    stopAfterValueLostInRow: { enabled: boolean; value: number }
    stopAfterValueLost: { enabled: boolean; value: number }
    stopAfterValueLostSinceN: { enabled: boolean; value: number }
  }
  onWin: {
    resetAfterWinsInRow: { enabled: boolean; value: number }
    resetAfterEveryWins: { enabled: boolean; value: number }
    resetAfterValueWonInRow: { enabled: boolean; value: number }
    resetAfterEveryValueWon: { enabled: boolean; value: number }
    resetAfterValueWonSinceN: { enabled: boolean; value: number }
    stopAfterWinsInRow: { enabled: boolean; value: number }
    stopAfterWins: { enabled: boolean; value: number }
    stopAfterValueWonInRow: { enabled: boolean; value: number }
    stopAfterValueWon: { enabled: boolean; value: number }
    stopAfterValueWonSinceN: { enabled: boolean; value: number }
  }
}

export interface AdvancedSettings {
  autoWithdraw: {
    enabled: boolean
    upperLimit: {
      when: 'profit' | 'balance' | 'wagered' | 'bets'
      isMoreThan: number
      then: 'stop' | 'withdraw' | 'tip'
    }
    lowerLimit: {
      when: 'profit' | 'balance' | 'wagered' | 'bets'
      isLessThan: number
      then: 'stop' | 'continue'
    }
  }
  minMaxBet: {
    minBet: { enabled: boolean; value: number }
    maxBet: { enabled: boolean; value: number }
  }
  resetSeed: {
    afterEveryBets: { enabled: boolean; value: number }
    afterEveryWins: { enabled: boolean; value: number }
    afterEveryWinsInRow: { enabled: boolean; value: number }
    afterEveryLosses: { enabled: boolean; value: number }
    afterEveryLossesInRow: { enabled: boolean; value: number }
    afterEveryProfit: { enabled: boolean; value: number }
  }
}

export interface AutomationConfig {
  version: 2
  enabled: boolean
  reset: ResetSettings
  advanced: AdvancedSettings
}

export const DEFAULT_RESET_SETTINGS: ResetSettings = {
  general: {
    stopAfterBets: { enabled: false, value: 0 },
    resetAfterBets: { enabled: false, value: 0 },
  },
  onLoss: {
    resetAfterLossesInRow: { enabled: false, value: 0 },
    resetAfterEveryLosses: { enabled: false, value: 0 },
    resetAfterValueLostInRow: { enabled: false, value: 0 },
    resetAfterEveryValueLost: { enabled: false, value: 0 },
    resetAfterValueLostSinceN: { enabled: false, value: 0 },
    stopAfterLossesInRow: { enabled: false, value: 0 },
    stopAfterLosses: { enabled: false, value: 0 },
    stopAfterValueLostInRow: { enabled: false, value: 0 },
    stopAfterValueLost: { enabled: false, value: 0 },
    stopAfterValueLostSinceN: { enabled: false, value: 0 },
  },
  onWin: {
    resetAfterWinsInRow: { enabled: false, value: 0 },
    resetAfterEveryWins: { enabled: false, value: 0 },
    resetAfterValueWonInRow: { enabled: false, value: 0 },
    resetAfterEveryValueWon: { enabled: false, value: 0 },
    resetAfterValueWonSinceN: { enabled: false, value: 0 },
    stopAfterWinsInRow: { enabled: false, value: 0 },
    stopAfterWins: { enabled: false, value: 0 },
    stopAfterValueWonInRow: { enabled: false, value: 0 },
    stopAfterValueWon: { enabled: false, value: 0 },
    stopAfterValueWonSinceN: { enabled: false, value: 0 },
  },
}

export const DEFAULT_ADVANCED_SETTINGS: AdvancedSettings = {
  autoWithdraw: {
    enabled: false,
    upperLimit: { when: 'profit', isMoreThan: 0, then: 'stop' },
    lowerLimit: { when: 'profit', isLessThan: 0, then: 'stop' },
  },
  minMaxBet: {
    minBet: { enabled: false, value: 0 },
    maxBet: { enabled: false, value: 0 },
  },
  resetSeed: {
    afterEveryBets: { enabled: false, value: 0 },
    afterEveryWins: { enabled: false, value: 0 },
    afterEveryWinsInRow: { enabled: false, value: 0 },
    afterEveryLosses: { enabled: false, value: 0 },
    afterEveryLossesInRow: { enabled: false, value: 0 },
    afterEveryProfit: { enabled: false, value: 0 },
  },
}

export const DEFAULT_AUTOMATION: AutomationConfig = {
  version: 2,
  enabled: false,
  reset: DEFAULT_RESET_SETTINGS,
  advanced: DEFAULT_ADVANCED_SETTINGS,
}

const STORAGE_KEY = 'dice-lab-automation-config'
export const AUTOMATION_SYNC_EVENT = 'dice-lab-automation-sync'

function mergeDefaults<T>(defaults: T, raw: unknown): T {
  if (typeof defaults === 'number') {
    return (typeof raw === 'number' && Number.isFinite(raw) ? raw : defaults) as T
  }
  if (typeof defaults === 'string') {
    return (typeof raw === 'string' ? raw : defaults) as T
  }
  if (typeof defaults === 'boolean') {
    return (typeof raw === 'boolean' ? raw : defaults) as T
  }
  if (defaults === null || typeof defaults !== 'object') return defaults
  const source = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(defaults as Record<string, unknown>)) {
    out[key] = mergeDefaults((defaults as Record<string, unknown>)[key], source[key])
  }
  return out as T
}

export function normalizeAutomationConfig(raw: unknown): AutomationConfig {
  const merged = mergeDefaults(DEFAULT_AUTOMATION, raw)
  merged.version = 2
  const pick = <T extends string>(value: string, allowed: readonly T[], fallback: T): T =>
    (allowed as readonly string[]).includes(value) ? (value as T) : fallback
  const aw = merged.advanced.autoWithdraw
  aw.upperLimit.when = pick(aw.upperLimit.when, ['profit', 'balance', 'wagered', 'bets'] as const, 'profit')
  aw.upperLimit.then = pick(aw.upperLimit.then, ['stop', 'withdraw', 'tip'] as const, 'stop')
  aw.lowerLimit.when = pick(aw.lowerLimit.when, ['profit', 'balance', 'wagered', 'bets'] as const, 'profit')
  aw.lowerLimit.then = pick(aw.lowerLimit.then, ['stop', 'continue'] as const, 'stop')
  return merged
}

export function cloneAutomationConfig(config: AutomationConfig): AutomationConfig {
  return normalizeAutomationConfig(JSON.parse(JSON.stringify(config)))
}

export function loadAutomationConfig(): AutomationConfig | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return null
    return normalizeAutomationConfig(JSON.parse(saved))
  } catch {
    return null
  }
}

export function saveAutomationConfig(config: AutomationConfig): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeAutomationConfig(config)))
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTOMATION_SYNC_EVENT))
    }
    return true
  } catch (e) {
    console.error('Failed to save automation config:', e)
    return false
  }
}

export function formatPrecision8(value: number): string {
  return value.toFixed(8)
}

export function parsePrecision8(value: string): number {
  const parsed = parseFloat(value)
  return Number.isNaN(parsed) ? 0 : Math.round(parsed * 100000000) / 100000000
}
