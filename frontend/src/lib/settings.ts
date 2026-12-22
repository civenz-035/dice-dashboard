// App-wide browser preferences (localStorage) + shared constants.
// Kept dependency-free so both the UI and lib helpers can import it safely.

import { DEFAULT_THEME, isThemeId, type ThemeId } from './themes'

export const APP_VERSION = '2.0.0'

export const SETTINGS_KEY = 'dice-lab-settings'
export const SETTINGS_SYNC_EVENT = 'dice-lab-settings-sync'
export const EMERGENCY_STOP_EVENT = 'dice-lab-emergency-stop'

export type FeedRows = 25 | 50 | 100

export type AppSettings = {
  /** Polling interval for LIVE job status (ms). */
  livePollMs: number
  /** How many rolls the Monitor live feed shows. */
  maxFeedRows: FeedRows
  /** Short beep on WIN / LOSS events. */
  soundAlerts: boolean
  /** Re-read config/fusion.env from the backend right before Start. */
  forceReread: boolean
  /** Keep SIM session snapshot synced across tabs (localStorage). */
  syncSimTabs: boolean
  /** Active visual theme from src/lib/themes.ts. */
  theme: ThemeId
}

export const DEFAULT_SETTINGS: AppSettings = {
  livePollMs: 250,
  maxFeedRows: 25,
  soundAlerts: true,
  forceReread: true,
  syncSimTabs: true,
  theme: DEFAULT_THEME,
}

export const POLL_OPTIONS = [250, 500, 1000, 2000] as const

export const STAKE_MIRRORS = ['https://stake.bz', 'https://stake.com', 'https://stake.games']

export const CURRENCY_OPTIONS = ['trx', 'usdt', 'thb', 'btc', 'eth', 'ltc', 'sol', 'pol', 'doge']

export const MIN_BET_TABLE: { label: string; currencies: string[]; min: number }[] = [
  { label: 'POL / MATIC', currencies: ['pol', 'matic'], min: 0.01 },
  { label: 'DOGE / XRP', currencies: ['doge', 'xrp'], min: 0.001 },
  { label: 'TRX / USDT / USDC / BNB', currencies: ['trx', 'usdt', 'usdc', 'bnb'], min: 0.0001 },
  { label: 'SOL / LTC', currencies: ['sol', 'ltc'], min: 0.00001 },
  { label: 'ETH', currencies: ['eth'], min: 0.0000001 },
  { label: 'BTC', currencies: ['btc'], min: 0.00000001 },
]

export function minBetForCurrency(currency: string): number {
  const code = String(currency || '').toLowerCase()
  return MIN_BET_TABLE.find((row) => row.currencies.includes(code))?.min ?? 0.0001
}

export function normalizeSettings(raw: unknown): AppSettings {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppSettings>
  const poll = Number(obj.livePollMs)
  const rows = Number(obj.maxFeedRows)
  return {
    livePollMs: Number.isFinite(poll) && poll > 0 ? Math.max(500, Math.min(5000, Math.round(poll))) : DEFAULT_SETTINGS.livePollMs,
    maxFeedRows: rows === 50 || rows === 100 ? rows : rows === 25 ? 25 : DEFAULT_SETTINGS.maxFeedRows,
    soundAlerts: typeof obj.soundAlerts === 'boolean' ? obj.soundAlerts : DEFAULT_SETTINGS.soundAlerts,
    forceReread: typeof obj.forceReread === 'boolean' ? obj.forceReread : DEFAULT_SETTINGS.forceReread,
    syncSimTabs: typeof obj.syncSimTabs === 'boolean' ? obj.syncSimTabs : DEFAULT_SETTINGS.syncSimTabs,
    theme: isThemeId(obj.theme) ? obj.theme : DEFAULT_SETTINGS.theme,
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return normalizeSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(next: AppSettings): boolean {
  const clean = normalizeSettings(next)
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean))
    window.dispatchEvent(new CustomEvent(SETTINGS_SYNC_EVENT, { detail: clean }))
    return true
  } catch {
    return false
  }
}

/** List of dice-lab-* keys currently held in localStorage. */
export function appCacheKeys(): string[] {
  const keys: string[] = []
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)
      if (k && k.startsWith('dice-lab-')) keys.push(k)
    }
  } catch {
    /* storage unavailable */
  }
  return keys
}

/** Approximate bytes used by dice-lab-* entries. */
export function appCacheBytes(): number {
  let total = 0
  try {
    for (const k of appCacheKeys()) {
      const v = localStorage.getItem(k) ?? ''
      total += k.length + v.length
    }
  } catch {
    /* storage unavailable */
  }
  return total * 2 // UTF-16 code units
}

/** Remove every dice-lab-* localStorage entry (SIM snapshot, prefs, cached key). */
export function clearAppCache(): string[] {
  const removed: string[] = []
  try {
    for (const k of appCacheKeys()) {
      localStorage.removeItem(k)
      removed.push(k)
    }
    window.dispatchEvent(new CustomEvent(SETTINGS_SYNC_EVENT, { detail: loadSettings() }))
  } catch {
    /* storage unavailable */
  }
  return removed
}

let alertCtx: AudioContext | null = null

/** Small WebAudio chime — one shared context, silently ignored when audio is blocked. */
export function playAlertSound(kind: 'win' | 'loss' | 'stop'): void {
  try {
    const AudioCtor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return
    if (!alertCtx || alertCtx.state === 'closed') alertCtx = new AudioCtor()
    const ctx = alertCtx
    if (ctx.state === 'suspended') void ctx.resume()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const freq = kind === 'win' ? 880 : kind === 'loss' ? 320 : 520
    osc.type = kind === 'loss' ? 'sawtooth' : 'sine'
    osc.frequency.value = freq
    const t0 = ctx.currentTime
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.exponentialRampToValueAtTime(0.06, t0 + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.18)
  } catch {
    /* audio unavailable */
  }
}
