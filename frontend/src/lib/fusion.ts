// Fusion Bot engine — TypeScript port of bin/fusion_bot.py (modes 1 & 2).
// Math mirrors the Python source: payout/multiplier, geometric divisor,
// dynamic allowed losses, profit vault, loss cut & recovery.

export type FusionConfig = {
  startBalance: number
  houseEdge: number
  maxRounds: number
  roundDelay: number // GLOBAL_ROUND_DELAY (seconds between rounds in simulator)

  mainMode: 1 | 2

  enableVault: boolean

  autoCalBaseBet: boolean
  manualBaseBet: number

  autoCalLossMul: boolean
  manualLossMul: number

  autoCalAllowedLoss: boolean
  riskAlpha: number
  allowedLosses: number
  minBet: number

  wagerChance: number
  wagerBetPct: number
  wagerTarget: number
  enableWagerTarget: boolean

  lossCutPct: number
  recoverProfitPct: number

  autoChance: boolean
  chanceMin: number
  chanceMax: number
  chanceFixed: number
  randomOnWin: boolean
  randomOnLose: boolean
  riskBonusPct: number

  stopProfit: number
  stopLoss: number
  stopLossStreak: number

  // Optional: Live API settings (not used in simulation)
  currency?: string // pol, trx, usdt, ltc, doge, btc
  currencyPresets?: string // comma-separated currencies shown in Monitor live dropdown
  baseUrl?: string // https://stake.bz, https://stake.com, ...
  
  // Session history tracking
  sessionId: string
  sessionStart: string
  lastActive: string
}

// Function to create a new session with unique ID and timestamps
export function createNewSession(): FusionConfig {
  const now = new Date().toISOString().replace("+00:00", "Z");
  return {
    ...DEFAULT_FUSION,
    sessionId: `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    sessionStart: now,
    lastActive: now
  };
}

// Function to reset session
export function resetSession(currentConfig: FusionConfig): FusionConfig {
  const now = new Date().toISOString().replace("+00:00", "Z");
  return {
    ...currentConfig,
    sessionId: `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    sessionStart: now,
    lastActive: now
  };
}

// Values mirror config/fusion.env (SSOT for the fusion engines).
// Last synced: 2026-11-30
export const DEFAULT_FUSION: FusionConfig = {
  startBalance: 70.88530943, // START_BALANCE
  houseEdge: 1.0, // HE
  maxRounds: 20000, // GLOBAL_MAX_ROUNDS
  roundDelay: 0.01, // GLOBAL_ROUND_DELAY

  mainMode: 2, // FUSION_MAIN_MODE

  enableVault: false, // FUSION_ENABLE_VAULT (0 = off, 1 = on)

  autoCalBaseBet: false, // AUTO_CAL_BASE_BET (0 = manual, 1 = auto)
  manualBaseBet: 0.01, // FUSION_MANUAL_BASE_BET

  autoCalLossMul: false, // AUTO_CAL_LOSS_MUL (0 = manual, 1 = auto)
  manualLossMul: 1.006, // FUSION_MANUAL_LOSS_MUL

  autoCalAllowedLoss: false, // AUTO_CAL_ALLOWED_LOSS (0 = manual, 1 = auto)
  riskAlpha: 0.01, // FUSION_RISK_ALPHA
  allowedLosses: 700, // FUSION_ALLOWED_LOSSES
  minBet: 0.005, // FUSION_MIN_BET

  wagerChance: 98.0, // FUSION_WAGER_CHANCE
  wagerBetPct: 2.5, // FUSION_WAGER_BET_PCT
  wagerTarget: 100.0, // FUSION_WAGER_TARGET
  enableWagerTarget: true, // FUSION_ENABLE_WAGER_TARGET

  lossCutPct: 4.0, // FUSION_LOSS_CUT_PCT
  recoverProfitPct: 1.0, // FUSION_RECOVER_PROFIT_PCT

  autoChance: false, // FUSION_AUTO_CHANCE (0 = fixed, 1 = random)
  chanceMin: 0.5, // FUSION_CHANCE_MIN
  chanceMax: 0.88, // FUSION_CHANCE_MAX
  chanceFixed: 0.5, // FUSION_CHANCE_FIXED
  randomOnWin: false, // FUSION_RANDOM_ON_WIN
  randomOnLose: false, // FUSION_RANDOM_ON_LOSE
  riskBonusPct: 10.0, // FUSION_RISK_BONUS_PCT

  stopProfit: 0.5, // FUSION_STOP_PROFIT (0.5 = +50% ROI)
  stopLoss: 0.0, // FUSION_STOP_LOSS (0 = off)
  stopLossStreak: 0, // FUSION_STOP_LOSS_STREAK (0 = no limit)

  // Optional live API (not used in simulation, but stored for UI completeness)
  currency: 'pol', // STAKE_CURRENCY
  currencyPresets: 'usdt,thb,btc,eth,ltc,sol,trx,pol', // STAKE_CURRENCY_PRESETS
  baseUrl: 'https://stake.bz', // STAKE_BASE_URL
  
  // Session history tracking
  sessionId: 'default-session-id',
  sessionStart: new Date().toISOString(),
  lastActive: new Date().toISOString(),
}

