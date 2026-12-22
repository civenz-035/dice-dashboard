import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  type FusionConfig,
  type FusionRoll,
  type FusionState,
  FUSION_SYNC_EVENT,
  LIVE_BALANCES_SYNC_EVENT,
  LIVE_CREDS_SYNC_EVENT,
  allowedLossesFor,
  affordableLosses,
  clearSimSession,
  createFusionState,
  fmtMoney,
  fusionTotalPnl,
  loadFusionConfig,
  loadLiveApiKey,
  loadLiveBalances,
  loadLiveRounds,
  parseCurrencyPresets,
  resetFusionProgression,
  saveFusionConfig,
  saveFusionConfigToEnv,
  saveLiveApiKey,
  saveLiveBalances,
  saveLiveRounds,
  saveSimSession,
  stepFusion,
  syncFusionConfigFromEnv,
} from '../lib/fusion'
import {
  AUTOMATION_SYNC_EVENT,
  DEFAULT_AUTOMATION,
  cloneAutomationConfig,
  loadAutomationConfig,
} from '../lib/automation'
import {
  clampBetForAutomation,
  createAutomationState,
  evaluateAutomation,
} from '../lib/automationEngine'
import {
  DEFAULT_METRICS,
  MAX_METRICS,
  METRIC_DEFS,
  METRIC_PRESETS,
  type MetricId,
  type MetricVisibility,
  loadMetricVisibility,
  saveMetricVisibility,
} from '../lib/monitorPrefs'
import BetInfoModal from './BetInfoModal'
import {
  EMERGENCY_STOP_EVENT,
  SETTINGS_SYNC_EVENT,
  loadSettings,
  playAlertSound,
  type AppSettings,
} from '../lib/settings'

type Status = 'stopped' | 'running' | 'paused' | 'finished' | 'replaying'
type RunMode = 'sim' | 'live'

type LiveRoll = {
  round: number
  bet: number
  chance: number
  roll: number
  won: boolean
  pnl: number
  balance: number
  vault?: number
  mode?: 'WAGER' | 'PROFIT'
  conLoss?: number
  betId?: string
  nonce?: number
}

type LiveMeta = {
  startBalance: number
  finalBalance: number
  wins: number
  losses: number
  totalWagered: number
  maxLossStreak: number
  reason?: string | null
  vaultTotal?: number
  nextBet?: number
  baseBet?: number
  chance?: number
  lossMul?: number
  allowedLosses?: number
  consecutiveLosses?: number
  currentMode?: 'WAGER' | 'PROFIT'
}

let liveRollId = 0

/**
 * LIVE needs the FastAPI backend behind /api. Probe /api/health so the UI can
 * enable LIVE where a backend exists (localhost, or a Lightsail box that serves
 * this build) and explain itself where it does not (static hosting) instead of
 * failing with a 404.
 */
