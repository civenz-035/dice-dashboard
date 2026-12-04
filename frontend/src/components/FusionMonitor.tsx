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

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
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
      clearInterval(timerRef.current)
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
    timerRef.current = setInterval(() => {
      for (let i = 0; i < speed; i += 1) {
        if (statusRef.current !== 'running') break
        tick()
      }
      publish()
    }, 90)
  }, [speed, tick])

  const startSim = useCallback(async () => {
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
          if (modeRef.current === 'sim') startSim()
          else void runLiveRef.current()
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
    <div className="relative h-full min-h-0">
      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; height: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #374151; border-radius: 2px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #4b5563; }
      `}</style>

      {/* ================= MAIN ================= */}
      <div className="h-full overflow-y-auto custom-scrollbar pr-14 pb-24 space-y-2">
        {/* top bar */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-white">💎 Fusion Bot</span>
          <span className="flex items-center gap-1.5 text-[10px] font-mono bg-gray-900/80 border border-gray-800 rounded-full px-2 py-0.5 text-gray-300">
            <span className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
            {statusLabel}
          </span>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
              state.mode === 'WAGER' ? 'border-cyan-500/40 text-cyan-300' : 'border-amber-500/40 text-amber-300'
            }`}
          >
            {state.mode}
          </span>
          <span className="text-[10px] font-mono text-gray-500 truncate">
            Mode {cfg.mainMode} · {cfg.enableVault ? 'vault' : 'compound'} · HE {cfg.houseEdge}%
          </span>
          <div className="flex-1" />

          {/* SIM / LIVE */}
          <div className="flex items-center gap-0.5 bg-gray-900 border border-gray-800 rounded-full p-0.5">
            <button
              onClick={() => switchMode('sim')}
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${
                mode === 'sim' ? 'bg-white text-gray-900' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              SIM
            </button>
            <button
              onClick={() => switchMode('live')}
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${
                mode === 'live' ? 'bg-red-500 text-white' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              LIVE
            </button>
          </div>

          <button
            onClick={status === 'running' ? pause : resume}
            disabled={mode !== 'sim' || status === 'stopped' || status === 'finished'}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors disabled:opacity-35 ${
              status === 'running'
                ? 'border-red-500/50 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                : 'border-gray-800 bg-gray-900 text-gray-300 hover:bg-gray-800'
            }`}
          >
            {status === 'running' ? '⏸ Pause' : '▶ Resume'}
          </button>

          <button
            onClick={() => (mode === 'live' ? void runLive() : startSim())}
            disabled={runningLive || status === 'replaying' || (mode === 'live' && !apiReady)}
            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors disabled:opacity-40 ${
              mode === 'live'
                ? 'bg-red-500 text-white hover:bg-red-400'
                : 'bg-white text-gray-900 hover:bg-gray-100'
            }`}
          >
            🚀{' '}
            {mode === 'live'
              ? runningLive
                ? 'Placing…'
                : 'Run Live'
              : status === 'stopped'
                ? 'Run'
                : 'Restart'}
          </button>

          <button
            onClick={stop}
            disabled={status === 'stopped' || status === 'finished'}
            className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-gray-800 bg-gray-900 text-gray-300 hover:bg-gray-800 disabled:opacity-35 transition-colors"
          >
            ⏹ Stop
          </button>

          <button
            onClick={toggleStopOnHit}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
              stopOnHit
                ? 'border-amber-400/60 bg-amber-400/20 text-amber-300'
                : 'border-gray-800 bg-gray-900 text-gray-300 hover:bg-gray-800'
            }`}
            title="หยุดทันทีเมื่อชนะครั้งแรก"
          >
            🎯 {stopOnHit ? 'Armed' : 'Stop on Hit'}
          </button>

          <div className="flex items-center gap-0.5 bg-gray-900 border border-gray-800 rounded-full px-1 py-0.5">
            {[1, 2, 5, 10].map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold transition-colors ${
                  speed === s ? 'bg-white text-gray-900' : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>

        {/* progress (sim only) */}
        {mode === 'sim' && (
          <div className="h-1 rounded-full bg-gray-900 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-400 to-green-400 transition-[width] duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        {/* live API bar */}
        {mode === 'live' && (
          <div className="bg-gray-900/50 border border-gray-800 rounded-xl p-2.5 flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold text-red-400">🔴 LIVE API</span>
            <span
              className={`text-[10px] font-mono ${apiReady ? 'text-green-400' : 'text-amber-300'}`}
              title={apiReady ? '/api/health OK' : '/api/health ไม่ตอบ'}
            >
              {apiReady ? '● backend OK' : '● ไม่พบ backend'}
            </span>
            {!apiReady && (
              <span className="text-[10px] text-amber-300 basis-full">
                ไม่พบ backend (/api/health) — LIVE ต้องต่อ FastAPI จึงปิดปุ่มไว้
                โหมดจำลอง (SIM) ใช้ได้เต็มที่
              </span>
            )}
            <input
              type="password"
              placeholder="Stake API key (memory only)"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="flex-1 min-w-[170px] bg-gray-950 border border-gray-800 rounded px-2 py-1.5 text-xs text-white focus:border-gray-600 focus:outline-none"
            />
            <button
              onClick={checkLive}
              disabled={checking || !apiKey.trim() || !apiReady}
              className="px-2.5 py-1.5 rounded-lg text-[11px] bg-gray-800 text-white hover:bg-gray-700 disabled:opacity-40 transition-colors"
            >
              {checking ? 'Checking…' : '🔌 Check'}
            </button>
            <select
              value={liveRounds}
              onChange={(e) => setLiveRounds(Number(e.target.value))}
              className="bg-gray-950 border border-gray-800 rounded px-2 py-1.5 text-xs text-white focus:border-gray-600 focus:outline-none"
            >
              {[5, 10, 25, 50, 100, 500, ...(config.maxRounds > 0 && ![5, 10, 25, 50, 100, 500].includes(config.maxRounds) ? [config.maxRounds] : [])].map((n) => (
                <option key={n} value={n}>
                  {n} rounds{n === config.maxRounds ? ' (config)' : ''}
                </option>
              ))}
            </select>
            {liveStatus &&
              (liveStatus.connected ? (
                <span className="text-[10px] font-mono text-green-400">
                  ✅ {fmtMoney(liveStatus.balance ?? 0)} {currency}
                  {liveStatus.latency != null ? ` · ${liveStatus.latency}ms` : ''}
                </span>
              ) : (
                <span className="text-[10px] text-red-400 break-words">❌ {liveStatus.error}</span>
              ))}
            {liveError && <span className="text-[10px] text-red-400 basis-full">❌ {liveError}</span>}
          </div>
        )}

        {/* hero balance */}
        <div className="bg-gray-900/50 border border-gray-800 rounded-2xl p-4">
          <div className="flex items-end justify-between gap-4 flex-wrap">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.2em] text-gray-500">
                Balance · {currency}
              </div>
              <div
                className={`font-mono font-black leading-none mt-1 ${balanceTone}`}
                style={{ fontSize: 'clamp(2.2rem, 7vw, 4rem)' }}
              >
                {fmtMoney(state.balance)}
              </div>
              <div className="mt-2 flex items-center gap-2 text-[11px] font-mono">
                <span className={pnl >= 0 ? 'text-green-400' : 'text-red-400'}>
                  {pnl >= 0 ? '▲' : '▼'} {pnl >= 0 ? '+' : '-'}
                  {fmtMoney(Math.abs(pnl))}
                </span>
                <span className="text-gray-700">|</span>
                <span className={pnl >= 0 ? 'text-green-400/70' : 'text-red-400/70'}>
                  {pnlPct >= 0 ? '+' : ''}
                  {pnlPct.toFixed(2)}%
                </span>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[10px] uppercase tracking-wider text-gray-500">Equity</div>
              <div className="font-mono text-lg text-gray-200">{fmtMoney(equityTotal)}</div>
              <div className="text-[10px] text-gray-600">balance + vault</div>
              {state.reason && (
                <div className="mt-1.5 inline-block text-[10px] text-gray-400 bg-gray-950/60 border border-gray-800 rounded-full px-2 py-0.5">
                  {state.reason}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* metrics */}
        {visibleMetrics.length === 0 ? (
          <div className="text-center py-6 text-gray-600 text-xs">
            ยังไม่ได้เลือกค่าที่จะแสดง — กดปุ่ม ⋮ ด้านขวา
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-1.5">
            {visibleMetrics.map((m) => {
              const d = allMetrics[m.id]
              return (
                <div
                  key={m.id}
                  className="group min-w-0 bg-gray-900/50 rounded-md px-1.5 py-1 border border-gray-800 hover:border-gray-700 transition-colors"
                >
                  <div className="flex items-center justify-between gap-0.5">
                    <span className="text-[8px] uppercase tracking-wide text-gray-500 truncate">
                      {m.label}
                    </span>
                    <button
                      onClick={() => toggleMetric(m.id)}
                      className="shrink-0 opacity-0 group-hover:opacity-100 text-[9px] leading-none text-gray-600 hover:text-gray-300 transition-opacity"
                      title="ซ่อน"
                    >
                      ×
                    </button>
                  </div>
                  <div
                    className={`font-mono text-[11px] font-bold leading-tight truncate ${d.t}`}
                    title={d.v}
                  >
                    {d.v}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* wager bar (mode 1) */}
        {cfg.mainMode === 1 && (
          <div className="flex items-center gap-2">
            <span className="text-[9px] uppercase tracking-wider text-gray-500 w-14 shrink-0">Wager</span>
            <div className="flex-1 h-1.5 rounded-full bg-gray-900 overflow-hidden">
              <div className="h-full bg-cyan-500/70" style={{ width: `${wagerProgress}%` }} />
            </div>
            <span className="text-[9px] font-mono text-gray-500 shrink-0">{wagerProgress.toFixed(0)}%</span>
          </div>
        )}

        {/* chart + rolls */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-2">
          {/* equity chart — fullscreen-able */}
          <div
            ref={chartRef}
            className={`flex flex-col overflow-hidden ${
              expanded
                ? 'fixed inset-0 z-[60] bg-gray-950 p-4'
                : 'lg:col-span-3 bg-gray-900/50 border border-gray-800 rounded-2xl p-3 min-h-[240px]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2 shrink-0 flex-wrap">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                {expanded ? (
                  <>
                    <span
                      className={`font-mono font-black leading-none ${balanceTone}`}
                      style={{ fontSize: 'clamp(1.5rem, 5vw, 2.6rem)' }}
                    >
                      {fmtMoney(state.balance)}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-gray-500">{currency}</span>
                    <span className={`text-xs font-mono ${pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {pnl >= 0 ? '+' : '-'}
                      {fmtMoney(Math.abs(pnl))} ({pnlPct >= 0 ? '+' : ''}
                      {pnlPct.toFixed(2)}%)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] uppercase tracking-wider text-gray-500 truncate">
                      Equity (balance + vault)
                    </span>
                    <span className="text-[10px] font-mono text-gray-600 shrink-0">
                      {fmtMoney(minEq)} — {fmtMoney(maxEq)}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {expanded && (
                  <>
                    <button
                      onClick={status === 'running' ? pause : resume}
                      disabled={mode !== 'sim' || status === 'stopped' || status === 'finished'}
                      className="px-2 py-1 rounded-lg text-[11px] bg-gray-900 border border-gray-800 text-gray-300 hover:bg-gray-800 disabled:opacity-35 transition-colors"
                    >
                      {status === 'running' ? '⏸' : '▶'}
                    </button>
                    <button
                      onClick={() => (mode === 'live' ? void runLive() : startSim())}
                      disabled={runningLive || status === 'replaying' || (mode === 'live' && !apiReady)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-40 ${
                        mode === 'live'
                          ? 'bg-red-500 text-white hover:bg-red-400'
                          : 'bg-white text-gray-900 hover:bg-gray-100'
                      }`}
                    >
                      🚀 {mode === 'live' ? (runningLive ? '…' : 'Live') : status === 'stopped' ? 'Run' : 'Restart'}
                    </button>
                    <button
                      onClick={stop}
                      disabled={status === 'stopped' || status === 'finished'}
                      className="px-2 py-1 rounded-lg text-[11px] bg-gray-900 border border-gray-800 text-gray-300 hover:bg-gray-800 disabled:opacity-35 transition-colors"
                    >
                      ⏹
                    </button>
                    <button
                      onClick={toggleStopOnHit}
                      className={`px-2 py-1 rounded-lg text-[11px] border transition-colors ${
                        stopOnHit
                          ? 'border-amber-400/60 bg-amber-400/20 text-amber-300'
                          : 'border-gray-800 bg-gray-900 text-gray-300 hover:bg-gray-800'
                      }`}
                      title="Stop on Hit"
                    >
                      🎯
                    </button>
                  </>
                )}
                <span className="text-[10px] font-mono text-gray-500">{state.round} rounds</span>
                <button
                  onClick={toggleFullscreen}
                  className="px-2 py-1 rounded-lg text-[11px] bg-gray-900 border border-gray-800 text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
                  title={expanded ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
                >
                  {expanded ? '🗗' : '⛶'}
                </button>
              </div>
            </div>

            <div className="relative flex-1 min-h-[150px] bg-gray-950/60 border border-gray-800 rounded-xl overflow-hidden">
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
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-gray-950/90 border ${
                        pnl >= 0
                          ? 'border-green-500/50 text-green-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {fmtMoney(equityTotal)}
                    </span>
                  </div>
                  <div className="absolute left-1.5 top-1.5 pointer-events-none text-[9px] font-mono text-gray-500 bg-gray-950/70 px-1 rounded">
                    {fmtMoney(maxEq)}
                  </div>
                  <div className="absolute left-1.5 bottom-1.5 pointer-events-none text-[9px] font-mono text-gray-500 bg-gray-950/70 px-1 rounded">
                    {fmtMoney(minEq)}
                  </div>
                </>
              )}
              {equity.length <= 1 && (
                <div className="absolute inset-0 grid place-items-center text-[11px] text-gray-600 px-4 text-center">
                  {mode === 'live'
                    ? 'กรอก API key แล้วกด 🚀 Run Live เพื่อเดิมพันจริง'
                    : 'กด 🚀 Run เพื่อเริ่ม fusion bot'}
                </div>
              )}
            </div>

            {expanded && (
              <>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 mt-2 shrink-0">
                  {visibleMetrics.length === 0 ? (
                    <div className="col-span-full text-[10px] text-gray-600">
                      ยังไม่ได้เลือกค่าที่จะแสดง — กดปุ่ม ⋮ ด้านขวา
                    </div>
                  ) : (
                    visibleMetrics.map((m) => {
                      const d = allMetrics[m.id]
                      return (
                        <div
                          key={m.id}
                          className="min-w-0 bg-gray-900/60 border border-gray-800 rounded-md px-2 py-1.5"
                        >
                          <div className="text-[8px] uppercase tracking-wider text-gray-500 truncate">
                            {m.label}
                          </div>
                          <div className={`font-mono text-xs leading-tight truncate ${d.t}`}>{d.v}</div>
                        </div>
                      )
                    })
                  )}
                </div>
                <div className="mt-2 shrink-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[9px] uppercase tracking-wider text-gray-500">Recent rolls</span>
                    <span className="text-[9px] text-gray-600">คลิกที่ roll เพื่อดู bet info</span>
                  </div>
                  <div className="flex gap-1 overflow-x-auto custom-scrollbar pb-1">
                    {state.rolls.length === 0 && <span className="text-[10px] text-gray-600">—</span>}
                    {state.rolls.slice(0, 40).map((r) => (
                      <button
                        key={r.id}
                        onClick={() => setDetailRoll(r)}
                        title={`#${r.round} · ${r.win ? 'WIN' : 'LOSS'} · ${r.pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(r.pnl))}`}
                        className={`shrink-0 px-1.5 py-0.5 rounded border font-mono text-[10px] transition-transform hover:scale-110 ${
                          r.win
                            ? 'border-green-500/30 bg-green-500/10 text-green-400'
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

          {/* live rolls */}
          <div className="lg:col-span-1 bg-gray-900/50 border border-gray-800 rounded-2xl p-3 flex flex-col min-h-[240px]">
            <div className="flex items-center justify-between mb-1 shrink-0">
              <span className="text-[10px] uppercase tracking-wider text-gray-500">Live Roll</span>
              <span className="text-[10px] font-mono text-gray-600">last 60</span>
            </div>

            <div
              onClick={last ? () => setDetailRoll(last) : undefined}
              title={last ? 'คลิกเพื่อดู bet information' : undefined}
              className={`rounded-lg border px-2 py-2 mb-2 text-center shrink-0 ${
                last ? 'cursor-pointer transition-colors hover:border-gray-600' : ''
              } ${
                last
                  ? last.win
                    ? 'border-green-500/40 bg-green-500/10'
                    : 'border-red-500/40 bg-red-500/10'
                  : 'border-gray-800 bg-gray-950/60'
              }`}
            >
              <div
                className={`font-mono font-black leading-none ${
                  last ? (last.win ? 'text-green-400' : 'text-red-400') : 'text-gray-600'
                }`}
                style={{ fontSize: 'clamp(1.5rem, 3.6vw, 2.4rem)' }}
              >
                {last ? last.roll.toFixed(2) : '--.--'}
              </div>
              <div className="text-[10px] font-mono text-gray-500 mt-1">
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
                    <span className="text-gray-500">
                      ch {last.chance.toFixed(2)}% · pay {last.payout.toFixed(2)}x ·{' '}
                    </span>
                    <span className={last.pnl >= 0 ? 'text-green-400' : 'text-red-400'}>
                      {last.pnl >= 0 ? '+' : '-'}
                      {fmtMoney(Math.abs(last.pnl))}
                    </span>
                  </>
                ) : (
                  <span className="text-gray-600">—</span>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-1 pr-0.5">
              {state.rolls.length === 0 && (
                <div className="text-[10px] text-gray-600 text-center py-3">ยังไม่มี roll</div>
              )}
              {state.rolls.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setDetailRoll(r)}
                  title={`#${r.round} · ${r.win ? 'WIN' : 'LOSS'} · คลิกดู bet info`}
                  className={`w-full flex items-center justify-between gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors hover:border-gray-600 ${
                    r.win ? 'border-green-500/25 bg-green-500/5' : 'border-red-500/25 bg-red-500/5'
                  }`}
                >
                  <span className="text-gray-600 w-8 shrink-0">#{r.round}</span>
                  <span className={r.win ? 'text-green-400' : 'text-red-400'}>{r.roll.toFixed(2)}</span>
                  <span className={`${r.pnl >= 0 ? 'text-green-400' : 'text-red-400'} text-right flex-1`}>
                    {r.pnl >= 0 ? '+' : '-'}
                    {fmtMoney(Math.abs(r.pnl))}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ================= FLOATING CONTROLS ================= */}
      <div className="fixed top-20 right-4 z-20 flex flex-col gap-2">
        <button
          onClick={() => setPanelOpen(!panelOpen)}
          className={`p-3 rounded-full transition-all relative ${
            panelOpen
              ? 'bg-white text-gray-900 rotate-45'
              : 'bg-gray-900 text-gray-400 hover:text-white border border-gray-800'
          }`}
          title="เลือกค่าที่จะแสดง"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          {!panelOpen && activeCount > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-green-500 text-gray-900 text-[10px] font-bold rounded-full flex items-center justify-center">
              {activeCount}
            </span>
          )}
        </button>
      </div>

      {/* ================= SLIDE PANEL ================= */}
      <div
        className={`fixed inset-y-0 right-0 w-64 bg-gray-950 border-l border-gray-800 transform transition-transform duration-300 ease-out z-50 ${
          panelOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full p-4">
          <div className="flex items-center justify-between mb-4 shrink-0">
            <span className="text-xs font-medium text-gray-400">Display</span>
            <button onClick={() => setPanelOpen(false)} className="text-gray-500 hover:text-white p-1">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="text-[10px] text-gray-500 mb-1 shrink-0">Presets</div>
          <div className="grid grid-cols-2 gap-1.5 mb-3 shrink-0">
            {METRIC_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => applyPreset(p.metrics)}
                className="bg-gray-900 hover:bg-gray-800 border border-gray-800 rounded-lg px-2 py-2 text-[11px] text-gray-300 flex items-center gap-1.5 transition-colors"
              >
                <span>{p.icon}</span>
                {p.label}
              </button>
            ))}
          </div>

          <div className="text-[10px] text-gray-500 mb-2 shrink-0">
            {activeCount}/{MAX_METRICS} แสดงอยู่ · สูงสุด {MAX_METRICS} ค่า
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1 pr-1">
            {METRIC_DEFS.map((m) => {
              const on = visibility[m.id]
              const atCap = !on && activeCount >= MAX_METRICS
              return (
                <button
                  key={m.id}
                  onClick={() => toggleMetric(m.id)}
                  disabled={atCap}
                  title={atCap ? `เลือกได้สูงสุด ${MAX_METRICS} ค่า` : undefined}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-all flex items-center justify-between ${
                    atCap
                      ? 'text-gray-700 opacity-40 cursor-not-allowed'
                      : on
                        ? 'bg-white/10 text-white'
                        : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  <span className={`flex items-center gap-2 ${on ? 'font-medium' : ''}`}>
                    <span>{m.icon}</span>
                    {m.label}
                  </span>
                  <span className={`w-2 h-2 rounded-full ${on ? 'bg-green-400' : 'bg-gray-700'}`} />
                </button>
              )
            })}
          </div>

          <div className="mt-4 pt-3 border-t border-gray-800 shrink-0">
            <button
              onClick={resetMetrics}
              className="w-full py-1.5 text-[10px] text-gray-500 hover:text-gray-300"
            >
              Reset to default
            </button>
          </div>
        </div>
      </div>

      {/* Backdrop */}
      {panelOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40"
          onClick={() => setPanelOpen(false)}
        />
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
