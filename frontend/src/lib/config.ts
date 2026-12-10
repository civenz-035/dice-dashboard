// Shared simulation config — persisted in localStorage so the Config tab
// and the Live Monitor always agree on the same values.

export type SimConfig = {
  baseBet: number
  balance: number
  multiplier: number
  chance: number
  mode: string
  rounds: number
  riskPercentage: number
  martingale: boolean
  stopOnProfit: number
  stopOnLoss: number
  vaultMode: boolean
  wagerLimit: number
}

export const DEFAULT_CONFIG: SimConfig = {
  baseBet: 1.0,
  balance: 100.0,
  multiplier: 2.0,
  chance: 49.5,
  mode: '2-High-Frequency',
  rounds: 1000,
  riskPercentage: 0.1,
  martingale: false,
  stopOnProfit: 10.0,
  stopOnLoss: 50.0,
  vaultMode: false,
  wagerLimit: 100.0,
}

export const CONFIG_KEY = 'dice-lab-config'
export const VISIBILITY_KEY = 'dice-lab-visibility'

export function loadConfig(): SimConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (!raw) return { ...DEFAULT_CONFIG }
    const parsed = JSON.parse(raw) as Partial<SimConfig>
    return { ...DEFAULT_CONFIG, ...parsed }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

export function saveConfig(config: SimConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config))
  } catch {
    /* storage unavailable — keep in-memory only */
  }
}

export function loadVisibility(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(VISIBILITY_KEY)
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

export function saveVisibility(visibility: Record<string, boolean>): void {
  try {
    localStorage.setItem(VISIBILITY_KEY, JSON.stringify(visibility))
  } catch {
    /* ignore */
  }
}