const useApiReady = () => {
  const [apiReady, setApiReady] = useState(false)
  useEffect(() => {
    let alive = true
    const check = () => {
      fetch('/api/health', { cache: 'no-store' })
        .then((res) => {
          if (alive) setApiReady(res.ok)
        })
        .catch(() => {
          if (alive) setApiReady(false)
        })
    }
    check()
    const id = window.setInterval(check, 30000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])
  return apiReady
}

/** Build a display state from the rolls returned by the live API. */
const buildLiveState = (cfg: FusionConfig, meta: LiveMeta, rolls: LiveRoll[]): FusionState => {
  const start = meta.startBalance
  const s = createFusionState(cfg)

  s.sessionStart = start
  s.originalCycleBalance = start
  s.cycleStartBalance = start
  s.profitCycleStart = start
  s.vault = meta.vaultTotal ?? (rolls.length ? (rolls[rolls.length - 1].vault ?? 0) : 0)
  s.balance = rolls.length ? rolls[rolls.length - 1].balance : start
  s.equity = [start, ...rolls.map((r) => r.balance + (r.vault ?? 0))]
  s.round = rolls.length
  s.wins = 0
  s.losses = 0
  s.wagered = 0
  s.peak = start
  s.maxDrawdown = 0
  s.maxLossStreak = meta.maxLossStreak
  s.reason = meta.reason ?? null
  s.mode = meta.currentMode ?? (rolls.length ? (rolls[rolls.length - 1].mode ?? 'PROFIT') : s.mode)
  s.nextBet = meta.nextBet ?? (rolls.length ? rolls[rolls.length - 1].bet : cfg.minBet)
  if (typeof meta.chance === 'number' && meta.chance > 0) {
    s.chance = meta.chance
  } else if (rolls.length) {
    s.chance = rolls[rolls.length - 1].chance
  }

  let peak = start
  let runningConLoss = 0
  const mapped: FusionRoll[] = rolls.map((r) => {
    const rollConLoss =
      typeof r.conLoss === 'number'
        ? r.conLoss
        : r.won
          ? runningConLoss
          : runningConLoss + 1
    if (r.won) {
      s.wins += 1
      runningConLoss = 0
    } else {
      s.losses += 1
      runningConLoss += 1
    }
    s.wagered += r.bet
    const eq = r.balance + (r.vault ?? 0)
    peak = Math.max(peak, eq)
    const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0
    s.maxDrawdown = Math.max(s.maxDrawdown, dd)
    return {
      id: ++liveRollId,
      round: r.round,
      roll: r.roll,
      chance: r.chance,
      win: r.won,
      bet: r.bet,
      payout: r.bet > 0 && r.pnl > 0 ? 1 + r.pnl / r.bet : 0,
      pnl: r.pnl,
      balance: r.balance,
      vault: r.vault ?? 0,
      mode: r.mode ?? 'PROFIT',
      conLoss: rollConLoss,
      betId: r.betId || undefined,
      nonce: r.nonce || undefined,
    }
  })
  s.peak = peak
  s.consecutiveLosses =
    typeof meta.consecutiveLosses === 'number' ? meta.consecutiveLosses : runningConLoss
  if (typeof meta.lossMul === 'number' && meta.lossMul > 0) {
    s.lossMul = meta.lossMul
  }
  if (typeof meta.allowedLosses === 'number' && meta.allowedLosses > 0) {
    s.allowedLosses = meta.allowedLosses
  } else if (cfg.autoCalAllowedLoss && s.chance > 0) {
    s.allowedLosses = allowedLossesFor(s.chance, cfg.riskAlpha)
  }
  if (typeof meta.baseBet === 'number' && meta.baseBet > 0) {
    s.baseBet = Math.max(meta.baseBet, cfg.minBet)
  }
  // Backstops older backends: never advertise a streak the money cannot survive.
  if (s.baseBet > 0 && s.allowedLosses > 0) {
    const survivalCapital = cfg.enableVault ? s.balance : s.cycleStartBalance
    s.allowedLosses = affordableLosses(
      s.baseBet,
      s.lossMul > 1 ? s.lossMul : cfg.manualLossMul,
      survivalCapital,
      s.allowedLosses,
    )
  }
  s.lastRoll = mapped.length ? mapped[mapped.length - 1] : null
  s.rolls = [...mapped].reverse().slice(0, 60)
  return s
}

/** Click-through detail for a single round (SIM or LIVE) — shared BET INFORMATION card. */
const RollDetailCard = ({
  roll,
  currency,
  onClose,
}: {
  roll: FusionRoll
  currency: string
  onClose: () => void
}) => (
  <BetInfoModal
    currency={currency}
    onClose={onClose}
    info={{
      round: roll.round,
      mode: roll.mode,
      win: roll.win,
      roll: roll.roll,
      chance: roll.chance,
      bet: roll.bet,
      payout: roll.payout,
      pnl: roll.pnl,
      balance: roll.balance,
      vault: roll.vault,
      conLoss: roll.conLoss,
      betId: roll.betId,
      nonce: roll.nonce,
    }}
  />
)

type MetricDetailRow = { label: string; value: string; tone?: string }

/** Full (never truncated) breakdown for a KPI card — tap/click the card. */
const MetricDetailSheet = ({
  title,
  icon,
  rows,
  note,
  onClose,
}: {
  title: string
  icon?: string
  rows: MetricDetailRow[]
  note?: string
  onClose: () => void
}) => (
  <div
    className="fixed inset-0 z-[70] bg-dark-scrim/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-gutter-md"
    onClick={onClose}
    role="dialog"
    aria-modal="true"
    aria-label={`${title} detail`}
  >
    <div
      className="w-full sm:max-w-sm max-h-[82vh] overflow-y-auto bg-dark-surface-container border-t sm:border border-dark-outline-variant rounded-t-xl sm:rounded-xl p-gutter-lg shadow-2xl flex flex-col gap-gutter-md"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-gutter-sm">
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Metric detail</span>
          <div className="flex items-center gap-gutter-xs">
            {icon && <span className="text-sm">{icon}</span>}
            <span className="font-body text-title-md text-dark-on-surface">{title}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close metric detail"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            close
          </span>
        </button>
      </div>

      <div className="flex flex-col gap-gutter-xs">
        {rows.map((r) => (
          <div
            key={r.label}
            className="flex items-center justify-between gap-gutter-md rounded-md bg-dark-surface-container-low border border-dark-outline-variant px-gutter-md py-gutter-sm"
          >
            <span className="font-body text-label-sm uppercase text-dark-on-surface-variant shrink-0">{r.label}</span>
            <span className={`font-mono text-mono-sm text-right break-all ${r.tone ?? 'text-dark-on-surface'}`}>
              {r.value}
            </span>
          </div>
        ))}
      </div>

      {note && (
        <div className="rounded-md border border-dark-primary bg-dark-surface-container-low px-gutter-md py-gutter-sm font-body text-label-sm text-dark-on-surface-variant">
          {note}
        </div>
      )}
    </div>
  </div>
)

const FusionMonitor = ({ isActive = true }: { isActive?: boolean }) => {
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive
  const [config, setConfig] = useState<FusionConfig>(() => loadFusionConfig())
  const [status, setStatus] = useState<Status>('stopped')
  const [state, setState] = useState<FusionState>(() => createFusionState(loadFusionConfig()))
  const [speed, setSpeed] = useState(2)
  const [mode, setMode] = useState<RunMode>('sim')
  const [stopOnHit, setStopOnHit] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [detailRoll, setDetailRoll] = useState<FusionRoll | null>(null)
  const [detailMetric, setDetailMetric] = useState<MetricId | null>(null)
  const [showHelp, setShowHelp] = useState(false)
  const [visibility, setVisibility] = useState<MetricVisibility>(() => loadMetricVisibility())
  const [graphMode, setGraphMode] = useState<'pnl' | 'balance' | 'roll'>('balance')
  const [graphRange, setGraphRange] = useState<'20' | '50' | '100' | 'all'>('all')
  const [graphY, setGraphY] = useState<'auto' | 'zero'>('auto')
  const [appSettings, setAppSettings] = useState<AppSettings>(() => loadSettings())
  const settingsRef = useRef<AppSettings>(appSettings)
  settingsRef.current = appSettings
  const soundRef = useRef<{ id: number | null; at: number }>({ id: null, at: 0 })

  // Live API state — key + liveRounds are configured in Fusion -> Live (localStorage).
  const apiReady = useApiReady()
  const [apiKey, setApiKey] = useState(() => loadLiveApiKey())
  const [runningLive, setRunningLive] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [liveCurrency, setLiveCurrency] = useState<string | null>(null)
  const [liveRounds, setLiveRounds] = useState(() => loadLiveRounds(config.maxRounds || 10))
  const [liveBalances, setLiveBalances] = useState<Record<string, number>>(() => loadLiveBalances())
  const [refreshingBalance, setRefreshingBalance] = useState(false)
  const [chartHoverIdx, setChartHoverIdx] = useState<number | null>(null)
  const [hoverPx, setHoverPx] = useState<{ x: number; y: number; flipX: boolean; flipY: boolean } | null>(null)
  const [showApiKey, setShowApiKey] = useState(false)
  const [replayNotice, setReplayNotice] = useState<string | null>(null)
  const [autoOn, setAutoOn] = useState(() => Boolean((loadAutomationConfig() ?? DEFAULT_AUTOMATION).enabled))
  const liveRoundsRef = useRef(liveRounds)
  liveRoundsRef.current = liveRounds
  const applyReplayRef = useRef<() => void>(() => {})

  const timerRef = useRef<ReturnType<typeof setInterval> | number | null>(null)
  const chartRef = useRef<HTMLDivElement | null>(null)
  const simRef = useRef<FusionState>(createFusionState(config))
  const simWinStreakRef = useRef(0)
  const simMaxWinStreakRef = useRef(0)
  const configRef = useRef<FusionConfig>(config)
  const statusRef = useRef<Status>('stopped')
  const stopRef = useRef<() => void>(() => {})
  const speedRef = useRef(speed)
  const stopOnHitRef = useRef(false)
  const modeRef = useRef<RunMode>('sim')
  const replayRef = useRef<{ cfg: FusionConfig; meta: LiveMeta; rolls: LiveRoll[]; i: number } | null>(null)
  const liveJobIdRef = useRef<string | null>(null)
  const livePollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const liveRollsRef = useRef<LiveRoll[]>([])
  const autoConfigRef = useRef(cloneAutomationConfig(loadAutomationConfig() ?? DEFAULT_AUTOMATION))
  const autoStateRef = useRef(createAutomationState(config.startBalance))

  const clearLivePoll = () => {
    if (livePollTimerRef.current !== null) {
      clearTimeout(livePollTimerRef.current)
      livePollTimerRef.current = null
    }
  }

  const clearTimer = () => {
    if (timerRef.current !== null) {
      // Handle both setInterval and requestAnimationFrame
      if (typeof timerRef.current === 'number') {
        cancelAnimationFrame(timerRef.current)
      } else {
        clearInterval(timerRef.current)
      }
      timerRef.current = null
    }
  }

  const publish = () => {
    const s = simRef.current
    setState({ ...s, equity: [...s.equity], rolls: [...s.rolls] })
    if (modeRef.current === 'sim' && s.round > 0) {
      const cfg = configRef.current
      saveSimSession({
        status: statusRef.current,
        totalRounds: s.round,
        wins: s.wins,
        losses: s.losses,
        wagered: s.wagered,
        profit: fusionTotalPnl(s, cfg),
        vault: s.vault,
        currentBalance: s.balance,
        maxWinStreak: simMaxWinStreakRef.current,
        maxLossStreak: s.maxLossStreak,
        rolls: s.rolls.map((r) => ({
          id: `sim-${r.id}-${r.round}`,
          timestamp: new Date().toISOString(),
          round: r.round,
          bet: r.bet,
          chance: r.chance,
          multiplier: r.payout,
          won: r.win,
          pnl: r.pnl,
          balance: r.balance,
          vault: r.vault,
          mode: r.mode,
          roll: r.roll,
          conLoss: r.conLoss,
        })),
      })
    }
  }

  // Keep the monitor on config/fusion.env: sync once on mount, then whenever
  // another panel reloads or saves the file. Never swaps config mid-run.
  useEffect(() => {
    const apply = () => {
      // Never swap the config under a run in progress; starts reload it.
      if (statusRef.current === 'running') return
      const fresh = loadFusionConfig()
      configRef.current = fresh
      setConfig(fresh)
      setLiveRounds(loadLiveRounds(fresh.maxRounds || 10))
      simRef.current = createFusionState(fresh)
      autoConfigRef.current = cloneAutomationConfig(loadAutomationConfig() ?? DEFAULT_AUTOMATION)
      setAutoOn(Boolean(autoConfigRef.current.enabled))
      autoStateRef.current = createAutomationState(fresh.startBalance)
      publish()
    }
    const syncAuto = () => {
      const nextAuto = cloneAutomationConfig(loadAutomationConfig() ?? DEFAULT_AUTOMATION)
      setAutoOn(Boolean(nextAuto.enabled))
      if (statusRef.current === 'running') return
      autoConfigRef.current = nextAuto
    }
    const syncCreds = () => {
      setApiKey(loadLiveApiKey())
      setLiveRounds(loadLiveRounds(configRef.current.maxRounds || 10))
    }
    const syncBalances = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, number>>).detail
      setLiveBalances(detail ?? loadLiveBalances())
    }
    const syncSettings = (ev: Event) => {
      const detail = (ev as CustomEvent<AppSettings | undefined>).detail
      const next = detail ?? loadSettings()
      settingsRef.current = next
      setAppSettings(next)
    }
    const onEmergencyStop = () => {
      if (statusRef.current === 'running' || statusRef.current === 'replaying' || liveJobIdRef.current) {
        stopRef.current()
      }
    }
    const onReplaySim = () => applyReplayRef.current()
    void syncFusionConfigFromEnv().then((source) => {
      if (source) apply()
    })
    window.addEventListener(FUSION_SYNC_EVENT, apply)
    window.addEventListener(LIVE_CREDS_SYNC_EVENT, syncCreds)
    window.addEventListener(LIVE_BALANCES_SYNC_EVENT, syncBalances)
    window.addEventListener(AUTOMATION_SYNC_EVENT, syncAuto)
    window.addEventListener(SETTINGS_SYNC_EVENT, syncSettings)
    window.addEventListener(EMERGENCY_STOP_EVENT, onEmergencyStop)
    window.addEventListener('dice-lab-replay-sim', onReplaySim)
    return () => {
      window.removeEventListener(FUSION_SYNC_EVENT, apply)
      window.removeEventListener(LIVE_CREDS_SYNC_EVENT, syncCreds)
      window.removeEventListener(LIVE_BALANCES_SYNC_EVENT, syncBalances)
      window.removeEventListener(AUTOMATION_SYNC_EVENT, syncAuto)
      window.removeEventListener(SETTINGS_SYNC_EVENT, syncSettings)
      window.removeEventListener(EMERGENCY_STOP_EVENT, onEmergencyStop)
      window.removeEventListener('dice-lab-replay-sim', onReplaySim)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const finish = useCallback((reason: string) => {
    clearTimer()
    replayRef.current = null
    statusRef.current = 'finished'
    setStatus('finished')
    simRef.current.reason = reason
    publish()
  }, [])

  const tick = useCallback(() => {
    const s = simRef.current
    const cfg = configRef.current
    const autoCfg = autoConfigRef.current
    const requestedBet = clampBetForAutomation(s.nextBet, autoCfg)
    const reason = stepFusion(s, cfg, requestedBet)
    if (s.lastRoll) {
      if (s.lastRoll.win) {
        simWinStreakRef.current += 1
        if (simWinStreakRef.current > simMaxWinStreakRef.current) {
          simMaxWinStreakRef.current = simWinStreakRef.current
        }
      } else {
        simWinStreakRef.current = 0
      }
    }
    if (reason) {
      finish(reason)
      return
    }
    if (autoCfg.enabled && s.lastRoll) {
      const action = evaluateAutomation(autoStateRef.current, autoCfg, {
        won: s.lastRoll.win,
        bet: s.lastRoll.bet,
        pnl: s.lastRoll.pnl,
      })
      if (action.type === 'reset') {
        resetFusionProgression(s, cfg)
      } else if (action.type === 'stop') {
        finish(`Auto: ${action.reason}`)
        return
      } else if (action.type === 'withdraw' || action.type === 'tip') {
        finish(`Auto: ${action.reason} (SIM จำลองการถอน/ทิป)`)
        return
      }
    }
    if (stopOnHitRef.current && s.lastRoll?.win) finish('stop on hit')
  }, [finish])

  const startTimer = useCallback(() => {
    clearTimer()
    // Use requestAnimationFrame for better tab visibility handling
    let lastTime = performance.now()
    let accumulated = 0
    const interval = 90 // ms between ticks
    
    const loop = (now: number) => {
      if (statusRef.current !== 'running') return
      
      const delta = now - lastTime
      lastTime = now
      accumulated += delta
      
      // Process multiple ticks if we fell behind (tab was backgrounded)
      while (accumulated >= interval && statusRef.current === 'running') {
        for (let i = 0; i < speedRef.current; i += 1) {
          if (statusRef.current !== 'running') break
          tick()
        }
        accumulated -= interval
      }
      
      publish()
      
      if (statusRef.current === 'running') {
        timerRef.current = requestAnimationFrame(loop)
      }
    }
    
    timerRef.current = requestAnimationFrame(loop)
  }, [tick])

  const startSim = useCallback(async () => {
    try {
      clearTimer()
      clearLivePoll()
      // Re-read the SSOT file with a short timeout so a slow/offline backend never blocks Start/Restart.
      const source = settingsRef.current.forceReread
        ? await Promise.race([
            syncFusionConfigFromEnv(true),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
          ])
        : null
      const sourceCfg = source?.config ?? loadFusionConfig()
      const roundsOverride = Math.max(1, Math.min(20000, Number(liveRoundsRef.current) || sourceCfg.maxRounds || 1))
      const fresh: FusionConfig = { ...sourceCfg, maxRounds: roundsOverride }
      configRef.current = fresh
      setConfig(fresh)
      setLiveRounds(roundsOverride)
      replayRef.current = null
      simWinStreakRef.current = 0
      simMaxWinStreakRef.current = 0
      simRef.current = createFusionState(fresh)
      autoConfigRef.current = cloneAutomationConfig(loadAutomationConfig() ?? DEFAULT_AUTOMATION)
      setAutoOn(Boolean(autoConfigRef.current.enabled))
      autoStateRef.current = createAutomationState(fresh.startBalance)
      statusRef.current = 'running'
      setStatus('running')
      publish()
      startTimer()
    } catch (err) {
      console.error('[FusionMonitor] Failed to start SIM:', err)
      statusRef.current = 'stopped'
      setStatus('stopped')
    }
  }, [startTimer])

  const pause = () => {
    clearTimer()
    statusRef.current = 'paused'
    setStatus('paused')
  }

  const resume = () => {
    if (statusRef.current === 'paused') {
      statusRef.current = 'running'
      setStatus('running')
      startTimer()
    }
  }

  const stop = () => {
    clearTimer()
    replayRef.current = null
    if (modeRef.current === 'live' && liveJobIdRef.current) {
      const jobId = liveJobIdRef.current
      simRef.current.reason = 'stopping...'
      publish()
      void postJson(`/api/fusion/live/stop/${jobId}`, {}).catch(() => {
        liveJobIdRef.current = null
        clearLivePoll()
        setRunningLive(false)
        statusRef.current = 'finished'
        setStatus('finished')
        simRef.current.reason = 'manual stop'
        publish()
      })
      return
    }
    statusRef.current = 'finished'
    setStatus('finished')
    simRef.current.reason = 'manual stop'
    publish()
  }
  stopRef.current = stop

  const toggleStopOnHit = () => {
    setStopOnHit((prev) => {
      const next = !prev
      stopOnHitRef.current = next
      if (modeRef.current === 'live' && liveJobIdRef.current) {
        const jobId = liveJobIdRef.current
        void postJson(`/api/fusion/live/stop-on-hit/${jobId}`, { stopOnHit: next }).catch(() => {})
      }
      return next
    })
  }

  const toggleFullscreen = () => {
    setExpanded((prev) => !prev)
  }

  // ── live helpers ────────────────────────────────────────────────
  const postJson = async (url: string, payload: unknown) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const text = await res.text()
    if (!text) {
      throw new Error(
        `Backend returned an empty response (HTTP ${res.status}). ` +
          'Start it with: cd dice-dashboard/backend && python live_api.py',
      )
    }
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`Invalid JSON (HTTP ${res.status}): ${text.slice(0, 160)}`)
    }
  }

  const pollLiveJob = useCallback((jobId: string, cfg: FusionConfig) => {
    const step = async () => {
      if (liveJobIdRef.current !== jobId) return
      try {
        const after = liveRollsRef.current.length
        const res = await fetch(`/api/fusion/live/job/${jobId}?after=${after}`)
        const text = await res.text()
        if (!text) throw new Error(`Backend returned empty response (HTTP ${res.status})`)
        const data = JSON.parse(text)
        if (!data.ok) {
          throw new Error(data.error || 'Live job failed')
        }
        const incoming = (data.newRolls ?? []) as LiveRoll[]
        if (incoming.length > 0) {
          liveRollsRef.current = [...liveRollsRef.current, ...incoming]
        }
        if (data.startBalance > 0) {
          simRef.current = buildLiveState(
            cfg,
            {
              startBalance: data.startBalance,
              finalBalance: data.apiBalance ?? data.balance,
              wins: data.wins ?? 0,
              losses: data.losses ?? 0,
              totalWagered: data.totalWagered ?? 0,
              maxLossStreak: data.maxLossStreak ?? 0,
              reason: data.reason ?? null,
              vaultTotal: data.vault ?? 0,
              nextBet: data.nextBet ?? cfg.minBet,
              baseBet:
                typeof data.baseBet === 'number' && data.baseBet > 0 ? data.baseBet : undefined,
              chance: typeof data.chance === 'number' && data.chance > 0 ? data.chance : undefined,
              lossMul: typeof data.lossMul === 'number' && data.lossMul > 0 ? data.lossMul : undefined,
              allowedLosses:
                typeof data.allowedLosses === 'number' && data.allowedLosses > 0
                  ? data.allowedLosses
                  : undefined,
              consecutiveLosses:
                typeof data.consecutiveLosses === 'number' ? data.consecutiveLosses : undefined,
              currentMode: data.currentMode ?? (cfg.mainMode === 1 ? 'WAGER' : 'PROFIT'),
            },
            liveRollsRef.current,
          )
          publish()
        }
        if (data.currency) setLiveCurrency(String(data.currency))

        if (data.running) {
          livePollTimerRef.current = setTimeout(() => void step(), settingsRef.current.livePollMs)
        } else {
          liveJobIdRef.current = null
          clearLivePoll()
          setRunningLive(false)
          if (data.error) {
            setLiveError(String(data.error))
            statusRef.current = 'stopped'
            setStatus('stopped')
          } else {
            statusRef.current = 'finished'
            setStatus('finished')
          }
        }
      } catch (e) {
        liveJobIdRef.current = null
        clearLivePoll()
        setRunningLive(false)
        setLiveError(e instanceof Error ? e.message : 'Live polling failed')
        statusRef.current = 'stopped'
        setStatus('stopped')
      }
    }
    void step()
  }, [])

  const refreshLiveBalance = async (targetCurrency?: string) => {
    if (!apiReady) {
      setLiveError('ไม่พบ backend (/api/health) — ไม่สามารถดึง balance จาก API ได้')
      return
    }
    if (!apiKey.trim()) {
      setLiveError('กรุณาตั้งค่า Stake API key ที่แท็บ 💎 Fusion → 💻 Live setting ก่อน')
      return
    }
    const activeCur = (targetCurrency || configRef.current.currency || 'pol').toLowerCase()
    setRefreshingBalance(true)
    setLiveError(null)
    try {
      const res = await fetch('/api/fusion/live/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey,
          currency: activeCur,
          baseUrl: configRef.current.baseUrl || 'https://stake.bz',
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        setLiveError(data?.error || `HTTP ${res.status}`)
        return
      }
      if (data.balances && typeof data.balances === 'object') {
        const bals = data.balances as Record<string, number>
        setLiveBalances(bals)
        saveLiveBalances(bals)
      }
      if (!runningLive && typeof data.balance === 'number' && !Number.isNaN(data.balance)) {
        simRef.current.balance = data.balance
        simRef.current.sessionStart = data.balance
        simRef.current.originalCycleBalance = data.balance
        setLiveCurrency(activeCur)
        publish()
      }
    } catch (e: any) {
      setLiveError(e?.message || 'Failed to refresh balance')
    } finally {
      setRefreshingBalance(false)
    }
  }

  const selectLiveCurrency = (nextCode: string) => {
    const code = nextCode.toLowerCase()
    const nextCfg: FusionConfig = { ...configRef.current, currency: code }
    configRef.current = nextCfg
    setConfig(nextCfg)
    setLiveCurrency(code)
    saveFusionConfig(nextCfg)
    void saveFusionConfigToEnv(nextCfg)
    if (!runningLive && liveBalances[code] !== undefined) {
      simRef.current.balance = liveBalances[code]
      simRef.current.sessionStart = liveBalances[code]
      simRef.current.originalCycleBalance = liveBalances[code]
      publish()
    }
  }

  const runLive = async () => {
    if (!apiReady) {
      setLiveError('LIVE ต้องต่อกับ backend (FastAPI) แต่เว็บนี้ไม่พบ /api/health — ใช้โหมดจำลอง (SIM) ได้เต็มที่')
      return
    }
    if (!apiKey.trim()) {
      setLiveError('กรุณาตั้งค่า Stake API key ที่แท็บ 💎 Fusion → 🔴 Live ก่อนเริ่ม')
      return
    }
    // Re-read config/fusion.env right before betting so LIVE is guaranteed to
    // use the same values the Fusion tab just saved (not a stale snapshot).
    const source = settingsRef.current.forceReread ? await syncFusionConfigFromEnv(true) : null
    if (source) {
      configRef.current = source.config
      setConfig(source.config)
      setLiveRounds((prev) => Math.min(prev, source.config.maxRounds || prev))
    }
    const cfg = configRef.current
    
    // DEBUG: Log config values being sent to backend
    console.log('🔍 LIVE Config Debug:', {
      mainMode: cfg.mainMode,
      autoCalBaseBet: cfg.autoCalBaseBet,
      wagerBetPct: cfg.wagerBetPct,
      manualBaseBet: cfg.manualBaseBet,
      startBalance: cfg.startBalance,
      minBet: cfg.minBet,
    })
    
    const currency = (cfg.currency ?? 'pol').toUpperCase()
    const modeLabel = cfg.mainMode === 1 ? '1 (WAGER)' : '2 (PROFIT)'
    const baseLabel = cfg.autoCalBaseBet
      ? `AUTO (${cfg.mainMode === 1 ? `${cfg.wagerBetPct}%` : 'divisor'})`
      : fmtMoney(cfg.manualBaseBet)
    const chanceLabel =
      cfg.mainMode === 1
        ? `${cfg.wagerChance.toFixed(2)}% (wager)`
        : cfg.autoChance
        ? `${cfg.chanceMin.toFixed(2)}-${cfg.chanceMax.toFixed(2)}%`
        : `${cfg.chanceFixed.toFixed(2)}%`
    const liveRoundsSafe = Math.max(1, Math.min(20000, Math.floor(Number(liveRounds) || 1)))
    if (
      !confirm(
        `LIVE MODE: place up to ${liveRoundsSafe} REAL bets in ${currency}?\n\n` +
          `Mode ${modeLabel} · Base ${baseLabel} · Chance ${chanceLabel}` +
          `${cfg.enableVault ? ' · Vault ON' : ''}` +
          `${stopOnHitRef.current ? ' · stop on first win' : ''}\n\nReal money will be wagered.`,
      )
    ) {
      return
    }
    setRunningLive(true)
    setLiveError(null)
    clearTimer()
    clearLivePoll()
    liveRollsRef.current = []
    statusRef.current = 'running'
    setStatus('running')
    try {
      const data = await postJson('/api/fusion/live/start', {
        apiKey,
        currency: cfg.currency ?? 'pol',
        baseUrl: cfg.baseUrl ?? 'https://stake.bz',
        mode: cfg.mainMode,
        rounds: liveRoundsSafe,
        houseEdge: cfg.houseEdge,
        enableVault: cfg.enableVault,
        autoCalBaseBet: cfg.autoCalBaseBet,
        manualBaseBet: cfg.manualBaseBet,
        autoCalLossMul: cfg.autoCalLossMul,
        manualLossMul: cfg.manualLossMul,
        autoCalAllowedLoss: cfg.autoCalAllowedLoss,
        riskAlpha: cfg.riskAlpha,
        allowedLosses: cfg.allowedLosses,
        minBet: cfg.minBet,
        wagerChance: cfg.wagerChance,
        wagerBetPct: cfg.wagerBetPct,
        wagerTarget: cfg.wagerTarget,
        enableWagerTarget: cfg.enableWagerTarget,
        lossCutPct: cfg.lossCutPct,
        recoverProfitPct: cfg.recoverProfitPct,
        autoChance: cfg.autoChance,
        chanceMin: cfg.chanceMin,
        chanceMax: cfg.chanceMax,
        chanceFixed: cfg.chanceFixed,
        randomOnWin: cfg.randomOnWin,
        randomOnLose: cfg.randomOnLose,
        riskBonusPct: cfg.riskBonusPct,
        stopProfit: cfg.stopProfit,
        stopLoss: cfg.stopLoss,
        stopLossStreak: cfg.stopLossStreak,
        stopOnHit: stopOnHitRef.current,
        automation: cloneAutomationConfig(loadAutomationConfig() ?? DEFAULT_AUTOMATION),
      })
      if (!data.ok || !data.jobId) {
        setLiveError(data.error || 'Live start failed')
        setRunningLive(false)
        statusRef.current = 'stopped'
        setStatus('stopped')
        return
      }
      liveJobIdRef.current = String(data.jobId)
      pollLiveJob(String(data.jobId), cfg)
    } catch (e) {
      setLiveError(e instanceof Error ? e.message : 'Live run failed')
      setRunningLive(false)
      statusRef.current = 'stopped'
      setStatus('stopped')
    }
  }

  const switchMode = (next: RunMode) => {
    if (next === modeRef.current) return
    clearTimer()
    clearLivePoll()
    if (liveJobIdRef.current) {
      void postJson(`/api/fusion/live/stop/${liveJobIdRef.current}`, {}).catch(() => {})
      liveJobIdRef.current = null
    }
    setRunningLive(false)
    replayRef.current = null
    modeRef.current = next
    setMode(next)
    setLiveError(null)
    setLiveCurrency(null)
    const fresh = loadFusionConfig()
    configRef.current = fresh
    setConfig(fresh)
    setLiveRounds(fresh.maxRounds || 10)
    simRef.current = createFusionState(fresh)
    autoStateRef.current = createAutomationState(fresh.startBalance)
    autoConfigRef.current = cloneAutomationConfig(loadAutomationConfig() ?? DEFAULT_AUTOMATION)
    setAutoOn(Boolean(autoConfigRef.current.enabled))
    setReplayNotice(null)
    statusRef.current = 'stopped'
    setStatus('stopped')
    publish()
  }

  const commitRounds = (raw: string) => {
    const n = Math.min(20000, Math.max(1, Math.round(Number(raw) || 1)))
    setLiveRounds(n)
    saveLiveRounds(n)
  }

  const resetSession = () => {
    clearTimer()
    clearLivePoll()
    if (liveJobIdRef.current) {
      const jobId = liveJobIdRef.current
      liveJobIdRef.current = null
      void postJson(`/api/fusion/live/stop/${jobId}`, {}).catch(() => {})
    }
    setRunningLive(false)
    replayRef.current = null
    clearSimSession()
    const fresh = loadFusionConfig()
    configRef.current = fresh
    setConfig(fresh)
    simWinStreakRef.current = 0
    simMaxWinStreakRef.current = 0
    simRef.current = createFusionState(fresh)
    autoStateRef.current = createAutomationState(fresh.startBalance)
    autoConfigRef.current = cloneAutomationConfig(loadAutomationConfig() ?? DEFAULT_AUTOMATION)
    setAutoOn(Boolean(autoConfigRef.current.enabled))
    statusRef.current = 'stopped'
    setStatus('stopped')
    setLiveError(null)
    setReplayNotice(null)
    setChartHoverIdx(null)
    setHoverPx(null)
    publish()
  }

  // Load a recorded History round into Monitor SIM (Replay in SIM).
  const applyReplayRequest = () => {
    let req: { chance?: number; bet?: number; currency?: string; round?: number } | null = null
    try {
      const raw = localStorage.getItem('dice-lab-replay-request')
      if (raw) req = JSON.parse(raw)
    } catch {
      req = null
    }
    if (!req) return
    const chance = Number(req.chance)
    const bet = Number(req.bet)
    if (!(chance > 0) || !(bet > 0)) return
    clearTimer()
    clearLivePoll()
    if (liveJobIdRef.current) {
      const jobId = liveJobIdRef.current
      liveJobIdRef.current = null
      void postJson(`/api/fusion/live/stop/${jobId}`, {}).catch(() => {})
    }
    setRunningLive(false)
    replayRef.current = null
    modeRef.current = 'sim'
    setMode('sim')
    const fresh = loadFusionConfig()
    const replayChance = Math.max(0.01, Math.min(99, chance))
    const replayCurrency = String(req.currency || fresh.currency || 'pol').toLowerCase()
    const replayCfg: FusionConfig = {
      ...fresh,
      currency: replayCurrency,
      mainMode: 1,
      wagerChance: replayChance,
      wagerBetPct: 0,
      enableWagerTarget: false,
      autoCalBaseBet: false,
      manualBaseBet: bet,
      minBet: Math.min(fresh.minBet || bet, bet),
      enableVault: false,
      maxRounds: 1,
    }
    configRef.current = replayCfg
    setConfig(replayCfg)
    setLiveRounds(1)
    setLiveCurrency(null)
    simWinStreakRef.current = 0
    simMaxWinStreakRef.current = 0
    simRef.current = createFusionState(replayCfg)
    autoStateRef.current = createAutomationState(replayCfg.startBalance)
    statusRef.current = 'stopped'
    setStatus('stopped')
    setLiveError(null)
    setChartHoverIdx(null)
    setHoverPx(null)
    setReplayNotice(
      `โหลด Round #${req.round ?? '?'} เข้า SIM แล้ว — ${replayChance.toFixed(2)}% · ${fmtMoney(bet)} ${replayCurrency.toUpperCase()} (กด Start Bot เพื่อเล่น 1 รอบ)`,
    )
    publish()
  }
  applyReplayRef.current = applyReplayRequest

  // Keyboard shortcuts run from an old closure; keep the latest handler here.
  const runLiveRef = useRef(runLive)
  runLiveRef.current = runLive

  // ── metric visibility ───────────────────────────────────────────
  const toggleMetric = (id: MetricId) => {
    setVisibility((prev) => {
      const on = METRIC_DEFS.filter((m) => prev[m.id]).length
      if (!prev[id] && on >= MAX_METRICS) return prev
      const next = { ...prev, [id]: !prev[id] }
      saveMetricVisibility(next)
      return next
    })
  }

  const applyPreset = (metrics: MetricId[]) => {
    const next = {} as MetricVisibility
    METRIC_DEFS.forEach((m) => {
      next[m.id] = metrics.includes(m.id)
    })
    setVisibility(next)
    saveMetricVisibility(next)
  }

  const resetMetrics = () => {
    const next = {} as MetricVisibility
    METRIC_DEFS.forEach((m) => {
      next[m.id] = DEFAULT_METRICS.includes(m.id)
    })
    setVisibility(next)
    saveMetricVisibility(next)
  }

  // ── effects ─────────────────────────────────────────────────────
  useEffect(() => {
    speedRef.current = speed
    if (modeRef.current === 'sim' && statusRef.current === 'running') startTimer()
  }, [speed, startTimer])

  useEffect(() => {
    return () => {
      clearTimer()
      clearLivePoll()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActiveRef.current) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return

      if (e.key === 'Escape') {
        setExpanded(false)
        setPanelOpen(false)
        setDetailRoll(null)
        setDetailMetric(null)
        setShowHelp(false)
        return
      }

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault()
        setShowHelp((v) => !v)
        return
      }

      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault()
        if (statusRef.current === 'running') pause()
        else resume()
        return
      }

      switch (e.key.toLowerCase()) {
        case 's':
          if (modeRef.current === 'sim') {
            void startSim()
          } else {
            void runLiveRef.current()
          }
          break
        case 'x':
          stop()
          break
        case 'h':
          toggleStopOnHit()
          break
        case 'f':
          void toggleFullscreen()
          break
        default:
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startSim])

  // Alert chime on each new roll (throttled; one shared AudioContext).
  useEffect(() => {
    const latest = state.rolls[0]
    if (!latest) return
    if (soundRef.current.id === latest.id) return
    soundRef.current.id = latest.id
    if (!appSettings.soundAlerts) return
    const now = Date.now()
    if (now - soundRef.current.at < 450) return
    soundRef.current.at = now
    playAlertSound(latest.win ? 'win' : 'loss')
  }, [state.rolls, appSettings.soundAlerts])

  // ── derived ─────────────────────────────────────────────────────
  const cfg = config
  const pnl = fusionTotalPnl(state, cfg)
  const equityTotal = state.balance + state.vault
  const baseline = state.sessionStart || cfg.startBalance
  const pnlPct = baseline > 0 ? (pnl / baseline) * 100 : 0
  const total = state.wins + state.losses
  const winRate = total > 0 ? (state.wins / total) * 100 : 0
  const progress = cfg.maxRounds > 0 ? Math.min(100, (state.round / cfg.maxRounds) * 100) : 0
  const wagerProgress = cfg.wagerTarget > 0 ? Math.min(100, (state.wagered / cfg.wagerTarget) * 100) : 0
  const currency = ((mode === 'live' && liveCurrency) || cfg.currency || 'pol').toUpperCase()

  // ── Session Graph (PnL / Balance / Roll + 20R/50R/100R/ALL + Y AUTO/ZERO) ──
  const equity = state.equity
  const totalRounds = Math.max(0, equity.length - 1)
  const rollByRound = new Map(state.rolls.map((r) => [r.round, r]))
  type GraphPoint = {
    round: number
    value: number
    balance: number
    pnl: number
    roll?: number
    won?: boolean
  }
  const allPoints: GraphPoint[] =
    graphMode === 'roll'
      ? [...state.rolls].reverse().map((r) => ({
          round: r.round,
          value: r.roll,
          balance: r.balance + (r.vault ?? 0),
          pnl: r.balance + (r.vault ?? 0) - baseline,
          roll: r.roll,
          won: r.win,
        }))
      : equity.map((v, i) => {
          const rr = rollByRound.get(i)
          return {
            round: i,
            value: graphMode === 'pnl' ? v - baseline : v,
            balance: v,
            pnl: v - baseline,
            roll: rr?.roll,
            won: rr?.win,
          }
        })
  const rangeLimit = graphRange === 'all' ? allPoints.length : Number(graphRange)
  const gPoints = allPoints.slice(-rangeLimit)
  const gCount = gPoints.length
  const gVals = gPoints.map((p) => p.value)
  const rawMin = gVals.length ? Math.min(...gVals) : 0
  const rawMax = gVals.length ? Math.max(...gVals) : 1
  let yMin: number
  let yMax: number
  if (graphMode === 'roll') {
    yMin = 0
    yMax = 100
  } else {
    yMin = rawMin
    yMax = rawMax
    if (graphY === 'zero') {
      yMin = Math.min(0, yMin)
      yMax = Math.max(0, yMax)
    }
    if (yMax === yMin) {
      yMax += 0.01
      yMin -= 0.01
    } else {
      const pad = (yMax - yMin) * 0.12
      yMin -= pad
      yMax += pad
    }
  }
  const ySpan = yMax - yMin || 1
  const GW = 800
  const GH = 220
  const padL = 68
  const padR = 16
  const padT = 16
  const padB = 26
  const plotW = GW - padL - padR
  const plotH = GH - padT - padB
  const gXAt = (i: number) => (gCount === 1 ? padL + plotW / 2 : padL + (i / (gCount - 1)) * plotW)
  const gYAt = (v: number) => padT + plotH - ((v - yMin) / ySpan) * plotH
  const gCoords = gPoints.map((p, i) => ({ x: gXAt(i), y: gYAt(p.value), p }))
  const points = gCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')
  const lastPoint = gPoints.length ? gPoints[gPoints.length - 1] : null
  const lastValue = lastPoint ? lastPoint.value : 0
  const lineColor =
    graphMode === 'pnl'
      ? lastValue >= 0
        ? 'rgb(var(--dl-dark-success))'
        : 'rgb(var(--dl-dark-danger))'
      : 'rgb(var(--dl-neon-gold))'
  const areaColor =
    graphMode === 'pnl'
      ? lastValue >= 0
        ? 'rgb(var(--dl-dark-success) / 0.12)'
        : 'rgb(var(--dl-dark-danger) / 0.12)'
      : 'rgb(var(--dl-neon-gold) / 0.12)'
  const areaBaseY = graphMode === 'pnl' && yMin <= 0 && yMax >= 0 ? gYAt(0) : padT + plotH
  const areaPoints = gCount
    ? `${gCoords[0].x.toFixed(1)},${areaBaseY.toFixed(1)} ${points} ${gCoords[gCount - 1].x.toFixed(1)},${areaBaseY.toFixed(1)}`
    : ''
  const hasZeroLine = graphMode === 'pnl' && yMin < 0 && yMax > 0
  const zeroLineY = hasZeroLine ? gYAt(0) : 0
  const rollThresholdY = graphMode === 'roll' ? gYAt(Math.max(0, Math.min(100, state.chance))) : 0
  const formatGraphValue = (v: number) => {
    if (graphMode === 'roll') return v.toFixed(2)
    if (graphMode === 'pnl') return `${v > 0 ? '+' : ''}${v.toFixed(4)} ${currency}`
    return `${v.toFixed(4)} ${currency}`
  }
  const latestText = lastPoint ? `Latest: #${lastPoint.round} · ${formatGraphValue(lastPoint.value)}` : 'Latest: —'
  const graphRangeLabel = `${
    graphRange === 'all' ? 'Showing all ' : `Showing last ${graphRange} `
  }rounds (${totalRounds} recorded)`
  const graphSummaryTone =
    graphMode === 'pnl'
      ? lastPoint && lastPoint.pnl >= 0
        ? 'text-dark-success'
        : 'text-dark-danger'
      : 'text-neon-gold'
  const hoverPoint = chartHoverIdx !== null && gCoords[chartHoverIdx] ? gCoords[chartHoverIdx] : null
  let hoverReadout = latestText
  if (hoverPoint) {
    const hp = hoverPoint.p
    const won = graphMode === 'roll' ? hp.won : rollByRound.get(hp.round)?.win
    hoverReadout = `#${hp.round} · ${formatGraphValue(hp.value)}${
      won === undefined ? '' : won ? ' (WON)' : ' (LOSS)'
    }`
  }
  const updateGraphHover = (e: ReactPointerEvent<SVGSVGElement>) => {
    const wrap = chartRef.current
    if (!wrap || gCoords.length === 0) return
    const svgRect = e.currentTarget.getBoundingClientRect()
    const wrapRect = wrap.getBoundingClientRect()
    if (!svgRect.width) return
    const svgX = ((e.clientX - svgRect.left) / svgRect.width) * GW
    let nearest = 0
    let minDist = Infinity
    for (let i = 0; i < gCoords.length; i += 1) {
      const d = Math.abs(svgX - gCoords[i].x)
      if (d < minDist) {
        minDist = d
        nearest = i
      }
    }
    const c = gCoords[nearest]
    setChartHoverIdx(nearest)
    const pxX = svgRect.left - wrapRect.left + (c.x / GW) * svgRect.width
    const pxY = svgRect.top - wrapRect.top + (c.y / GH) * svgRect.height
    setHoverPx({
      x: pxX,
      y: pxY,
      flipX: pxX + 190 > wrapRect.width - 8,
      flipY: pxY - 76 < 8,
    })
  }
  const clearGraphHover = () => {
    setChartHoverIdx(null)
    setHoverPx(null)
  }
  const currentWinStreak = (() => {
    let n = 0
    for (const r of state.rolls) {
      if (r.win) n += 1
      else break
    }
    return n
  })()
  const currencyOptions = Array.from(
    new Set(
      ['trx', 'usdt', 'doge', 'btc', 'eth', 'sol', 'pol', ...parseCurrencyPresets(cfg.currencyPresets), ...Object.keys(liveBalances), currency.toLowerCase()].map((c) =>
        c.toLowerCase(),
      ),
    ),
  )
  const feedRows = state.rolls.slice(0, appSettings.maxFeedRows)
  const sessionTiles: Array<{ key: string; label: string; value: string; tone: string }> = [
    {
      key: 'equity',
      label: 'Balance',
      value: `${fmtMoney(state.balance)} ${currency}`,
      tone: 'text-neon-gold',
    },
    {
      key: 'pnl',
      label: 'Profit',
      value: `${pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))} ${currency}`,
      tone: pnl >= 0 ? 'text-dark-success' : 'text-dark-danger',
    },
    {
      key: 'chance',
      label: 'Chance / Payout',
      value: `${state.chance.toFixed(2)}% · ${(1 / Math.max(0.0001, state.chance / 100)).toFixed(2)}x`,
      tone: 'text-dark-on-surface',
    },
    {
      key: 'wl',
      label: 'Loss / Win Streak',
      value: `${state.consecutiveLosses}L / ${currentWinStreak}W`,
      tone: 'text-dark-on-surface',
    },
    {
      key: 'vault',
      label: 'Vault',
      value: `${fmtMoney(state.vault)} ${currency}`,
      tone: 'text-dark-primary',
    },
    {
      key: 'wagered',
      label: 'Total Wagered',
      value: `${fmtMoney(state.wagered)} ${currency}`,
      tone: 'text-dark-on-surface',
    },
  ]

  const statusLabel =
    status === 'running' ? 'LIVE SIM' :
    status === 'replaying' ? 'LIVE API' :
    status === 'paused' ? 'PAUSED' :
    status === 'finished' ? 'DONE' : 'IDLE'

  const allMetrics: Record<MetricId, { v: string; t: string }> = {
    pnl: { v: `${pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))}`, t: pnl >= 0 ? 'text-dark-success' : 'text-dark-danger' },
    equity: { v: fmtMoney(equityTotal), t: 'text-dark-on-surface' },
    vault: { v: fmtMoney(state.vault), t: state.vault > 0 ? 'text-dark-success' : 'text-dark-on-surface-variant' },
    bet: { v: fmtMoney(state.nextBet), t: 'text-neon-gold' },
    winRate: { v: `${winRate.toFixed(1)}%`, t: winRate >= 50 ? 'text-dark-success' : 'text-dark-tertiary' },
    wl: { v: `${state.wins}/${state.losses}`, t: 'text-dark-on-surface' },
    chance: { v: `${state.chance.toFixed(2)}%`, t: 'text-dark-on-surface' },
    lossMul: { v: `${state.lossMul.toFixed(4)}×`, t: 'text-dark-tertiary' },
    conLoss: {
      v: `${state.consecutiveLosses}/${state.allowedLosses}`,
      t: state.consecutiveLosses > 0 ? 'text-dark-danger' : 'text-dark-on-surface-variant',
    },
    wagered: { v: fmtMoney(state.wagered), t: 'text-dark-on-surface' },
    round: { v: `${state.round}/${cfg.maxRounds}`, t: 'text-dark-on-surface' },
    drawdown: { v: `${state.maxDrawdown.toFixed(1)}%`, t: 'text-dark-danger' },
    peak: { v: fmtMoney(state.peak), t: 'text-dark-on-surface' },
    streak: { v: `${state.maxLossStreak}`, t: 'text-dark-tertiary' },
    start: { v: fmtMoney(baseline), t: 'text-dark-on-surface' },
    wins: { v: `${state.wins}`, t: 'text-dark-success' },
    losses: { v: `${state.losses}`, t: 'text-dark-danger' },
  }

  const visibleMetrics = METRIC_DEFS.filter((m) => visibility[m.id]).slice(0, MAX_METRICS)
  const activeCount = visibleMetrics.length

  // ── per-card full detail (tap/hover a KPI card) ──────────────────
  const currencyTag = ` ${currency}`
  const theoreticalLosses = cfg.autoCalAllowedLoss
    ? allowedLossesFor(state.chance, cfg.riskAlpha)
    : cfg.allowedLosses
  const effectiveBet = Math.max(state.baseBet, cfg.minBet)
  const capitalBase = cfg.enableVault ? state.originalCycleBalance : state.cycleStartBalance
  const payoutNow = 1 / Math.max(0.0001, state.chance / 100)
  const metricDetails: Record<MetricId, { rows: MetricDetailRow[]; note?: string }> = {
    pnl: {
      rows: [
        { label: 'P/L', value: `${pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))}${currencyTag}`, tone: pnl >= 0 ? 'text-dark-success' : 'text-dark-danger' },
        { label: 'P/L %', value: `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%`, tone: pnlPct >= 0 ? 'text-dark-success' : 'text-dark-danger' },
        { label: 'Baseline', value: `${fmtMoney(baseline)}${currencyTag}` },
        { label: 'Balance', value: `${fmtMoney(state.balance)}${currencyTag}` },
        { label: 'Vault', value: `${fmtMoney(state.vault)}${currencyTag}` },
        { label: 'Equity (bal+vault)', value: `${fmtMoney(equityTotal)}${currencyTag}` },
      ],
    },
    equity: {
      rows: [
        { label: 'Equity (bal+vault)', value: `${fmtMoney(equityTotal)}${currencyTag}` },
        { label: 'Balance', value: `${fmtMoney(state.balance)}${currencyTag}` },
        { label: 'Vault', value: `${fmtMoney(state.vault)}${currencyTag}` },
        { label: 'Mode', value: cfg.enableVault ? 'Vault' : 'Compound' },
        { label: 'Cycle start', value: `${fmtMoney(state.cycleStartBalance)}${currencyTag}` },
      ],
    },
    vault: {
      rows: [
        { label: 'Vault', value: `${fmtMoney(state.vault)}${currencyTag}`, tone: state.vault > 0 ? 'text-dark-success' : 'text-dark-on-surface-variant' },
        { label: 'Working balance', value: `${fmtMoney(state.balance)}${currencyTag}` },
        { label: 'Capital base', value: `${fmtMoney(state.originalCycleBalance)}${currencyTag}` },
        { label: 'Vault mode', value: cfg.enableVault ? 'ON' : 'OFF' },
        { label: 'Equity', value: `${fmtMoney(equityTotal)}${currencyTag}` },
      ],
      note: 'โหมด Vault: กำไรที่เกิน capital base จะถูกแยกเข้า vault และไม่ถูกนำไปทบ',
    },
    bet: {
      rows: [
        { label: 'Next bet', value: `${fmtMoney(state.nextBet)}${currencyTag}`, tone: 'text-neon-gold' },
        { label: 'Base bet', value: `${fmtMoney(state.baseBet)}${currencyTag}` },
        { label: 'Min bet', value: `${fmtMoney(cfg.minBet)}${currencyTag}` },
        { label: 'Loss ×', value: `${state.lossMul.toFixed(4)}×`, tone: 'text-dark-tertiary' },
        { label: 'Chance', value: `${state.chance.toFixed(2)}%` },
        { label: 'Payout', value: `${payoutNow.toFixed(2)}×` },
        { label: 'Mode', value: state.mode },
      ],
    },
    winRate: {
      rows: [
        { label: 'Win rate', value: `${winRate.toFixed(2)}%`, tone: winRate >= 50 ? 'text-dark-success' : 'text-dark-tertiary' },
        { label: 'Wins', value: `${state.wins}`, tone: 'text-dark-success' },
        { label: 'Losses', value: `${state.losses}`, tone: 'text-dark-danger' },
        { label: 'Rounds', value: `${total}` },
        { label: 'Max loss streak', value: `${state.maxLossStreak}` },
      ],
    },
    wl: {
      rows: [
        { label: 'Wins', value: `${state.wins}`, tone: 'text-dark-success' },
        { label: 'Losses', value: `${state.losses}`, tone: 'text-dark-danger' },
        { label: 'Total rounds', value: `${total}` },
        { label: 'Win rate', value: `${winRate.toFixed(2)}%` },
        { label: 'Max loss streak', value: `${state.maxLossStreak}` },
      ],
    },
    chance: {
      rows: [
        { label: 'Chance', value: `${state.chance.toFixed(2)}%` },
        { label: 'Win if roll over', value: `${(100 - state.chance).toFixed(2)}` },
        { label: 'Payout', value: `${payoutNow.toFixed(2)}×` },
        { label: 'House edge', value: `${cfg.houseEdge.toFixed(2)}%` },
        { label: 'Allowed losses', value: `${state.allowedLosses}` },
      ],
    },
    lossMul: {
      rows: [
        { label: 'Loss ×', value: `${state.lossMul.toFixed(4)}×`, tone: 'text-dark-tertiary' },
        { label: 'Source', value: cfg.autoCalLossMul ? 'Auto (chance + edge)' : 'Manual' },
        { label: 'Chance', value: `${state.chance.toFixed(2)}%` },
        { label: 'House edge', value: `${cfg.houseEdge.toFixed(2)}%` },
        { label: 'Risk bonus', value: `${cfg.riskBonusPct.toFixed(2)}%` },
        { label: 'Allowed losses', value: `${state.allowedLosses}` },
      ],
    },
    conLoss: {
      rows: [
        {
          label: 'Consecutive losses',
          value: `${state.consecutiveLosses}`,
          tone: state.consecutiveLosses > 0 ? 'text-dark-danger' : 'text-dark-on-surface-variant',
        },
        { label: 'Allowed (money)', value: `${state.allowedLosses}`, tone: 'text-neon-gold' },
        { label: 'Theoretical (prob.)', value: `${theoreticalLosses}` },
        { label: 'Bet used', value: `${fmtMoney(effectiveBet)}${currencyTag}`, tone: 'text-neon-gold' },
        { label: 'Min bet', value: `${fmtMoney(cfg.minBet)}${currencyTag}` },
        { label: 'Loss ×', value: `${state.lossMul.toFixed(4)}×` },
        { label: 'Capital base', value: `${fmtMoney(capitalBase)}${currencyTag}` },
      ],
      note:
        state.allowedLosses < theoreticalLosses
          ? `Bet ที่ใช้จริง ${fmtMoney(effectiveBet)}${currencyTag}/ไม้ → รับ streak ได้จริง ${state.allowedLosses} ครั้ง (ทฤษฎี ${theoreticalLosses} ครั้ง)`
          : 'Allowed losses มาจากความน่าจะเป็น และเงินยังรับได้ครบตามที่คำนวณ',
    },
    wagered: {
      rows: [
        { label: 'Wagered', value: `${fmtMoney(state.wagered)}${currencyTag}` },
        { label: 'Target', value: cfg.wagerTarget > 0 ? `${fmtMoney(cfg.wagerTarget)}${currencyTag}` : '—' },
        { label: 'Progress', value: `${wagerProgress.toFixed(1)}%` },
        { label: 'Rounds', value: `${state.round}` },
        {
          label: 'Avg / round',
          value: state.round > 0 ? `${fmtMoney(state.wagered / state.round)}${currencyTag}` : '—',
        },
      ],
    },
    round: {
      rows: [
        { label: 'Round', value: `${state.round}`, tone: 'text-neon-gold' },
        { label: 'Max rounds', value: `${cfg.maxRounds}` },
        { label: 'Progress', value: `${progress.toFixed(1)}%` },
        { label: 'Status', value: statusLabel },
        ...(state.reason ? [{ label: 'Stop reason', value: state.reason }] : []),
      ],
    },
    drawdown: {
      rows: [
        { label: 'Max drawdown', value: `${state.maxDrawdown.toFixed(2)}%`, tone: 'text-dark-danger' },
        { label: 'Peak', value: `${fmtMoney(state.peak)}${currencyTag}` },
        { label: 'Equity now', value: `${fmtMoney(equityTotal)}${currencyTag}` },
        {
          label: 'Above peak',
          value: `${fmtMoney(Math.max(0, state.peak - equityTotal))}${currencyTag}`,
        },
        { label: 'Baseline', value: `${fmtMoney(baseline)}${currencyTag}` },
      ],
    },
    peak: {
      rows: [
        { label: 'Peak equity', value: `${fmtMoney(state.peak)}${currencyTag}` },
        { label: 'Equity now', value: `${fmtMoney(equityTotal)}${currencyTag}` },
        { label: 'Gap to peak', value: `${fmtMoney(Math.max(0, state.peak - equityTotal))}${currencyTag}` },
        { label: 'Max drawdown', value: `${state.maxDrawdown.toFixed(2)}%` },
      ],
    },
    streak: {
      rows: [
        { label: 'Max loss streak', value: `${state.maxLossStreak}`, tone: 'text-dark-tertiary' },
        { label: 'Current streak', value: `${state.lossStreak}` },
        { label: 'Consecutive (cycle)', value: `${state.consecutiveLosses}` },
        { label: 'Allowed losses', value: `${state.allowedLosses}` },
        { label: 'Losses total', value: `${state.losses}` },
      ],
    },
    start: {
      rows: [
        { label: 'Session start', value: `${fmtMoney(state.sessionStart)}${currencyTag}` },
        { label: 'Cycle start', value: `${fmtMoney(state.cycleStartBalance)}${currencyTag}` },
        { label: 'Original cycle', value: `${fmtMoney(state.originalCycleBalance)}${currencyTag}` },
        { label: 'Balance now', value: `${fmtMoney(state.balance)}${currencyTag}` },
        { label: 'P/L', value: `${pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))}${currencyTag}` },
      ],
    },
    wins: {
      rows: [
        { label: 'Wins', value: `${state.wins}`, tone: 'text-dark-success' },
        { label: 'Rounds', value: `${total}` },
        { label: 'Win rate', value: `${winRate.toFixed(2)}%` },
        { label: 'Max loss streak', value: `${state.maxLossStreak}` },
      ],
    },
    losses: {
      rows: [
        { label: 'Losses', value: `${state.losses}`, tone: 'text-dark-danger' },
        { label: 'Rounds', value: `${total}` },
        { label: 'Win rate', value: `${winRate.toFixed(2)}%` },
        { label: 'Current streak', value: `${state.lossStreak}` },
        { label: 'Max loss streak', value: `${state.maxLossStreak}` },
      ],
    },
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-gutter-md md:px-gutter-lg py-gutter-lg flex flex-col gap-gutter-lg">
      {/* Error / Alert Banner */}
      {(liveError || (mode === 'live' && !apiReady)) && (
        <div
          id="alert-banner"
          role="alert"
          className="rounded-lg bg-dark-danger-container text-dark-on-danger-container border border-dark-danger px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md"
        >
          <div className="flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined" aria-hidden="true">
              error
            </span>
            <span className="font-body text-body-md">
              {liveError ||
                'ไม่พบ backend (/api/health) — LIVE ต้องต่อ FastAPI จึงปิดปุ่มไว้ (SIM ใช้ได้ปกติ)'}
            </span>
          </div>
          <button
            type="button"
            aria-label="Dismiss alert"
            onClick={() => {
              if (liveError) setLiveError(null)
              else setLiveError(null)
            }}
            className="text-dark-on-danger-container hover:opacity-80"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      )}

      {/* Replay notice */}
      {replayNotice && (
        <div className="rounded-lg bg-dark-surface-container-low text-dark-on-primary-container border border-dark-primary px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-neon-gold" aria-hidden="true">
              replay
            </span>
            <span className="font-body text-body-md">{replayNotice}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss replay notice"
            onClick={() => setReplayNotice(null)}
            className="text-dark-on-surface-variant hover:text-neon-gold"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      )}

      {/* Session Control Bar */}
      <section
        aria-label="Session Controls"
        className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-gutter-md items-end">
          {/* Execution Mode */}
          <div className="md:col-span-3 flex flex-col gap-gutter-xs">
            <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Execution Mode</span>
            <div className="grid grid-cols-2 gap-gutter-xs p-gutter-xs rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant">
              {(['sim', 'live'] as const).map((m) => (
                <button
                  key={m}
                  id={m === 'sim' ? 'mode-sim-btn' : 'mode-live-btn'}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => switchMode(m)}
                  disabled={runningLive || status === 'replaying'}
                  className={`px-gutter-sm py-gutter-sm rounded font-body text-label-lg transition-colors duration-state-change disabled:opacity-50 disabled:pointer-events-none ${
                    mode === m
                      ? 'bg-neon-gold text-on-neon-gold'
                      : 'bg-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {m === 'sim' ? 'SIM' : 'LIVE'}
                </button>
              ))}
            </div>
          </div>

          {/* Currency */}
          <div className="md:col-span-2 flex flex-col gap-gutter-xs">
            <label htmlFor="currency-select" className="font-body text-label-sm uppercase text-dark-on-surface-variant">
              Currency
            </label>
            <select
              id="currency-select"
              value={currency.toLowerCase()}
              onChange={(e) => selectLiveCurrency(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface font-mono text-mono-md px-gutter-sm py-gutter-sm focus:border-neon-gold focus:ring-1 focus:ring-neon-gold focus:outline-none"
            >
              {currencyOptions.map((code) => (
                <option key={code} value={code}>
                  {code.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          {/* Rounds */}
          <div className="md:col-span-2 flex flex-col gap-gutter-xs">
            <label htmlFor="rounds-input" className="font-body text-label-sm uppercase text-dark-on-surface-variant">
              Rounds (1–20k)
            </label>
            <input
              id="rounds-input"
              type="number"
              min={1}
              max={20000}
              value={liveRounds}
              onChange={(e) => commitRounds(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface font-mono text-mono-md tabular-nums px-gutter-sm py-gutter-sm focus:border-neon-gold focus:ring-1 focus:ring-neon-gold focus:outline-none"
            />
          </div>

          {/* LIVE API Key */}
          <div className="md:col-span-5 flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <label htmlFor="api-key-input" className="font-body text-label-sm uppercase text-dark-on-surface-variant">
                LIVE API Key (Session Only)
              </label>
              <span className="font-body text-label-sm text-dark-on-surface-variant">Never saved on server</span>
            </div>
            <div className="flex items-center gap-gutter-xs">
              <div className="relative flex-1">
                <input
                  id="api-key-input"
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value)
                    saveLiveApiKey(e.target.value)
                  }}
                  placeholder="Paste Stake API key for LIVE..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface font-mono text-mono-sm px-gutter-sm py-gutter-sm pr-10 focus:border-neon-gold focus:ring-1 focus:ring-neon-gold focus:outline-none placeholder:text-dark-on-surface-variant"
                />
                <button
                  id="toggle-key-vis"
                  type="button"
                  aria-label="Toggle API key visibility"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-dark-on-surface-variant hover:text-neon-gold"
                >
                  <span id="key-vis-icon" className="material-symbols-outlined" aria-hidden="true">
                    {showApiKey ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              <button
                id="check-status-btn"
                type="button"
                onClick={() => void refreshLiveBalance(currency.toLowerCase())}
                disabled={refreshingBalance || runningLive}
                className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant font-body text-label-lg hover:border-neon-gold hover:text-neon-gold transition-colors duration-state-change disabled:opacity-40 disabled:pointer-events-none"
              >
                {refreshingBalance ? 'Checking…' : 'Check'}
              </button>
            </div>
          </div>
        </div>

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-md pt-gutter-sm border-t border-dark-outline-variant">
          <div className="flex flex-wrap items-center gap-gutter-md">
            <label className="inline-flex items-center gap-gutter-sm cursor-pointer">
              <input
                id="stop-on-hit-toggle"
                type="checkbox"
                checked={stopOnHit}
                onChange={toggleStopOnHit}
                className="rounded bg-dark-surface-container-lowest border-dark-outline text-neon-gold focus:ring-neon-gold"
              />
              <span className="font-body text-label-lg text-dark-on-surface">Stop on Hit</span>
            </label>
            <span id="min-bet-hint" className="font-mono text-mono-sm text-dark-on-surface-variant tabular-nums">
              Min Bet: {fmtMoney(cfg.minBet)} {currency}
            </span>
            <span
              id="auto-action-note"
              className="font-body text-label-sm text-dark-primary"
              title="Automation status (configure on the Automation tab)"
            >
              Automation: {autoOn ? 'Active' : 'Idle'}
            </span>
            {mode === 'sim' && (
              <>
                <div
                  role="group"
                  aria-label="Simulation speed"
                  className="inline-flex items-center p-gutter-xs rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant gap-gutter-xs"
                >
                  <span className="font-body text-label-sm text-dark-on-surface-variant px-1">Speed</span>
                  {[1, 2, 5, 10].map((sVal) => (
                    <button
                      key={sVal}
                      type="button"
                      onClick={() => setSpeed(sVal)}
                      aria-pressed={speed === sVal}
                      className={`px-gutter-sm py-gutter-xs rounded font-mono text-mono-sm transition-colors duration-state-change ${
                        speed === sVal
                          ? 'bg-neon-gold text-on-neon-gold'
                          : 'bg-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
                      }`}
                    >
                      {sVal}x
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={status === 'running' ? pause : resume}
                  disabled={status !== 'running' && status !== 'paused'}
                  className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-lg bg-dark-surface-container-low border border-dark-outline-variant font-body text-label-sm text-dark-on-surface-variant hover:border-neon-gold hover:text-neon-gold disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {status === 'running' ? 'pause' : 'play_arrow'}
                  </span>
                  <span>{status === 'running' ? 'Pause' : 'Resume'}</span>
                </button>
              </>
            )}
            {mode === 'live' && (
              <button
                type="button"
                onClick={() => void refreshLiveBalance()}
                disabled={refreshingBalance || runningLive}
                title="Refresh real balance from API"
                className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-lg bg-dark-surface-container-low border border-dark-outline-variant font-body text-label-sm text-dark-on-surface-variant hover:border-neon-gold hover:text-neon-gold disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  refresh
                </span>
                <span>{refreshingBalance ? 'Syncing…' : 'Refresh'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-gutter-sm">
            <button
              id="stop-btn"
              type="button"
              onClick={stop}
              disabled={status === 'stopped' || status === 'finished'}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded-lg bg-dark-danger-container text-dark-on-danger-container border border-dark-danger font-body text-label-lg disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                stop_circle
              </span>
              <span id="stop-btn-label">Stop</span>
            </button>
            <button
              id="start-btn"
              type="button"
              onClick={() => {
                if (mode === 'live') void runLive()
                else void startSim()
              }}
              disabled={runningLive || status === 'replaying' || (mode === 'live' && (!apiReady || !apiKey.trim()))}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-sm rounded-lg bg-neon-gold text-on-neon-gold font-body text-label-lg uppercase tracking-wider shadow-lg hover:bg-dark-secondary-container active:scale-95 transition-transform duration-state-change disabled:opacity-40 disabled:pointer-events-none"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {mode === 'live' && runningLive ? 'hourglass_top' : status === 'running' ? 'sync' : 'play_arrow'}
              </span>
              <span id="start-btn-label">
                {mode === 'live'
                  ? runningLive
                    ? 'Placing…'
                    : 'Run LIVE'
                  : status === 'running'
                    ? 'Restart Bot'
                    : 'Start Bot'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Side-by-Side: Current Session & Session Graph */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch">
        {/* Current Session */}
        <section
          aria-label="Current Session"
          className="lg:col-span-5 rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <h2 className="font-body text-title-lg text-dark-on-surface">Current Session</h2>
              <span
                id="session-state-pill"
                className="px-gutter-sm py-gutter-xs rounded-full bg-dark-surface-container-low border border-dark-outline-variant font-mono text-mono-sm text-dark-tertiary uppercase"
              >
                {state.mode}
              </span>
            </div>
            <div className="flex items-center gap-gutter-xs">
              <button
                type="button"
                onClick={() => setPanelOpen(true)}
                aria-label="Configure visible metrics"
                title="Display metrics"
                className="inline-flex items-center justify-center w-8 h-8 rounded bg-dark-surface-container-high text-dark-on-surface-variant border border-dark-outline-variant hover:border-neon-gold hover:text-neon-gold transition-colors duration-state-change"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  tune
                </span>
              </button>
              <button
                id="reset-session-btn"
                type="button"
                onClick={resetSession}
                className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant font-body text-label-sm hover:border-neon-gold hover:text-neon-gold transition-colors duration-state-change"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  restart_alt
                </span>
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-gutter-sm flex-1">
            {sessionTiles.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setDetailMetric(t.key as MetricId)}
                title={`${t.label} — ดูรายละเอียด`}
                className="rounded-lg bg-dark-surface-container-low border border-dark-outline-variant p-gutter-md flex flex-col justify-center items-start gap-gutter-xs text-left hover:border-neon-gold/60 transition-colors duration-state-change min-w-0"
              >
                <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">{t.label}</span>
                <span className={`font-mono text-mono-md tabular-nums truncate max-w-full ${t.tone}`}>{t.value}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Session Graph */}
        <section
          aria-label="Performance Graph"
          className={`${
            expanded ? 'fixed inset-0 z-[60] bg-dark-surface p-gutter-md md:p-gutter-lg overflow-y-auto' : 'lg:col-span-7'
          } rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-md`}
        >
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <h2 className="font-body text-title-lg text-dark-on-surface">Session Graph</h2>
              <span
                id="graph-summary-pill"
                className={`px-gutter-sm py-gutter-xs rounded-full bg-dark-surface-container-low border border-dark-outline-variant font-mono text-mono-sm tabular-nums ${graphSummaryTone}`}
              >
                {lastPoint ? formatGraphValue(lastPoint.value) : '—'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-gutter-xs">
              <div
                role="group"
                aria-label="Graph Metric View"
                className="inline-flex items-center p-gutter-xs rounded-lg bg-dark-surface-container-low border border-dark-outline-variant gap-gutter-xs"
              >
                {(
                  [
                    ['pnl', 'PnL'],
                    ['balance', 'Balance'],
                    ['roll', 'Roll'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={graphMode === m}
                    onClick={() => {
                      setGraphMode(m)
                      clearGraphHover()
                    }}
                    className={`px-gutter-sm py-gutter-xs rounded font-body text-label-sm uppercase transition-colors duration-state-change ${
                      graphMode === m
                        ? 'bg-neon-gold text-on-neon-gold'
                        : 'bg-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div
                role="group"
                aria-label="Graph Round Scale"
                className="inline-flex items-center p-gutter-xs rounded-lg bg-dark-surface-container-low border border-dark-outline-variant gap-gutter-xs"
              >
                {(
                  [
                    ['20', '20R'],
                    ['50', '50R'],
                    ['100', '100R'],
                    ['all', 'ALL'],
                  ] as const
                ).map(([rg, label]) => (
                  <button
                    key={rg}
                    type="button"
                    aria-pressed={graphRange === rg}
                    onClick={() => {
                      setGraphRange(rg)
                      clearGraphHover()
                    }}
                    className={`px-gutter-sm py-gutter-xs rounded font-mono text-mono-sm transition-colors duration-state-change ${
                      graphRange === rg
                        ? 'bg-dark-primary-container text-dark-on-primary-container'
                        : 'bg-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                id="graph-yscale-btn"
                type="button"
                onClick={() => {
                  setGraphY((v) => (v === 'auto' ? 'zero' : 'auto'))
                  clearGraphHover()
                }}
                className="px-gutter-sm py-gutter-xs rounded-lg bg-dark-surface-container-low border border-dark-outline-variant text-dark-on-surface-variant hover:border-neon-gold hover:text-neon-gold font-mono text-mono-sm transition-colors duration-state-change"
              >
                {graphY === 'zero' ? 'Y: ZERO' : 'Y: AUTO'}
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={expanded ? 'Exit fullscreen' : 'Fullscreen chart'}
                title={expanded ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)'}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant text-dark-on-surface-variant hover:border-neon-gold hover:text-neon-gold transition-colors duration-state-change"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {expanded ? 'close_fullscreen' : 'open_in_full'}
                </span>
              </button>
            </div>
          </div>

          <div
            id="graph-canvas-wrap"
            ref={chartRef}
            className="relative w-full rounded-lg bg-dark-surface-container-low border border-dark-outline-variant p-gutter-md"
          >
            <svg
              id="session-graph-svg"
              viewBox="0 0 800 220"
              className="w-full h-48 overflow-visible cursor-crosshair"
              role="img"
              aria-label="Session telemetry chart"
              onPointerMove={updateGraphHover}
              onPointerDown={updateGraphHover}
              onPointerLeave={clearGraphHover}
            >
              {[0, 1, 2, 3].map((g) => {
                const v = yMin + ((yMax - yMin) * g) / 3
                const y = gYAt(v)
                const lbl = graphMode === 'roll' ? v.toFixed(0) : v.toFixed(3)
                return (
                  <g key={`grid-${g}`}>
                    <line x1={padL} y1={y} x2={GW - padR} y2={y} stroke="rgb(var(--dl-dark-outline-variant))" strokeWidth="1" />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="rgb(var(--dl-dark-on-surface-variant))"
                      fontFamily="var(--dl-font-mono, 'Spline Sans Mono'), monospace"
                      fontSize="11"
                    >
                      {lbl}
                    </text>
                  </g>
                )
              })}
              {hasZeroLine && (
                <line
                  x1={padL}
                  y1={zeroLineY}
                  x2={GW - padR}
                  y2={zeroLineY}
                  stroke="rgb(var(--dl-dark-outline))"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
              )}
              {graphMode === 'roll' && (
                <line
                  x1={padL}
                  y1={rollThresholdY}
                  x2={GW - padR}
                  y2={rollThresholdY}
                  stroke="rgb(var(--dl-neon-gold))"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
              )}
              {gCount > 0 && (
                <>
                  {gCount > 1 && <polygon points={areaPoints} fill={areaColor} />}
                  {gCount > 1 && (
                    <polyline
                      points={points}
                      fill="none"
                      stroke={lineColor}
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}
                  {gCoords.map((c, idx) => {
                    const dotColor = c.p.won
                      ? 'rgb(var(--dl-dark-success))'
                      : graphMode === 'roll'
                        ? 'rgb(var(--dl-dark-danger))'
                        : lineColor
                    const rSize = idx === gCoords.length - 1 || c.p.won ? '3.5' : '2.2'
                    return (
                      <circle
                        key={`dot-${c.p.round}-${idx}`}
                        cx={c.x.toFixed(1)}
                        cy={c.y.toFixed(1)}
                        r={rSize}
                        fill={dotColor}
                      />
                    )
                  })}
                  <text
                    x={padL}
                    y={GH - 4}
                    textAnchor="start"
                    fill="rgb(var(--dl-dark-on-surface-variant))"
                    fontFamily="var(--dl-font-mono, 'Spline Sans Mono'), monospace"
                    fontSize="11"
                  >
                    #{gPoints[0].round}
                  </text>
                  <text
                    x={GW - padR}
                    y={GH - 4}
                    textAnchor="end"
                    fill="rgb(var(--dl-dark-on-surface-variant))"
                    fontFamily="var(--dl-font-mono, 'Spline Sans Mono'), monospace"
                    fontSize="11"
                  >
                    #{gPoints[gCount - 1].round}
                  </text>
                </>
              )}
              {hoverPoint && (
                <>
                  <line
                    x1={hoverPoint.x}
                    y1={padT}
                    x2={hoverPoint.x}
                    y2={padT + plotH}
                    stroke="rgb(var(--dl-dark-outline))"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={hoverPoint.x}
                    cy={hoverPoint.y}
                    r="5"
                    fill="rgb(var(--dl-neon-gold))"
                    stroke="rgb(var(--dl-dark-background))"
                    strokeWidth="2"
                  />
                </>
              )}
            </svg>

            {hoverPoint && hoverPx && (
              <div
                id="graph-tooltip"
                className="pointer-events-none absolute z-20 px-gutter-md py-gutter-sm rounded-md bg-dark-surface-container-highest border border-dark-outline-variant shadow-lg flex flex-col gap-gutter-xs whitespace-nowrap"
                style={{
                  left: hoverPx.x,
                  top: hoverPx.y,
                  transform: `translate(${hoverPx.flipX ? 'calc(-100% - 12px)' : '12px'}, ${
                    hoverPx.flipY ? '12px' : 'calc(-100% - 10px)'
                  })`,
                }}
              >
                <span
                  id="graph-tt-balance"
                  className={`font-mono text-mono-lg tabular-nums leading-none ${
                    hoverPoint.p.pnl >= 0 ? 'text-dark-success' : 'text-dark-danger'
                  }`}
                >
                  {hoverPoint.p.balance.toFixed(4)} {currency}
                </span>
                <span
                  id="graph-tt-roll"
                  className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant leading-none"
                >
                  Roll: {hoverPoint.p.roll !== undefined ? hoverPoint.p.roll.toFixed(2) : '—'} · #{hoverPoint.p.round}
                </span>
              </div>
            )}

            {gCount === 0 && (
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 grid place-items-center px-gutter-md pointer-events-none">
                <span className="font-body text-body-md text-dark-on-surface-variant text-center max-w-[46ch]">
                  {graphMode === 'roll'
                    ? 'ยังไม่มี roll — กด Start Bot แล้วกราฟ Roll จะขึ้นที่นี่'
                    : mode === 'live'
                      ? 'ตั้งค่า API key แล้วกด Check / Run LIVE'
                      : 'กด Start Bot เพื่อเริ่มจำลอง Fusion Bot'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-dark-outline-variant mt-gutter-xs">
              <span id="graph-range-label" className="font-mono text-mono-sm text-dark-on-surface-variant tabular-nums">
                {graphRangeLabel}
              </span>
              <span id="graph-hover-readout" className="font-mono text-mono-sm text-neon-gold tabular-nums">
                {hoverReadout}
              </span>
            </div>
          </div>

          {expanded && (
            <div className="flex flex-col gap-gutter-md shrink-0">
              {visibleMetrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
                  {visibleMetrics.map((m) => {
                    const d = allMetrics[m.id]
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setDetailMetric(m.id)}
                        className="min-w-0 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-neon-gold/60 px-gutter-md py-gutter-sm text-left transition-colors"
                      >
                        <div className="font-body text-label-sm uppercase text-dark-on-surface-variant truncate">
                          {m.label}
                        </div>
                        <div className={`font-mono text-mono-md truncate ${d.t}`}>{d.v}</div>
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="min-h-0 overflow-y-auto rounded-lg border border-dark-outline-variant">
                <table className="w-full text-mono-sm font-mono border-collapse">
                  <thead className="sticky top-0 bg-dark-surface-container-high border-b border-dark-outline-variant text-dark-on-surface-variant">
                    <tr>
                      <th className="text-left px-gutter-md py-gutter-sm">#</th>
                      <th className="text-left px-gutter-md py-gutter-sm">Outcome</th>
                      <th className="text-right px-gutter-md py-gutter-sm">Roll</th>
                      <th className="text-right px-gutter-md py-gutter-sm">Chance</th>
                      <th className="text-right px-gutter-md py-gutter-sm">Bet</th>
                      <th className="text-right px-gutter-md py-gutter-sm">Mult</th>
                      <th className="text-right px-gutter-md py-gutter-sm">PnL</th>
                      <th className="text-right px-gutter-md py-gutter-sm">Balance</th>
                      <th className="text-right px-gutter-md py-gutter-sm hidden sm:table-cell">Con</th>
                      <th className="text-right px-gutter-md py-gutter-sm hidden sm:table-cell">Mode</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-dark-outline-variant">
                    {state.rolls.length === 0 && (
                      <tr>
                        <td
                          colSpan={10}
                          className="px-gutter-md py-gutter-lg text-center text-dark-on-surface-variant font-body"
                        >
                          ยังไม่มี roll
                        </td>
                      </tr>
                    )}
                    {state.rolls.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => setDetailRoll(r)}
                        className="cursor-pointer hover:bg-dark-surface-container-high/60 transition-colors"
                        title={`#${r.round} · ${r.win ? 'WON' : 'LOST'} · คลิกดู BET INFORMATION`}
                      >
                        <td className="px-gutter-md py-gutter-sm text-dark-on-surface-variant">#{r.round}</td>
                        <td className="px-gutter-md py-gutter-sm">
                          <span
                            className={`px-gutter-sm py-gutter-xs rounded-full font-body text-label-sm ${
                              r.win
                                ? 'bg-dark-success-container text-dark-on-success-container'
                                : 'bg-dark-danger-container text-dark-on-danger-container'
                            }`}
                          >
                            {r.win ? 'WON' : 'LOST'}
                          </span>
                        </td>
                        <td
                          className={`px-gutter-md py-gutter-sm text-right ${
                            r.win ? 'text-neon-gold' : 'text-dark-on-surface'
                          }`}
                        >
                          {r.roll.toFixed(2)}
                        </td>
                        <td className="px-gutter-md py-gutter-sm text-right text-dark-on-surface-variant">
                          {r.chance.toFixed(2)}%
                        </td>
                        <td className="px-gutter-md py-gutter-sm text-right text-neon-gold">{fmtMoney(r.bet)}</td>
                        <td className="px-gutter-md py-gutter-sm text-right">{r.payout.toFixed(2)}x</td>
                        <td
                          className={`px-gutter-md py-gutter-sm text-right ${
                            r.pnl >= 0 ? 'text-dark-success' : 'text-dark-danger'
                          }`}
                        >
                          {r.pnl >= 0 ? '+' : ''}
                          {fmtMoney(r.pnl)}
                        </td>
                        <td className="px-gutter-md py-gutter-sm text-right text-dark-on-surface">
                          {fmtMoney(r.balance)}
                        </td>
                        <td className="px-gutter-md py-gutter-sm text-right text-dark-on-surface-variant hidden sm:table-cell">
                          {r.conLoss ?? '—'}
                        </td>
                        <td
                          className={`px-gutter-md py-gutter-sm text-right hidden sm:table-cell ${
                            r.mode === 'WAGER' ? 'text-dark-primary' : 'text-dark-tertiary'
                          }`}
                        >
                          {r.mode}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Live Dice Rolls Feed */}
      <section
        aria-label="Live Rolls Feed"
        className="rounded-xl bg-dark-surface-container border border-dark-outline-variant overflow-hidden flex flex-col"
      >
        <div className="px-gutter-lg py-gutter-md border-b border-dark-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <h2 className="font-body text-title-lg text-dark-on-surface">Live Rolls Feed</h2>
            <span
              id="feed-count-badge"
              className="px-gutter-sm py-gutter-xs rounded-full bg-dark-surface-container-highest font-mono text-mono-sm text-dark-on-surface-variant tabular-nums"
            >
              {feedRows.length} rolls
            </span>
          </div>
          <span className="font-body text-label-sm text-dark-on-surface-variant">Range: 0.00 – 99.99</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-dark-outline-variant bg-dark-surface-container-low text-dark-on-surface-variant">
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Round</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Roll</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Outcome</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Mode</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Bet</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Mult</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">PnL</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Balance</th>
              </tr>
            </thead>
            <tbody
              id="rolls-tbody"
              className="divide-y divide-dark-outline-variant font-mono text-mono-sm tabular-nums"
            >
              {feedRows.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-gutter-md py-gutter-lg text-center font-body text-body-md text-dark-on-surface-variant"
                  >
                    ยังไม่มี roll — กด Start Bot เพื่อเริ่ม
                  </td>
                </tr>
              )}
              {feedRows.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => setDetailRoll(r)}
                  className="cursor-pointer hover:bg-dark-surface-container-high/50 transition-colors"
                  title={`#${r.round} · ${r.win ? 'WON' : 'LOST'} · คลิกดู BET INFORMATION`}
                >
                  <td className="px-gutter-md py-gutter-sm text-dark-on-surface-variant">#{r.round}</td>
                  <td
                    className={`px-gutter-md py-gutter-sm ${
                      r.win ? 'text-neon-gold' : 'text-dark-on-surface'
                    }`}
                  >
                    {r.roll.toFixed(2)}
                  </td>
                  <td className="px-gutter-md py-gutter-sm">
                    <span
                      className={`px-gutter-sm py-gutter-xs rounded-full font-body text-label-sm ${
                        r.win
                          ? 'bg-dark-success-container text-dark-on-success-container'
                          : 'bg-dark-danger-container text-dark-on-danger-container'
                      }`}
                    >
                      {r.win ? 'WON' : 'LOST'}
                    </span>
                  </td>
                  <td
                    className={`px-gutter-md py-gutter-sm ${
                      r.mode === 'WAGER' ? 'text-dark-primary' : 'text-dark-tertiary'
                    }`}
                  >
                    {r.mode}
                  </td>
                  <td className="px-gutter-md py-gutter-sm text-right">{fmtMoney(r.bet)}</td>
                  <td className="px-gutter-md py-gutter-sm text-right">{r.payout.toFixed(2)}x</td>
                  <td
                    className={`px-gutter-md py-gutter-sm text-right ${
                      r.pnl >= 0 ? 'text-dark-success' : 'text-dark-danger'
                    }`}
                  >
                    {r.pnl >= 0 ? '+' : ''}
                    {fmtMoney(r.pnl)}
                  </td>
                  <td className="px-gutter-md py-gutter-sm text-right">{fmtMoney(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Metrics slide panel */}
      {panelOpen && (
        <>
          <div className="fixed inset-0 bg-dark-scrim/70 backdrop-blur-sm z-40" onClick={() => setPanelOpen(false)} />
          <div className="fixed inset-y-0 right-0 w-72 bg-dark-surface-container border-l border-dark-outline-variant z-50 flex flex-col p-gutter-lg shadow-2xl gap-gutter-md">
            <div className="flex items-center justify-between shrink-0">
              <span className="font-body text-title-md text-dark-on-surface">Display Metrics</span>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                aria-label="Close display panel"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="shrink-0 flex flex-col gap-gutter-xs">
              <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Presets</span>
              <div className="grid grid-cols-2 gap-gutter-xs">
                {METRIC_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.metrics)}
                    className="bg-dark-surface-container-low hover:border-neon-gold hover:text-neon-gold border border-dark-outline-variant rounded-lg px-gutter-sm py-gutter-sm font-body text-label-sm text-dark-on-surface flex items-center gap-gutter-xs transition-colors"
                  >
                    <span>{p.icon}</span>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="font-body text-label-sm text-dark-on-surface-variant shrink-0">
              {activeCount}/{MAX_METRICS} แสดงอยู่ · สูงสุด {MAX_METRICS} ค่า
            </div>

            <div className="flex-1 overflow-y-auto flex flex-col gap-gutter-xs pr-1">
              {METRIC_DEFS.map((m) => {
                const on = visibility[m.id]
                const atCap = !on && activeCount >= MAX_METRICS
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMetric(m.id)}
                    disabled={atCap}
                    className={`w-full text-left px-gutter-sm py-gutter-sm rounded-lg font-body text-label-lg transition-colors flex items-center justify-between ${
                      atCap
                        ? 'text-dark-on-surface-variant opacity-40 cursor-not-allowed'
                        : on
                          ? 'bg-neon-gold/15 text-neon-gold'
                          : 'text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high/60'
                    }`}
                  >
                    <span className="flex items-center gap-gutter-sm">
                      <span>{m.icon}</span>
                      {m.label}
                    </span>
                    <span className={`w-2 h-2 rounded-full ${on ? 'bg-neon-gold' : 'bg-dark-outline-variant'}`} />
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={resetMetrics}
              className="w-full py-gutter-sm rounded-lg border border-dark-outline-variant bg-dark-surface-container-low font-body text-label-sm text-dark-on-surface-variant hover:border-neon-gold hover:text-neon-gold transition-colors shrink-0"
            >
              Reset to default
            </button>
          </div>
        </>
      )}

      {/* Keyboard shortcuts help (?) */}
      {showHelp && (
        <div
          className="fixed inset-0 z-[70] bg-dark-scrim/80 backdrop-blur-sm grid place-items-center p-gutter-md"
          onClick={() => setShowHelp(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
        >
          <div
            className="w-full max-w-sm rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg shadow-2xl flex flex-col gap-gutter-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
                  Monitor
                </span>
                <span className="font-headline text-headline-md text-neon-gold leading-none">Keyboard shortcuts</span>
              </div>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                aria-label="Close shortcuts"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            <div className="flex flex-col gap-gutter-sm">
              {(
                [
                  ['Space', 'Pause / Resume (SIM)'],
                  ['S', 'Start SIM / Run LIVE'],
                  ['X', 'Stop'],
                  ['H', 'Toggle Stop on Hit'],
                  ['F', 'Fullscreen chart'],
                  ['?', 'Open / close this help'],
                  ['Esc', 'Close modal / exit fullscreen'],
                ] as const
              ).map(([key, desc]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-gutter-md bg-dark-surface-container-low border border-dark-outline-variant rounded-lg px-gutter-md py-gutter-sm"
                >
                  <span className="font-body text-body-md text-dark-on-surface">{desc}</span>
                  <kbd className="font-mono text-mono-sm px-gutter-sm py-gutter-xs rounded bg-dark-surface-container-high border border-dark-outline-variant text-neon-gold">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {detailRoll && <RollDetailCard roll={detailRoll} currency={currency} onClose={() => setDetailRoll(null)} />}

      {detailMetric && (
        <MetricDetailSheet
          title={METRIC_DEFS.find((m) => m.id === detailMetric)?.label ?? detailMetric}
          icon={METRIC_DEFS.find((m) => m.id === detailMetric)?.icon}
          rows={metricDetails[detailMetric].rows}
          note={metricDetails[detailMetric].note}
          onClose={() => setDetailMetric(null)}
        />
      )}
    </div>
  )
}

export default FusionMonitor
