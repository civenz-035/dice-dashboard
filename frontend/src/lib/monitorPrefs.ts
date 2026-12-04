// Monitor display preferences — which KPI cards are visible on screen.
// Definitions live here so the monitor and the options panel can never drift.

export const METRICS_KEY = 'dice-lab-fusion-metrics'

/** Keep the KPI area at 4 columns x 2 rows — no more, no matter what. */
export const MAX_METRICS = 8

export type MetricId =
  | 'pnl'
  | 'equity'
  | 'vault'
  | 'bet'
  | 'winRate'
  | 'wl'
  | 'chance'
  | 'lossMul'
  | 'conLoss'
  | 'wagered'
  | 'round'
  | 'drawdown'
  | 'peak'
  | 'streak'
  | 'start'
  | 'wins'
  | 'losses'

export type MetricDef = {
  id: MetricId
  label: string
  icon: string
}

export const METRIC_DEFS: MetricDef[] = [
  { id: 'pnl', label: 'P/L', icon: '💵' },
  { id: 'equity', label: 'Equity', icon: '🏦' },
  { id: 'vault', label: 'Vault', icon: '🔒' },
  { id: 'bet', label: 'Next Bet', icon: '🎯' },
  { id: 'winRate', label: 'Win Rate', icon: '📈' },
  { id: 'wl', label: 'Win / Loss', icon: '⚖️' },
  { id: 'chance', label: 'Chance', icon: '🎲' },
  { id: 'lossMul', label: 'Loss ×', icon: '✖️' },
  { id: 'conLoss', label: 'Con. Loss', icon: '🔥' },
  { id: 'wagered', label: 'Wagered', icon: '💸' },
  { id: 'round', label: 'Round', icon: '🔁' },
  { id: 'drawdown', label: 'Max DD', icon: '📉' },
  { id: 'peak', label: 'Peak', icon: '⛰️' },
  { id: 'streak', label: 'Max Streak', icon: '🧨' },
  { id: 'start', label: 'Start', icon: '🏁' },
  { id: 'wins', label: 'Wins', icon: '✅' },
  { id: 'losses', label: 'Losses', icon: '❌' },
]

export const DEFAULT_METRICS: MetricId[] = [
  'pnl',
  'bet',
  'winRate',
  'wl',
  'round',
  'drawdown',
  'vault',
]

export type MetricPreset = {
  id: string
  label: string
  icon: string
  metrics: MetricId[]
}

export const METRIC_PRESETS: MetricPreset[] = [
  { id: 'core', label: 'Core', icon: '💠', metrics: ['pnl', 'bet', 'winRate', 'round'] },
  { id: 'risk', label: 'Risk', icon: '🛡️', metrics: ['drawdown', 'conLoss', 'streak', 'lossMul'] },
  { id: 'money', label: 'Money', icon: '💰', metrics: ['vault', 'equity', 'wagered', 'peak'] },
  { id: 'session', label: 'Session', icon: '🏁', metrics: ['start', 'wins', 'losses', 'wl'] },
]

/** Enabled ids in METRIC_DEFS order, capped at MAX_METRICS. */
export function visibleMetricIds(v: MetricVisibility): MetricId[] {
  return METRIC_DEFS.filter((m) => v[m.id])
    .slice(0, MAX_METRICS)
    .map((m) => m.id)
}

export type MetricVisibility = Record<MetricId, boolean>

const emptyVisibility = (): MetricVisibility => {
  const base = {} as MetricVisibility
  METRIC_DEFS.forEach((m) => {
    base[m.id] = DEFAULT_METRICS.includes(m.id)
  })
  return base
}

export function loadMetricVisibility(): MetricVisibility {
  const base = emptyVisibility()
  try {
    const raw = localStorage.getItem(METRICS_KEY)
    if (!raw) return base
    const saved = JSON.parse(raw) as Partial<Record<MetricId, boolean>>
    METRIC_DEFS.forEach((m) => {
      if (typeof saved[m.id] === 'boolean') base[m.id] = saved[m.id] as boolean
    })
  } catch {
    /* ignore corrupt storage */
  }
  // Older saves (including the retired "Everything" preset) can exceed the
  // 8-card cap; keep the first 8 in display order.
  const enabled = METRIC_DEFS.filter((m) => base[m.id]).length
  if (enabled > MAX_METRICS) {
    const keep = new Set(visibleMetricIds(base))
    METRIC_DEFS.forEach((m) => {
      base[m.id] = keep.has(m.id)
    })
  }
  return base
}

export function saveMetricVisibility(v: MetricVisibility): void {
  try {
    localStorage.setItem(METRICS_KEY, JSON.stringify(v))
  } catch {
    /* ignore quota errors */
  }
}