export const FUSION_KEY = 'dice-lab-fusion-config'
export const LIVE_API_KEY_STORAGE = 'dice-lab-live-api-key'
export const LIVE_ROUNDS_STORAGE = 'dice-lab-live-rounds'
export const LIVE_CREDS_SYNC_EVENT = 'dice-lab-live-creds-sync'
export const LIVE_BALANCES_STORAGE = 'dice-lab-live-balances'
export const LIVE_BALANCES_SYNC_EVENT = 'dice-lab-live-balances-sync'
export const SIM_SESSION_STORAGE = 'dice-lab-sim-session'
export const SIM_SESSION_SYNC_EVENT = 'dice-lab-sim-session-sync'

export const DEFAULT_CURRENCY_PRESETS = ['usdt', 'thb', 'btc', 'eth', 'ltc', 'sol', 'trx', 'pol']

export function parseCurrencyPresets(raw?: string): string[] {
  const list = (raw || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return list.length > 0 ? Array.from(new Set(list)) : [...DEFAULT_CURRENCY_PRESETS]
}

export function loadLiveBalances(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LIVE_BALANCES_STORAGE)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function saveLiveBalances(balances: Record<string, number>): void {
  try {
    localStorage.setItem(LIVE_BALANCES_STORAGE, JSON.stringify(balances))
    window.dispatchEvent(new CustomEvent(LIVE_BALANCES_SYNC_EVENT, { detail: balances }))
  } catch {
    // ignore storage errors
  }
}

export type SimSessionRoll = {
  id: string
  timestamp: string
  round: number
  bet: number
  chance: number
  multiplier: number
  won: boolean
  pnl: number
  balance: number
  vault: number
  mode: 'WAGER' | 'PROFIT'
  /** Dice roll value 0–99.99 (optional on old snapshots). */
  roll?: number
  /** Consecutive-loss step for this roll (optional on old snapshots). */
  conLoss?: number
}

export type SimSessionSnapshot = {
  status: string
  totalRounds: number
  wins: number
  losses: number
  wagered: number
  profit: number
  vault: number
  currentBalance: number
  maxWinStreak: number
  maxLossStreak: number
  rolls: SimSessionRoll[]
}

export function loadSimSession(): SimSessionSnapshot | null {
  try {
    const raw = localStorage.getItem(SIM_SESSION_STORAGE)
    if (!raw) return null
    return JSON.parse(raw) as SimSessionSnapshot
  } catch {
    return null
  }
}

export function saveSimSession(snapshot: SimSessionSnapshot): void {
  try {
    localStorage.setItem(SIM_SESSION_STORAGE, JSON.stringify(snapshot))
    window.dispatchEvent(new CustomEvent(SIM_SESSION_SYNC_EVENT, { detail: snapshot }))
  } catch {
    // ignore storage errors
  }
}

export function clearSimSession(): void {
  try {
    localStorage.removeItem(SIM_SESSION_STORAGE)
    window.dispatchEvent(new CustomEvent(SIM_SESSION_SYNC_EVENT, { detail: null }))
  } catch {
    // ignore storage errors
  }
}

export function loadLiveApiKey(): string {
  try {
    return localStorage.getItem(LIVE_API_KEY_STORAGE) ?? ''
  } catch {
    return ''
  }
}

export function saveLiveApiKey(apiKey: string): void {
  try {
    if (apiKey) localStorage.setItem(LIVE_API_KEY_STORAGE, apiKey)
    else localStorage.removeItem(LIVE_API_KEY_STORAGE)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(LIVE_CREDS_SYNC_EVENT))
    }
  } catch {
    /* ignore */
  }
}

