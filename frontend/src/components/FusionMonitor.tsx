import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type FusionConfig,
  type FusionRoll,
  type FusionState,
  FUSION_SYNC_EVENT,
  createFusionState,
  fmtMoney,
  fusionTotalPnl,
  loadFusionConfig,
  stepFusion,
  syncFusionConfigFromEnv,
} from '../lib/fusion'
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
  betId?: string
  nonce?: number
}

type LiveStatus = {
  connected?: boolean
  balance?: number
  latency?: number
  error?: string
} | null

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

  let peak = start
  rolls.forEach((r) => {
    if (r.won) s.wins += 1
    else s.losses += 1
    s.wagered += r.bet
    const eq = r.balance + (r.vault ?? 0)
    peak = Math.max(peak, eq)
    const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0
    s.maxDrawdown = Math.max(s.maxDrawdown, dd)
  })
  s.peak = peak

  const mapped: FusionRoll[] = rolls.map((r) => ({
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
    betId: r.betId || undefined,
    nonce: r.nonce || undefined,
  }))
  s.lastRoll = mapped.length ? mapped[mapped.length - 1] : null
  s.rolls = [...mapped].reverse().slice(0, 60)
  return s
}

/** Click-through detail for a single round (SIM or LIVE). */
const RollDetailCard = ({
  roll,
  currency,
  onClose,
}: {
  roll: FusionRoll
  currency: string
  onClose: () => void
}) => {
  const target = 100 - roll.chance
  const gross = roll.win ? roll.bet * (roll.payout > 0 ? roll.payout : 1) : 0
  const cells: Array<{ label: string; value: string; tone?: string }> = [
    { label: 'Roll', value: roll.roll.toFixed(2), tone: roll.win ? 'text-green-400' : 'text-red-400' },
    { label: 'Chance', value: `${roll.chance.toFixed(2)}%` },
    { label: 'Target', value: `over ${target.toFixed(2)}` },
    { label: 'Bet', value: `${fmtMoney(roll.bet)} ${currency}`, tone: 'text-cyan-300' },
    {
      label: 'Payout',
      value: roll.win ? `${roll.payout.toFixed(4)}× = ${fmtMoney(gross)}` : '—',
      tone: roll.win ? 'text-green-400' : 'text-gray-500',
    },
    {
      label: 'P/L',
      value: `${roll.pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(roll.pnl))} ${currency}`,
      tone: roll.pnl >= 0 ? 'text-green-400' : 'text-red-400',
    },
    { label: 'Balance', value: `${fmtMoney(roll.balance)} ${currency}` },
    { label: 'Equity', value: `${fmtMoney(roll.balance + roll.vault)} ${currency}` },
  ]

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm grid place-items-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Bet #${roll.round}`}
    >
      <div
        className="w-full max-w-sm bg-gray-950 border border-gray-800 rounded-2xl p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-gray-500">Bet information</div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="font-mono text-lg font-bold text-white">#{roll.round}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-gray-700 text-gray-400">
                {roll.mode}
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                  roll.win ? 'bg-green-500/15 text-green-400' : 'bg-red-500/15 text-red-400'
                }`}
              >
                {roll.win ? 'WIN' : 'LOSS'}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-white p-1 -mt-1 -mr-1"
            title="Close (Esc)"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {cells.map((c) => (
            <div key={c.label} className="bg-gray-900/60 border border-gray-800 rounded-lg px-2 py-1.5">
              <div className="text-[9px] uppercase tracking-wider text-gray-500">{c.label}</div>
              <div className={`font-mono text-[11px] font-bold truncate ${c.tone ?? 'text-gray-200'}`}>
                {c.value}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-2 rounded-lg border border-gray-800 bg-gray-900/40 px-2 py-1.5">
          {roll.betId ? (
            <>
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-gray-500">Stake bet id</span>
                <span className="font-mono text-gray-300 break-all text-right">{roll.betId}</span>
              </div>
              {roll.nonce !== undefined && (
                <div className="flex items-center justify-between gap-2 text-[10px] mt-0.5">
                  <span className="text-gray-500">Nonce</span>
                  <span className="font-mono text-gray-300">{roll.nonce}</span>
                </div>
              )}
            </>
          ) : (
            <div className="text-[10px] text-gray-600">
              ไม่มี bet id — รอบจำลอง (SIM) หรือ API ไม่ได้ส่งมา
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const FusionMonitor = () => {
  const [config, setConfig] = useState<FusionConfig>(() => loadFusionConfig())
  const [status, setStatus] = useState<Status>('stopped')
  const [state, setState] = useState<FusionState>(() => createFusionState(loadFusionConfig()))
  const [speed, setSpeed] = useState(2)
  const [mode, setMode] = useState<RunMode>('sim')
  const [stopOnHit, setStopOnHit] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [detailRoll, setDetailRoll] = useState<FusionRoll | null>(null)
  const [visibility, setVisibility] = useState<MetricVisibility>(() => loadMetricVisibility())

  // Live API state — the key lives in memory only, never in storage.
  const apiReady = useApiReady()
  const [apiKey, setApiKey] = useState('')
  const [liveStatus, setLiveStatus] = useState<LiveStatus>(null)
  const [checking, setChecking] = useState(false)
  const [runningLive, setRunningLive] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [liveCurrency, setLiveCurrency] = useState<string | null>(null)
  const [liveRounds, setLiveRounds] = useState(() => config.maxRounds || 10)

  const timerRef = useRef<ReturnType<typeof setInterval> | number | null>(null)
  const chartRef = useRef<HTMLDivElement | null>(null)
  const simRef = useRef<FusionState>(createFusionState(config))
  const configRef = useRef<FusionConfig>(config)
  const statusRef = useRef<Status>('stopped')
  const speedRef = useRef(speed)
  const stopOnHitRef = useRef(false)
  const modeRef = useRef<RunMode>('sim')
  const replayRef = useRef<{ cfg: FusionConfig; meta: LiveMeta; rolls: LiveRoll[]; i: number } | null>(null)
  const liveJobIdRef = useRef<string | null>(null)
  const livePollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const liveRollsRef = useRef<LiveRoll[]>([])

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
      setLiveRounds(fresh.maxRounds || 10)
      simRef.current = createFusionState(fresh)
      publish()
    }
    void syncFusionConfigFromEnv().then((source) => {
      if (source) apply()
    })
    window.addEventListener(FUSION_SYNC_EVENT, apply)
    return () => window.removeEventListener(FUSION_SYNC_EVENT, apply)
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
    const reason = stepFusion(s, cfg)
    if (reason) {
      finish(reason)
      return
    }
    if (stopOnHitRef.current && s.lastRoll?.win) finish('stop on hit')
    
    // Record the bet in history for SIM mode
    if (modeRef.current === 'sim' && s.lastRoll) {
      const betRecord = {
        id: `sim-${s.lastRoll.id}`,
        timestamp: new Date().toISOString().replace("+00:00", "Z"),
        mode: "SIM",
        balance: s.lastRoll.balance,
        bet: s.lastRoll.bet,
        chance: s.lastRoll.chance,
        multiplier: s.lastRoll.payout,
        round: s.lastRoll.round,
        won: s.lastRoll.win,
        pnl: s.lastRoll.pnl,
        vault: s.lastRoll.vault,
        note: `Round ${s.lastRoll.round} in ${s.lastRoll.mode} mode`,
        sessionId: cfg.sessionId,
        sessionStart: cfg.sessionStart,
        lastActive: new Date().toISOString().replace("+00:00", "Z")
      };
      
      // Send bet record to backend for storage
      fetch('/api/fusion/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(betRecord)
      }).catch(error => {
        console.error('Failed to save bet record to history:', error);
      });
    }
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
      console.log('[FusionMonitor] Starting SIM...')
      // Re-read the SSOT file so SIM always runs the values saved in fusion.env.
      const source = await syncFusionConfigFromEnv(true)
      const fresh = source?.config ?? loadFusionConfig()
      configRef.current = fresh
      setConfig(fresh)
      setLiveRounds(fresh.maxRounds || 10)
      replayRef.current = null
      simRef.current = createFusionState(fresh)
      statusRef.current = 'running'
      setStatus('running')
      publish()
      startTimer()
      console.log('[FusionMonitor] SIM started successfully')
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
      void postJson(`/api/fusion/live/stop/${jobId}`, {}).catch(() => {})
      simRef.current.reason = 'stopping...'
      publish()
      return
    }
    statusRef.current = 'finished'
    setStatus('finished')
    simRef.current.reason = 'manual stop'
    publish()
  }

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

  const checkLive = async () => {
    if (!apiReady) {
      setLiveStatus({
        error:
          'เว็บนี้ไม่มี backend (/api/health) — เปิดผ่าน https://54-206-224-8.sslip.io ' +
          'หรือรัน launcher ในเครื่องแล้วเข้า http://localhost:3000',
      })
      return
    }
    if (!apiKey.trim()) {
      setLiveStatus({ error: 'Enter your Stake API key' })
      return
    }
    const cfg = configRef.current
    setChecking(true)
    setLiveStatus(null)
    try {
      const data = await postJson('/api/fusion/live/status', {
        apiKey,
        currency: cfg.currency ?? 'pol',
        baseUrl: cfg.baseUrl ?? 'https://stake.bz',
      })
      if (data.ok) {
        setLiveStatus({ connected: true, balance: data.balance, latency: data.latency })
      } else {
        setLiveStatus({ error: data.error })
      }
    } catch (e) {
      setLiveStatus({ error: e instanceof Error ? e.message : 'Connection failed' })
    } finally {
      setChecking(false)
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
              currentMode: data.currentMode ?? (cfg.mainMode === 1 ? 'WAGER' : 'PROFIT'),
            },
            liveRollsRef.current,
          )
          publish()
          setLiveStatus((prev) => ({
            ...prev,
            connected: true,
            balance: data.apiBalance ?? data.balance,
          }))
        }
        if (data.currency) setLiveCurrency(String(data.currency))

        if (data.running) {
          livePollTimerRef.current = setTimeout(() => void step(), 250)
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

  const runLive = async () => {
    if (!apiReady) {
      setLiveError('LIVE ต้องต่อกับ backend (FastAPI) แต่เว็บนี้ไม่พบ /api/health — ใช้โหมดจำลอง (SIM) ได้เต็มที่')
      return
    }
    if (!apiKey.trim()) {
      setLiveStatus({ error: 'Enter your Stake API key' })
      return
    }
    // Re-read config/fusion.env right before betting so LIVE is guaranteed to
    // use the same values the Fusion tab just saved (not a stale snapshot).
    const source = await syncFusionConfigFromEnv(true)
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
    if (
      !confirm(
        `LIVE MODE: place up to ${liveRounds} REAL bets in ${currency}?\n\n` +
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
        rounds: liveRounds,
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
    if (next === 'live') setLiveRounds(fresh.maxRounds || 10)
    simRef.current = createFusionState(fresh)
    statusRef.current = 'stopped'
    setStatus('stopped')
    publish()
  }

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
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return

      if (e.key === 'Escape') {
        setExpanded(false)
        setPanelOpen(false)
        setDetailRoll(null)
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

  const equity = state.equity
  const minEq = equity.length ? Math.min(...equity) : baseline
  const maxEq = equity.length ? Math.max(...equity) : baseline
  const span = maxEq - minEq || 1
  const points = equity
    .map((v, i) => {
      const x = equity.length > 1 ? (i / (equity.length - 1)) * 100 : 0
      const y = 100 - ((v - minEq) / span) * 100
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
  const startY = 100 - ((baseline - minEq) / span) * 100
  const nowY = Math.max(0, Math.min(100, 100 - ((equityTotal - minEq) / span) * 100))
  const lineColor = pnl >= 0 ? '#34d399' : '#f87171'
  const areaColor = pnl >= 0 ? 'rgba(52,211,153,0.12)' : 'rgba(248,113,113,0.12)'

  const statusColor =
    status === 'running' ? 'bg-green-400 animate-pulse' :
    status === 'replaying' ? 'bg-red-500 animate-pulse' :
    status === 'paused' ? 'bg-amber-400' :
    status === 'finished' ? 'bg-gray-400' : 'bg-gray-600'

  const statusLabel =
    status === 'running' ? 'LIVE SIM' :
    status === 'replaying' ? 'LIVE API' :
    status === 'paused' ? 'PAUSED' :
    status === 'finished' ? 'DONE' : 'IDLE'

  const balanceTone = pnl > 0 ? 'text-green-400' : pnl < 0 ? 'text-red-400' : 'text-white'

  const allMetrics: Record<MetricId, { v: string; t: string }> = {
    pnl: { v: `${pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))}`, t: pnl >= 0 ? 'text-green-400' : 'text-red-400' },
    equity: { v: fmtMoney(equityTotal), t: 'text-gray-200' },
    vault: { v: fmtMoney(state.vault), t: state.vault > 0 ? 'text-green-400' : 'text-gray-500' },
    bet: { v: fmtMoney(state.nextBet), t: 'text-cyan-300' },
    winRate: { v: `${winRate.toFixed(1)}%`, t: winRate >= 50 ? 'text-green-400' : 'text-amber-300' },
    wl: { v: `${state.wins}/${state.losses}`, t: 'text-gray-200' },
    chance: { v: `${state.chance.toFixed(2)}%`, t: 'text-gray-200' },
    lossMul: { v: `${state.lossMul.toFixed(4)}×`, t: 'text-amber-300' },
    conLoss: {
      v: `${state.consecutiveLosses}/${state.allowedLosses}`,
      t: state.consecutiveLosses > 0 ? 'text-red-400' : 'text-gray-500',
    },
    wagered: { v: fmtMoney(state.wagered), t: 'text-gray-200' },
    round: { v: `${state.round}/${cfg.maxRounds}`, t: 'text-gray-200' },
    drawdown: { v: `${state.maxDrawdown.toFixed(1)}%`, t: 'text-red-400' },
    peak: { v: fmtMoney(state.peak), t: 'text-gray-200' },
    streak: { v: `${state.maxLossStreak}`, t: 'text-amber-300' },
    start: { v: fmtMoney(baseline), t: 'text-gray-200' },
    wins: { v: `${state.wins}`, t: 'text-green-400' },
    losses: { v: `${state.losses}`, t: 'text-red-400' },
  }

  const visibleMetrics = METRIC_DEFS.filter((m) => visibility[m.id]).slice(0, MAX_METRICS)
  const activeCount = visibleMetrics.length
  const last = state.lastRoll

  return (
    <div className="relative h-full min-h-0 flex flex-col gap-2">
      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; height: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #374151; border-radius: 2px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #4b5563; }
      `}</style>

      {/* ================= COMPACT CONTROL TOOLBAR ================= */}
      <div className="bg-surface/95 border border-border rounded-xl px-2.5 py-2 shrink-0 space-y-1.5">
        {/* Row 1: Mode Switch, Status, Round & Metrics Drawer Trigger */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex items-center bg-background border border-border rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => switchMode('sim')}
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
                  mode === 'sim'
                    ? 'bg-accent text-white'
                    : 'text-muted hover:text-text'
                }`}
              >
                SIM
              </button>
              <button
                type="button"
                onClick={() => switchMode('live')}
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
                  mode === 'live'
                    ? 'bg-red-500 text-white'
                    : 'text-muted hover:text-text'
                }`}
              >
                LIVE
              </button>
            </div>

            <span className="inline-flex items-center gap-1 text-[10px] font-mono bg-background border border-border rounded-md px-2 py-0.5 text-text">
              <span className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
              {statusLabel}
            </span>

            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md border ${
                state.mode === 'WAGER'
                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              {state.mode}
            </span>

            <span className="hidden md:inline text-[10px] font-mono text-muted">
              Mode {cfg.mainMode} · {cfg.enableVault ? 'vault' : 'compound'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-mono text-muted bg-background border border-border px-2 py-0.5 rounded-md">
              <span className={state.round >= cfg.maxRounds * 0.9 ? 'text-amber-400' : 'text-text'}>
                {state.round}
              </span>
              /{cfg.maxRounds}
            </span>

            <button
              type="button"
              onClick={() => setPanelOpen(!panelOpen)}
              aria-label="Configure visible metrics"
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors flex items-center gap-1 ${
                panelOpen
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-border bg-background text-muted hover:text-text'
              }`}
            >
              <span>⚙</span>
              <span className="hidden sm:inline">Metrics</span>
              <span className="font-mono text-[10px] text-emerald-400">{activeCount}</span>
            </button>
          </div>
        </div>

        {/* Row 2: Compact Action Controls + Speed */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                if (mode === 'live') {
                  void runLive()
                } else {
                  void startSim()
                }
              }}
              disabled={runningLive || status === 'replaying' || (mode === 'live' && !apiReady)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                mode === 'live'
                  ? 'bg-red-500 text-white hover:bg-red-400'
                  : 'bg-emerald-500 text-gray-950 hover:bg-emerald-400'
              }`}
            >
              {mode === 'live'
                ? runningLive
                  ? '⏳ Placing…'
                  : '🚀 Run Live'
                : status === 'stopped'
                  ? '▶ Start'
                  : '↻ Restart'}
            </button>

            <button
              type="button"
              onClick={status === 'running' ? pause : resume}
              disabled={mode !== 'sim' || status === 'stopped' || status === 'finished'}
              className="px-2.5 py-1 rounded-lg text-xs font-medium border border-border bg-background text-text hover:border-accent/50 disabled:opacity-35 transition-colors whitespace-nowrap"
              title={status === 'running' ? 'Pause' : 'Resume'}
            >
              {status === 'running' ? '⏸ Pause' : '▶ Resume'}
            </button>

            <button
              type="button"
              onClick={stop}
              disabled={status === 'stopped' || status === 'finished'}
              className="px-2.5 py-1 rounded-lg text-xs font-medium border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 disabled:opacity-35 transition-colors whitespace-nowrap"
              title="Stop"
            >
              ⏹ Stop
            </button>

            <button
              type="button"
              onClick={toggleStopOnHit}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                stopOnHit
                  ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                  : 'border-border bg-background text-muted hover:text-text'
              }`}
              title="หยุดทันทีเมื่อชนะครั้งแรก"
            >
              🎯 {stopOnHit ? 'Stop ON' : 'Stop Win'}
            </button>
          </div>

          <div className="flex items-center gap-0.5 bg-background border border-border rounded-lg p-0.5 shrink-0">
            <span className="text-[10px] text-muted px-1.5 hidden sm:inline">Speed</span>
            {[1, 2, 5, 10].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition-colors ${
                  speed === s
                    ? 'bg-accent text-white'
                    : 'text-muted hover:text-text'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>

        {/* Thin Progress Bar */}
        {mode === 'sim' && (
          <div className="h-1 rounded-full bg-background overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-accent via-accent2 to-emerald-400 transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>

      {/* ================= SCROLLABLE WORKSPACE ================= */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-2 pr-0.5">
        {/* LIVE API BAR */}
        {mode === 'live' && (
          <div className="bg-surface border border-border rounded-xl p-2.5 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-red-400">🔴 LIVE</span>
            <span
              className={`text-[11px] font-mono ${apiReady ? 'text-emerald-400' : 'text-amber-300'}`}
              title={apiReady ? '/api/health OK' : '/api/health ไม่ตอบ'}
            >
              {apiReady ? '● API OK' : '● Offline'}
            </span>
            {!apiReady && (
              <span className="text-[11px] text-amber-300 basis-full">
                ไม่พบ backend (/api/health) — LIVE ต้องต่อ FastAPI จึงปิดปุ่มไว้ (SIM ใช้ได้ปกติ)
              </span>
            )}
            <input
              id="live-stake-api-key"
              name="stakeApiKey"
              type="password"
              placeholder="Stake API key (memory only)"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="flex-1 min-w-[160px] bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-text focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={checkLive}
              disabled={checking || !apiKey.trim() || !apiReady}
              className="px-2.5 py-1.5 rounded-lg text-xs bg-card border border-border text-text hover:border-accent disabled:opacity-40 transition-colors"
            >
              {checking ? 'Checking…' : '🔌 Check'}
            </button>
            <select
              aria-label="Live rounds limit"
              value={liveRounds}
              onChange={(e) => setLiveRounds(Number(e.target.value))}
              className="bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-text focus:border-accent focus:outline-none"
            >
              {[5, 10, 25, 50, 100, 500, ...(config.maxRounds > 0 && ![5, 10, 25, 50, 100, 500].includes(config.maxRounds) ? [config.maxRounds] : [])].map((n) => (
                <option key={n} value={n}>
                  {n} rounds{n === config.maxRounds ? ' (cfg)' : ''}
                </option>
              ))}
            </select>
            {liveStatus &&
              (liveStatus.connected ? (
                <span className="text-[11px] font-mono text-emerald-400">
                  ✅ {fmtMoney(liveStatus.balance ?? 0)} {currency}
                  {liveStatus.latency != null ? ` · ${liveStatus.latency}ms` : ''}
                </span>
              ) : (
                <span className="text-[11px] text-red-400 break-words">❌ {liveStatus.error}</span>
              ))}
            {liveError && <span className="text-[11px] text-red-400 basis-full">❌ {liveError}</span>}
          </div>
        )}

        {/* HERO BALANCE & EQUITY */}
        <div className="bg-surface border border-border rounded-xl px-4 py-3">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-widest text-muted">
                Balance · {currency}
              </div>
              <div
                className={`font-mono font-black leading-none mt-1 ${balanceTone}`}
                style={{ fontSize: 'clamp(1.75rem, 5vw, 2.75rem)' }}
              >
                {fmtMoney(state.balance)}
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs font-mono">
                <span className={pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  {pnl >= 0 ? '▲' : '▼'} {pnl >= 0 ? '+' : '-'}
                  {fmtMoney(Math.abs(pnl))}
                </span>
                <span className="text-border">|</span>
                <span className={pnl >= 0 ? 'text-emerald-400/80' : 'text-red-400/80'}>
                  {pnlPct >= 0 ? '+' : ''}
                  {pnlPct.toFixed(2)}%
                </span>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="text-[10px] uppercase tracking-wider text-muted">Equity</div>
              <div className="font-mono text-base font-bold text-text">{fmtMoney(equityTotal)}</div>
              <div className="text-[10px] text-muted">balance + vault</div>
              {state.reason && (
                <div className="mt-1 inline-block text-[10px] text-text bg-background border border-border rounded-full px-2 py-0.5">
                  {state.reason}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* METRICS STRIP */}
        {visibleMetrics.length === 0 ? (
          <div className="text-center py-4 text-muted text-xs bg-surface border border-border rounded-xl">
            ยังไม่ได้เลือกค่าที่จะแสดง — กดปุ่ม ⚙ Metrics ด้านบน
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {visibleMetrics.map((m) => {
              const d = allMetrics[m.id]
              return (
                <div
                  key={m.id}
                  className="group min-w-0 bg-surface rounded-lg px-2.5 py-2 border border-border hover:border-accent/40 transition-colors"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[9px] uppercase tracking-wider text-muted truncate">
                      {m.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleMetric(m.id)}
                      aria-label={`Hide ${m.label}`}
                      className="shrink-0 opacity-0 group-hover:opacity-100 text-[10px] leading-none text-muted hover:text-text transition-opacity px-1"
                      title="ซ่อน"
                    >
                      ×
                    </button>
                  </div>
                  <div
                    className={`font-mono text-xs font-bold leading-tight truncate mt-0.5 ${d.t}`}
                    title={d.v}
                  >
                    {d.v}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* WAGER BAR (MODE 1) */}
        {cfg.mainMode === 1 && (
          <div className="flex items-center gap-2 px-1">
            <span className="text-[9px] uppercase tracking-wider text-muted w-12 shrink-0">Wager</span>
            <div className="flex-1 h-1.5 rounded-full bg-surface overflow-hidden">
              <div className="h-full bg-cyan-400/80" style={{ width: `${wagerProgress}%` }} />
            </div>
            <span className="text-[10px] font-mono text-muted shrink-0">{wagerProgress.toFixed(0)}%</span>
          </div>
        )}

        {/* CHART + LIVE ROLLS */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
          {/* Equity Chart */}
          <div
            ref={chartRef}
            className={`flex flex-col overflow-hidden ${
              expanded
                ? 'fixed inset-0 z-[60] bg-background p-4'
                : 'lg:col-span-8 bg-surface border border-border rounded-xl p-3 min-h-[220px]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2 shrink-0 flex-wrap">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                {expanded ? (
                  <>
                    <span
                      className={`font-mono font-black leading-none ${balanceTone}`}
                      style={{ fontSize: 'clamp(1.5rem, 5vw, 2.4rem)' }}
                    >
                      {fmtMoney(state.balance)}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-muted">{currency}</span>
                    <span className={`text-xs font-mono ${pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {pnl >= 0 ? '+' : '-'}
                      {fmtMoney(Math.abs(pnl))} ({pnlPct >= 0 ? '+' : ''}
                      {pnlPct.toFixed(2)}%)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] uppercase tracking-wider text-muted truncate">
                      Equity Curve
                    </span>
                    <span className="text-[10px] font-mono text-muted shrink-0">
                      {fmtMoney(minEq)} — {fmtMoney(maxEq)}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {expanded && (
                  <>
                    <button
                      type="button"
                      onClick={status === 'running' ? pause : resume}
                      disabled={mode !== 'sim' || status === 'stopped' || status === 'finished'}
                      className="px-2 py-1 rounded-md text-[11px] bg-card border border-border text-text hover:border-accent disabled:opacity-35"
                    >
                      {status === 'running' ? '⏸' : '▶'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (mode === 'live') void runLive()
                        else void startSim()
                      }}
                      disabled={runningLive || status === 'replaying' || (mode === 'live' && !apiReady)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold disabled:opacity-40 ${
                        mode === 'live' ? 'bg-red-500 text-white' : 'bg-emerald-500 text-gray-950'
                      }`}
                    >
                      {mode === 'live' ? (runningLive ? '…' : '🚀 Live') : status === 'stopped' ? '▶ Start' : '↻ Restart'}
                    </button>
                    <button
                      type="button"
                      onClick={stop}
                      disabled={status === 'stopped' || status === 'finished'}
                      className="px-2 py-1 rounded-md text-[11px] bg-card border border-border text-text disabled:opacity-35"
                    >
                      ⏹
                    </button>
                    <button
                      type="button"
                      onClick={toggleStopOnHit}
                      className={`px-2 py-1 rounded-md text-[11px] border ${
                        stopOnHit
                          ? 'border-amber-400/60 bg-amber-400/20 text-amber-300'
                          : 'border-border bg-card text-muted'
                      }`}
                      title="Stop on Hit"
                    >
                      🎯
                    </button>
                  </>
                )}
                <span className="text-[10px] font-mono text-muted">{state.round} rounds</span>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={expanded ? 'Exit fullscreen' : 'Fullscreen chart'}
                  className="px-2 py-0.5 rounded-md text-[11px] bg-background border border-border text-muted hover:text-text transition-colors"
                  title={expanded ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
                >
                  {expanded ? '🗗' : '⛶'}
                </button>
              </div>
            </div>

            <div className="relative flex-1 min-h-[160px] bg-background/70 border border-border rounded-lg overflow-hidden">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
                {[0, 20, 40, 60, 80, 100].map((y) => (
                  <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="rgba(148,163,184,0.12)" strokeWidth="0.25" />
                ))}
                <line
                  x1="0"
                  y1={startY}
                  x2="100"
                  y2={startY}
                  stroke="rgba(148,163,184,0.5)"
                  strokeWidth="0.3"
                  strokeDasharray="1.5 1.5"
                />
                {equity.length > 1 && (
                  <>
                    <polyline points={`0,100 ${points} 100,100`} fill={areaColor} stroke="none" />
                    <polyline
                      points={points}
                      fill="none"
                      stroke={lineColor}
                      strokeWidth="1.4"
                      vectorEffect="non-scaling-stroke"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </>
                )}
              </svg>
              {equity.length > 1 && (
                <>
                  <div
                    className="absolute inset-x-0 border-t border-dashed pointer-events-none"
                    style={{ top: `${nowY}%`, borderColor: lineColor, opacity: 0.45 }}
                  />
                  <div
                    className="absolute right-1.5 -translate-y-1/2 pointer-events-none"
                    style={{ top: `${nowY}%` }}
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-background/90 border ${
                        pnl >= 0
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {fmtMoney(equityTotal)}
                    </span>
                  </div>
                  <div className="absolute left-1.5 top-1.5 pointer-events-none text-[9px] font-mono text-muted bg-background/75 px-1 rounded">
                    {fmtMoney(maxEq)}
                  </div>
                  <div className="absolute left-1.5 bottom-1.5 pointer-events-none text-[9px] font-mono text-muted bg-background/75 px-1 rounded">
                    {fmtMoney(minEq)}
                  </div>
                </>
              )}
              {equity.length <= 1 && (
                <div className="absolute inset-0 grid place-items-center text-xs text-muted px-4 text-center">
                  {mode === 'live'
                    ? 'กรอก API key แล้วกด 🚀 Run Live เพื่อเดิมพันจริง'
                    : 'กด ▶ Start เพื่อเริ่มจำลอง Fusion Bot'}
                </div>
              )}
            </div>

            {expanded && (
              <>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 mt-2 shrink-0">
                  {visibleMetrics.map((m) => {
                    const d = allMetrics[m.id]
                    return (
                      <div key={m.id} className="min-w-0 bg-surface border border-border rounded-md px-2 py-1.5">
                        <div className="text-[8px] uppercase tracking-wider text-muted truncate">{m.label}</div>
                        <div className={`font-mono text-xs leading-tight truncate ${d.t}`}>{d.v}</div>
                      </div>
                    )
                  })}
                </div>
                <div className="mt-2 shrink-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[9px] uppercase tracking-wider text-muted">Recent rolls</span>
                    <span className="text-[9px] text-muted">คลิกที่ roll เพื่อดู bet info</span>
                  </div>
                  <div className="flex gap-1 overflow-x-auto custom-scrollbar pb-1">
                    {state.rolls.length === 0 && <span className="text-[10px] text-muted">—</span>}
                    {state.rolls.slice(0, 40).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setDetailRoll(r)}
                        className={`shrink-0 px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                          r.win
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                            : 'border-red-500/30 bg-red-500/10 text-red-400'
                        }`}
                      >
                        {r.roll.toFixed(2)}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Live Rolls Feed */}
          <div className="lg:col-span-4 bg-surface border border-border rounded-xl p-3 flex flex-col min-h-[220px] max-h-[340px] lg:max-h-none">
            <div className="flex items-center justify-between mb-1.5 shrink-0">
              <span className="text-[10px] uppercase tracking-wider text-muted">Live Roll</span>
              <span className="text-[10px] font-mono text-muted">last 60</span>
            </div>

            <div
              onClick={last ? () => setDetailRoll(last) : undefined}
              title={last ? 'คลิกเพื่อดู bet information' : undefined}
              className={`rounded-lg border px-2 py-2 mb-2 text-center shrink-0 ${
                last ? 'cursor-pointer transition-colors hover:border-accent/50' : ''
              } ${
                last
                  ? last.win
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-red-500/40 bg-red-500/10'
                  : 'border-border bg-background/60'
              }`}
            >
              <div
                className={`font-mono font-black leading-none ${
                  last ? (last.win ? 'text-emerald-400' : 'text-red-400') : 'text-muted'
                }`}
                style={{ fontSize: 'clamp(1.4rem, 3vw, 2rem)' }}
              >
                {last ? last.roll.toFixed(2) : '--.--'}
              </div>
              <div className="text-[10px] font-mono text-muted mt-1">
                {last ? (
                  <>
                    #{last.round} · {last.mode} · {last.win ? 'WIN' : 'LOSS'}
                  </>
                ) : (
                  'waiting…'
                )}
              </div>
              <div className="text-[10px] font-mono mt-0.5">
                {last ? (
                  <>
                    <span className="text-muted">
                      ch {last.chance.toFixed(2)}% · pay {last.payout.toFixed(2)}x ·{' '}
                    </span>
                    <span className={last.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                      {last.pnl >= 0 ? '+' : '-'}
                      {fmtMoney(Math.abs(last.pnl))}
                    </span>
                  </>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-1 pr-0.5">
              {state.rolls.length === 0 && (
                <div className="text-[11px] text-muted text-center py-4">ยังไม่มี roll</div>
              )}
              {state.rolls.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setDetailRoll(r)}
                  title={`#${r.round} · ${r.win ? 'WIN' : 'LOSS'} · คลิกดู bet info`}
                  className={`w-full flex items-center justify-between gap-1 px-2 py-1 rounded-md border text-[11px] font-mono transition-colors hover:border-accent/40 ${
                    r.win ? 'border-emerald-500/25 bg-emerald-500/5' : 'border-red-500/25 bg-red-500/5'
                  }`}
                >
                  <span className="text-muted w-9 text-left shrink-0">#{r.round}</span>
                  <span className={r.win ? 'text-emerald-400' : 'text-red-400'}>{r.roll.toFixed(2)}</span>
                  <span className={`${r.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'} text-right flex-1`}>
                    {r.pnl >= 0 ? '+' : '-'}
                    {fmtMoney(Math.abs(r.pnl))}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ================= METRICS SLIDE PANEL ================= */}
      {panelOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40"
            onClick={() => setPanelOpen(false)}
          />
          <div className="fixed inset-y-0 right-0 w-64 bg-surface border-l border-border z-50 flex flex-col p-4 shadow-2xl">
            <div className="flex items-center justify-between mb-3 shrink-0">
              <span className="text-xs font-bold text-text">Display Metrics</span>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                aria-label="Close display panel"
                className="text-muted hover:text-text p-1"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="text-[10px] text-muted mb-1 shrink-0">Presets</div>
            <div className="grid grid-cols-2 gap-1.5 mb-3 shrink-0">
              {METRIC_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.metrics)}
                  className="bg-background hover:bg-card border border-border rounded-lg px-2 py-1.5 text-[11px] text-text flex items-center gap-1.5 transition-colors"
                >
                  <span>{p.icon}</span>
                  {p.label}
                </button>
              ))}
            </div>

            <div className="text-[10px] text-muted mb-2 shrink-0">
              {activeCount}/{MAX_METRICS} แสดงอยู่ · สูงสุด {MAX_METRICS} ค่า
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1 pr-1">
              {METRIC_DEFS.map((m) => {
                const on = visibility[m.id]
                const atCap = !on && activeCount >= MAX_METRICS
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMetric(m.id)}
                    disabled={atCap}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors flex items-center justify-between ${
                      atCap
                        ? 'text-muted opacity-40 cursor-not-allowed'
                        : on
                          ? 'bg-accent/15 text-text'
                          : 'text-muted hover:text-text'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>{m.icon}</span>
                      {m.label}
                    </span>
                    <span className={`w-2 h-2 rounded-full ${on ? 'bg-emerald-400' : 'bg-gray-700'}`} />
                  </button>
                )
              })}
            </div>

            <div className="mt-3 pt-3 border-t border-border shrink-0">
              <button
                type="button"
                onClick={resetMetrics}
                className="w-full py-1.5 text-[11px] text-muted hover:text-text"
              >
                Reset to default
              </button>
            </div>
          </div>
        </>
      )}

      {/* Bet information (click a roll) */}
      {detailRoll && (
        <RollDetailCard
          roll={detailRoll}
          currency={currency}
          onClose={() => setDetailRoll(null)}
        />
      )}
    </div>
  )
}

export default FusionMonitor