export function loadLiveRounds(fallback = 10): number {
  try {
    const raw = localStorage.getItem(LIVE_ROUNDS_STORAGE)
    if (!raw) return fallback
    const n = Number(raw)
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback
  } catch {
    return fallback
  }
}

export function saveLiveRounds(rounds: number): void {
  try {
    localStorage.setItem(LIVE_ROUNDS_STORAGE, String(Math.max(1, Math.floor(rounds))))
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(LIVE_CREDS_SYNC_EVENT))
    }
  } catch {
    /* ignore */
  }
}

export function loadFusionConfig(): FusionConfig {
  try {
    const raw = localStorage.getItem(FUSION_KEY)
    if (!raw) return { ...DEFAULT_FUSION }
    return { ...DEFAULT_FUSION, ...(JSON.parse(raw) as Partial<FusionConfig>) }
  } catch {
    return { ...DEFAULT_FUSION }
  }
}

export function saveFusionConfig(cfg: FusionConfig): void {
  try {
    localStorage.setItem(FUSION_KEY, JSON.stringify(cfg))
  } catch {
    /* ignore */
  }
}

// ── SSOT write: dashboard → config/fusion.env ───────────────────────
// Save used to stop at localStorage, so a reload re-synced the old file
// values and every edit appeared to snap back. This POSTs the whitelisted
// fields to the backend, which rewrites the real fusion.env (comments and
// secret keys preserved) and returns the values it actually stored.

export type FusionSaveResult = {
  ok: boolean
  path?: string
  mtime?: number
  written?: number
  error?: string
}

export async function saveFusionConfigToEnv(
  cfg: FusionConfig,
): Promise<FusionSaveResult> {
  try {
    const res = await fetch('/api/fusion/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: cfg }),
    })
    const text = await res.text()
    if (!text) {
      return {
        ok: false,
        error: `Backend returned an empty response (HTTP ${res.status}). Start it with: cd dice-dashboard/backend && python live_api.py`,
      }
    }
    const data = JSON.parse(text)
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` }
    }

    // Keep the browser cache exactly in step with what the file now holds.
    if (data.config) {
      const merged: FusionConfig = {
        ...DEFAULT_FUSION,
        ...(data.config as Partial<FusionConfig>),
      }
      saveFusionConfig(merged)
      syncedThisSession = {
        config: merged,
        path: typeof data.path === 'string' ? data.path : 'config/fusion.env',
        mtime: typeof data.mtime === 'number' ? data.mtime : null,
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(FUSION_SYNC_EVENT, { detail: syncedThisSession }),
        )
      }
    }

    return {
      ok: true,
      path: typeof data.path === 'string' ? data.path : undefined,
      mtime: typeof data.mtime === 'number' ? data.mtime : undefined,
      written: typeof data.written === 'number' ? data.written : undefined,
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Save failed' }
  }
}

// ── SSOT sync: config/fusion.env → dashboard ───────────────────────
// The file is the source of truth for both engines, so the dashboard
// pulls it through the backend (GET /api/fusion/config) instead of
// relying on the hardcoded DEFAULT_FUSION snapshot.

export type FusionEnvSource = {
  config: FusionConfig
  path: string
  mtime: number | null
}

/** Fired after a successful sync so open panels can refresh. */
export const FUSION_SYNC_EVENT = 'dice-lab-fusion-synced'

let syncedThisSession: FusionEnvSource | null = null
let syncInFlight: Promise<FusionEnvSource | null> | null = null

export function currentFusionEnvSource(): FusionEnvSource | null {
  return syncedThisSession
}

/**
 * Load FusionConfig from config/fusion.env via the dashboard backend.
 * Cached for the session (tab switches don't stomp local edits); pass
 * `force` for the Reload button. Returns null when the backend is down.
 */
export async function syncFusionConfigFromEnv(
  force = false,
): Promise<FusionEnvSource | null> {
  if (!force && syncedThisSession) return syncedThisSession
  if (syncInFlight) return syncInFlight

  syncInFlight = (async () => {
    try {
      const res = await fetch('/api/fusion/config')
      if (!res.ok) return null
      const data = await res.json()
      if (!data?.ok || !data.config) return null

      const config: FusionConfig = { ...DEFAULT_FUSION, ...(data.config as Partial<FusionConfig>) }
      saveFusionConfig(config)

      const source: FusionEnvSource = {
        config,
        path: typeof data.path === 'string' ? data.path : 'config/fusion.env',
        mtime: typeof data.mtime === 'number' ? data.mtime : null,
      }
      syncedThisSession = source
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(FUSION_SYNC_EVENT, { detail: source }))
      }
      return source
    } catch {
      return null
    } finally {
      syncInFlight = null
    }
  })()

  return syncInFlight
}

// ── math ────────────────────────────────────────────────────────────

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export function payoutFor(chancePct: number, houseEdge: number): number {
  const cd = clamp(chancePct / 100, 0.0001, 0.9999)
  let payout = houseEdge > 0 ? (1 - houseEdge / 100) / cd : 0.99 / cd
  if (payout <= 1) payout = 1.0001
  return payout
}

export function multiplierFor(
  chancePct: number,
  bonusPct: number,
  useHouseEdge: boolean,
  houseEdge: number,
): number {
  const payout = payoutFor(chancePct, useHouseEdge ? houseEdge : 0)
  return 1 + (1 + bonusPct / 100) / (payout - 1)
}

export function divisorByMul(mul: number, losses: number): number {
  if (mul <= 1) return Math.max(1, losses)
  let total = 0
  let term = 1
  for (let i = 0; i < losses; i += 1) {
    total += term
    term *= mul
    if (!Number.isFinite(total)) return Number.POSITIVE_INFINITY
  }
  return total
}

/**
 * Consecutive losses the capital actually survives at `bet`.
 * Needed when the bet floor (minBet) is higher than the money-based base bet:
 * the ladder then costs more than the capital and the theoretical
 * allowed-losses count can never be reached.
 */
export function affordableLosses(
  bet: number,
  mul: number,
  capital: number,
  cap = 999,
): number {
  const limit = Math.max(1, Math.min(cap, 999))
  if (!(bet > 0) || !(capital > 0)) return 1
  const step = mul > 1 ? mul : 1
  const ceiling = capital * (1 + 1e-9)
  let total = 0
  let term = bet
  let n = 0
  while (n < limit) {
    total += term
    if (total > ceiling) break
    n += 1
    term *= step
  }
  return Math.max(1, n)
}

export function allowedLossesFor(chancePct: number, alpha: number): number {
  const p = clamp(chancePct / 100, 0.0001, 0.9999)
  const q = 1 - p
  if (q >= 1) return 999
  return Math.max(3, Math.ceil(Math.log(alpha) / Math.log(q)))
}

export function randomChance(cfg: FusionConfig): number {
  const c = cfg.chanceMin + Math.random() * (cfg.chanceMax - cfg.chanceMin)
  return clamp(c, 0.01, 99)
}

// ── engine state ────────────────────────────────────────────────────

export type FusionMode = 'WAGER' | 'PROFIT'

export type FusionRoll = {
  id: number
  round: number
  roll: number
  chance: number
  win: boolean
  bet: number
  payout: number
  pnl: number
  balance: number
  vault: number
  mode: FusionMode
  /** Consecutive losses (before this win, or including this loss). */
  conLoss?: number
  /** Present on LIVE rounds recorded by the backend (Stake diceRoll.id). */
  betId?: string
  /** Present on LIVE rounds recorded by the backend (Stake nonce). */
  nonce?: number
}

export type FusionState = {
  round: number
  balance: number
  vault: number
  sessionStart: number
  originalCycleBalance: number
  cycleStartBalance: number
  profitCycleStart: number

  mode: FusionMode
  chance: number
  nextBet: number
  baseBet: number
  divisor: number
  lossMul: number
  allowedLosses: number

  consecutiveLosses: number
  lossStreak: number
  maxLossStreak: number
  wins: number
  losses: number

  wagered: number
  wagerCycleStart: number
  wagerBaseBet: number
  wagerLossAmount: number

  peak: number
  maxDrawdown: number

  equity: number[]
  rolls: FusionRoll[]
  lastRoll: FusionRoll | null
  reason: string | null
}

let rollId = 0

export function createFusionState(cfg: FusionConfig): FusionState {
  const s: FusionState = {
    round: 0,
    balance: cfg.startBalance,
    vault: 0,
    sessionStart: cfg.startBalance,
    originalCycleBalance: cfg.startBalance,
    cycleStartBalance: cfg.startBalance,
    profitCycleStart: cfg.startBalance,

    mode: cfg.mainMode === 1 ? 'WAGER' : 'PROFIT',
    chance: cfg.mainMode === 1 ? cfg.wagerChance : cfg.autoChance ? randomChance(cfg) : cfg.chanceFixed,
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
  }

  if (s.mode === 'WAGER') {
    s.wagerBaseBet = cfg.autoCalBaseBet
      ? Math.max(s.balance * (cfg.wagerBetPct / 100), cfg.minBet)
      : Math.max(cfg.manualBaseBet, cfg.minBet)
    s.nextBet = s.wagerBaseBet
  } else {
    updateBase(s, cfg, s.chance)
    s.nextBet = Math.max(s.baseBet, cfg.minBet)
  }

  return s
}

function updateBase(s: FusionState, cfg: FusionConfig, activeChance?: number): void {
  const ref = activeChance ?? (cfg.autoChance ? cfg.chanceMin : cfg.chanceFixed)

  const theoretical = cfg.autoCalAllowedLoss
    ? allowedLossesFor(ref, cfg.riskAlpha)
    : cfg.allowedLosses
  s.allowedLosses = Math.max(1, theoretical)

  const useHe = cfg.mainMode === 2
  const effMul = cfg.autoCalLossMul
    ? multiplierFor(ref, cfg.riskBonusPct, useHe, cfg.houseEdge)
    : cfg.manualLossMul
  s.lossMul = effMul

  if (cfg.autoCalBaseBet) {
    const d = divisorByMul(effMul, s.allowedLosses)
    s.divisor = d
    // Vault mode: use originalCycleBalance (non-vaulted capital); Compound: use current cycle base
    const capitalBase = cfg.enableVault ? s.originalCycleBalance : s.cycleStartBalance
    const sized = Number.isFinite(d) && d > 0 ? capitalBase / d : cfg.minBet
    s.baseBet = sized < cfg.minBet ? cfg.minBet : sized
  } else {
    s.baseBet = Math.max(cfg.manualBaseBet, cfg.minBet)
    s.divisor = 1
  }
  if (s.baseBet < cfg.minBet) s.baseBet = cfg.minBet

  // Bet floor (or a manual base bet) can be larger than money-based sizing.
  // The ladder then costs more than the capital, so the theoretical
  // allowed-losses count is unreachable — cap it at what the bet can survive.
  const survivalCapital = cfg.enableVault ? s.balance : s.cycleStartBalance
  const affordable = affordableLosses(s.baseBet, effMul, survivalCapital, s.allowedLosses)
  if (affordable < s.allowedLosses) s.allowedLosses = affordable
}

function separateProfitReset(s: FusionState, cfg: FusionConfig): void {
  const cp = s.balance - s.originalCycleBalance
  if (cp > 0) {
    if (cfg.enableVault) {
      s.vault += cp
      s.balance = s.originalCycleBalance
      s.cycleStartBalance = s.originalCycleBalance
    } else {
      s.originalCycleBalance = s.balance
      s.cycleStartBalance = s.balance
    }
  }
}

function switchToWager(s: FusionState, cfg: FusionConfig): void {
  s.mode = 'WAGER'
  s.lossStreak = 0
  s.consecutiveLosses = 0
  // Vault mode: working balance excludes vault; Compound: full balance
  const workingBal = cfg.enableVault ? s.balance : s.balance
  s.wagerCycleStart = workingBal
  s.wagerBaseBet = cfg.autoCalBaseBet
    ? Math.max(s.wagerCycleStart * (cfg.wagerBetPct / 100), cfg.minBet)
    : Math.max(cfg.manualBaseBet, cfg.minBet)
  s.wagerLossAmount = 0
  s.chance = cfg.wagerChance
  s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet)
}

function switchToProfit(s: FusionState, cfg: FusionConfig): void {
  s.mode = 'PROFIT'
  s.lossStreak = 0
  s.consecutiveLosses = 0
  // Vault mode: profit cycle tracks working balance; originalCycleBalance stays as capital ref
  s.profitCycleStart = s.balance
  s.cycleStartBalance = s.balance
  s.chance = cfg.autoChance ? randomChance(cfg) : cfg.chanceFixed
  updateBase(s, cfg, s.chance)
  s.nextBet = Math.max(s.baseBet, cfg.minBet)
}

/** Reset the progression ladder without touching balance or session totals. */
export function resetFusionProgression(s: FusionState, cfg: FusionConfig): void {
  s.consecutiveLosses = 0
  s.lossStreak = 0
  if (s.mode === 'WAGER') {
    s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet)
    s.chance = cfg.wagerChance
  } else {
    updateBase(s, cfg, s.chance)
    s.nextBet = Math.max(s.baseBet, cfg.minBet)
  }
}

/** Advance one round. Returns a stop reason when the run must end. */
export function stepFusion(s: FusionState, cfg: FusionConfig, betOverride?: number): string | null {
  if (s.round >= cfg.maxRounds) return 'max rounds'
  if (s.balance <= cfg.minBet) return 'balance exhausted'

  s.round += 1

  const requested = betOverride !== undefined && Number.isFinite(betOverride) && betOverride > 0 ? betOverride : s.nextBet
  const bet = Math.min(requested, s.balance)
  const chance = s.chance
  const roll = Math.round(Math.random() * 9999) / 100
  const target = 100 - chance
  const win = roll >= target
  const payout = payoutFor(chance, cfg.houseEdge)
  const pnl = win ? bet * (payout - 1) : -bet

  s.balance += pnl
  s.wagered += bet

  // Create roll entry for the UI
  const record: FusionRoll = {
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
    conLoss: win ? s.consecutiveLosses : s.consecutiveLosses + 1,
  }
  s.lastRoll = record
  s.rolls = [record, ...s.rolls].slice(0, 60)
  if (s.equity.length < 6000) s.equity.push(s.balance + s.vault)

  s.peak = Math.max(s.peak, s.balance + s.vault)
  const dd = ((s.peak - (s.balance + s.vault)) / s.peak) * 100
  s.maxDrawdown = Math.max(s.maxDrawdown, dd)

  if (win) {
    s.wins += 1
    s.lossStreak = 0
    s.consecutiveLosses = 0

    if (s.mode === 'WAGER') {
      s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet)
      s.chance = cfg.wagerChance
      if (cfg.mainMode === 1 && cfg.enableWagerTarget && s.wagered >= cfg.wagerTarget) {
        separateProfitReset(s, cfg)
        return 'wager target reached'
      }
    } else {
      if (cfg.autoChance) {
        if (cfg.randomOnWin) s.chance = randomChance(cfg)
      } else {
        s.chance = cfg.chanceFixed
      }

      updateBase(s, cfg, s.chance)
      s.nextBet = Math.max(s.baseBet, cfg.minBet)

      if (cfg.mainMode === 1) {
        const need = s.wagerLossAmount + (s.originalCycleBalance * cfg.recoverProfitPct) / 100
        const gain = s.balance - s.profitCycleStart
        if (gain >= need) {
          separateProfitReset(s, cfg)
          switchToWager(s, cfg)
        }
      } else {
        const cp = s.balance - s.originalCycleBalance
        if (cp > 0) {
          separateProfitReset(s, cfg)
          if (cfg.autoChance && !cfg.randomOnWin) s.chance = randomChance(cfg)
          updateBase(s, cfg, s.chance)
          s.nextBet = Math.max(s.baseBet, cfg.minBet)
        }
      }
    }
  } else {
    s.losses += 1
    s.lossStreak += 1
    s.consecutiveLosses += 1
    s.maxLossStreak = Math.max(s.maxLossStreak, s.lossStreak)

    if (s.mode === 'WAGER') {
      const cycleLoss = s.wagerCycleStart - s.balance
      const lossPct = s.wagerCycleStart > 0 ? (cycleLoss / s.wagerCycleStart) * 100 : 0
      if (cfg.mainMode === 1 && lossPct >= cfg.lossCutPct) {
        s.wagerLossAmount = cycleLoss
        switchToProfit(s, cfg)
      } else {
        s.nextBet = Math.max(s.wagerBaseBet, cfg.minBet)
        s.chance = cfg.wagerChance
      }
    } else {
      if (cfg.autoChance && cfg.randomOnLose) s.chance = randomChance(cfg)

      const useHe = cfg.mainMode === 2
      const mul = cfg.autoCalLossMul
        ? multiplierFor(s.chance, cfg.riskBonusPct, useHe, cfg.houseEdge)
        : cfg.manualLossMul
      s.lossMul = mul

      let newBet = bet * mul
      if (newBet > s.balance) newBet = s.balance * 0.9
      s.nextBet = Math.max(newBet, cfg.minBet)

      if (s.consecutiveLosses >= s.allowedLosses) {
        updateBase(s, cfg, s.chance)
        s.consecutiveLosses = 0
        s.nextBet = Math.max(s.baseBet, cfg.minBet)
      }

      if (cfg.mainMode === 1) {
        const need = s.wagerLossAmount + (s.originalCycleBalance * cfg.recoverProfitPct) / 100
        const gain = s.balance - s.profitCycleStart
        if (gain >= need) {
          separateProfitReset(s, cfg)
          switchToWager(s, cfg)
        }
      }
    }
  }

  if (s.nextBet < cfg.minBet) s.nextBet = cfg.minBet

  // ── stop rules ──
  const totalPnl = cfg.enableVault
    ? s.vault + (s.balance - s.originalCycleBalance)
    : s.balance - s.sessionStart
  const ratio = s.sessionStart > 0 ? totalPnl / s.sessionStart : 0

  if (cfg.stopProfit > 0 && ratio >= cfg.stopProfit) return 'profit target hit'
  if (cfg.stopLoss > 0 && ratio <= -cfg.stopLoss) return 'loss limit hit'
  if (cfg.stopLossStreak > 0 && s.lossStreak >= cfg.stopLossStreak) return 'loss streak limit'
  if (s.round >= cfg.maxRounds) return 'max rounds'
  return null
}

export function fusionTotalPnl(s: FusionState, cfg: FusionConfig): number {
  return cfg.enableVault ? s.vault + (s.balance - s.originalCycleBalance) : s.balance - s.sessionStart
}

/** Adaptive money formatting — fusion balances are often sub-1 (DOGE). */
export function fmtMoney(v: number): string {
  const a = Math.abs(v)
  let s: string
  if (a >= 1000) s = v.toFixed(2)
  else if (a >= 1) s = v.toFixed(4)
  else if (a >= 0.01) s = v.toFixed(6)
  else s = v.toFixed(8)
  // trim trailing zeros but keep at least 2 decimals
  const [int, dec = ''] = s.split('.')
  const trimmed = dec.replace(/0+$/, '')
  return trimmed.length >= 2 ? `${int}.${trimmed}` : `${int}.${(dec + '00').slice(0, 2)}`
}