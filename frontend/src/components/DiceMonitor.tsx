import { useCallback, useEffect, useRef, useState } from 'react'
import { type SimConfig, loadConfig } from '../lib/config'

type Status = 'stopped' | 'running' | 'paused' | 'finished'

type Roll = {
  id: number
  round: number
  roll: number
  win: boolean
  stake: number
  pnl: number
  balance: number
}

type SimEvent = {
  id: number
  kind: 'win' | 'loss' | 'info' | 'stop'
  message: string
  round: number
}

type SimState = {
  round: number
  balance: number
  peak: number
  maxDrawdown: number
  wins: number
  losses: number
  bet: number
  equity: number[]
  rolls: Roll[]
  events: SimEvent[]
  lastRoll: Roll | null
  reason: string | null
}

const emptyState = (config: SimConfig): SimState => ({
  round: 0,
  balance: config.balance,
  peak: config.balance,
  maxDrawdown: 0,
  wins: 0,
  losses: 0,
  bet: config.baseBet,
  equity: [config.balance],
  rolls: [],
  events: [],
  lastRoll: null,
  reason: null,
})

let eventId = 0

const pushEvent = (kind: SimEvent['kind'], message: string, round: number): SimEvent => ({
  id: ++eventId,
  kind,
  message,
  round,
})

const DiceMonitor = () => {
  const [config, setConfig] = useState<SimConfig>(() => loadConfig())
  const [status, setStatus] = useState<Status>('stopped')
  const [state, setState] = useState<SimState>(() => emptyState(loadConfig()))
  const [stopOnHitArmed, setStopOnHitArmed] = useState(false)
  const [speed, setSpeed] = useState(2)
  const [fullscreen, setFullscreen] = useState(false)

  const wrapRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const simRef = useRef<SimState>(emptyState(config))
  const configRef = useRef<SimConfig>(config)
  const stopOnHitRef = useRef(false)
  const statusRef = useRef<Status>('stopped')

  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  const publish = () => {
    const s = simRef.current
    setState({
      ...s,
      equity: [...s.equity],
      rolls: [...s.rolls],
      events: [...s.events],
    })
  }

  const finish = useCallback((reason: string) => {
    clearTimer()
    statusRef.current = 'finished'
    setStatus('finished')
    const s = simRef.current
    s.reason = reason
    s.events = [pushEvent('stop', reason, s.round), ...s.events].slice(0, 30)
    publish()
  }, [])

  const step = useCallback(() => {
    const cfg = configRef.current
    const s = simRef.current

    if (s.round >= cfg.rounds) return finish('rounds completed')
    if (s.bet > s.balance) return finish('insufficient balance')

    const roll = Math.random() * 100
    const win = roll < cfg.chance
    const stake = Math.min(s.bet, s.balance)
    const pnl = win ? stake * (cfg.multiplier - 1) : -stake

    s.round += 1
    s.balance += pnl
    if (win) s.wins += 1
    else s.losses += 1

    const record: Roll = {
      id: ++eventId,
      round: s.round,
      roll,
      win,
      stake,
      pnl,
      balance: s.balance,
    }
    s.lastRoll = record
    s.rolls = [record, ...s.rolls].slice(0, 60)

    if (s.equity.length < 6000) s.equity.push(s.balance)

    // bet progression
    let nextBet = cfg.baseBet
    if (cfg.martingale) nextBet = win ? cfg.baseBet : stake * 2
    else if (cfg.mode.startsWith('1')) nextBet = win ? cfg.baseBet : stake * 1.5
    else if (cfg.mode.startsWith('3')) nextBet = win ? cfg.baseBet : Math.min(stake * 1.5, s.balance * 0.1)
    else if (cfg.mode.startsWith('5')) nextBet = win ? cfg.baseBet : stake * 1.2
    if (cfg.wagerLimit > 0) nextBet = Math.min(nextBet, cfg.wagerLimit)
    s.bet = Math.max(0.01, nextBet)

    s.peak = Math.max(s.peak, s.balance)
    s.maxDrawdown = Math.max(s.maxDrawdown, ((s.peak - s.balance) / s.peak) * 100)

    const profit = s.balance - cfg.balance
    if (stopOnHitRef.current && win) return finish('stop on hit')
    if (cfg.stopOnProfit > 0 && profit >= cfg.stopOnProfit) return finish('profit target')
    if (cfg.stopOnLoss > 0 && -profit >= cfg.stopOnLoss) return finish('loss limit')
    if (s.round >= cfg.rounds) return finish('rounds completed')
    return undefined
  }, [finish])

  const startTimer = useCallback(() => {
    clearTimer()
    timerRef.current = setInterval(() => {
      for (let i = 0; i < speed; i += 1) {
        step()
        if (statusRef.current !== 'running') break
      }
      publish()
    }, 90)
  }, [speed, step])

  const start = useCallback(() => {
    const fresh = loadConfig()
    configRef.current = fresh
    setConfig(fresh)
    simRef.current = emptyState(fresh)
    stopOnHitRef.current = false
    setStopOnHitArmed(false)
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
    statusRef.current = 'stopped'
    setStatus('stopped')
    simRef.current.reason = 'manual stop'
    publish()
  }

  const toggleStopOnHit = () => {
    setStopOnHitArmed((prev) => {
      const next = !prev
      stopOnHitRef.current = next
      return next
    })
  }

  const toggleFullscreen = async () => {
    const el = wrapRef.current
    if (!el) return
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen()
        setFullscreen(true)
      } else {
        await document.exitFullscreen()
        setFullscreen(false)
      }
    } catch {
      /* fullscreen blocked */
    }
  }

  useEffect(() => {
    const onFsChange = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFsChange)
    return () => {
      clearTimer()
      document.removeEventListener('fullscreenchange', onFsChange)
    }
  }, [])

  useEffect(() => {
    if (statusRef.current === 'running') startTimer()
  }, [speed, startTimer])

  // Keyboard shortcuts (active while this tab is mounted)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return

      if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault()
        e.stopPropagation()
        if (statusRef.current === 'running') pause()
        else resume()
        return
      }

      switch (e.key.toLowerCase()) {
        case 's':
          start()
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
  }, [start])

  const cfg = config
  const profit = state.balance - cfg.balance
  const total = state.wins + state.losses
  const winRate = total > 0 ? (state.wins / total) * 100 : 0
  const progress = cfg.rounds > 0 ? Math.min(100, (state.round / cfg.rounds) * 100) : 0

  const equity = state.equity
  const minEq = equity.length ? Math.min(...equity) : cfg.balance
  const maxEq = equity.length ? Math.max(...equity) : cfg.balance
  const span = maxEq - minEq || 1
  const points = equity
    .map((v, i) => {
      const x = equity.length > 1 ? (i / (equity.length - 1)) * 100 : 0
      const y = 100 - ((v - minEq) / span) * 100
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
  const startY = 100 - ((cfg.balance - minEq) / span) * 100

  const statusColor =
    status === 'running' ? 'bg-success animate-pulse' :
    status === 'paused' ? 'bg-warning' :
    status === 'finished' ? 'bg-accent' : 'bg-muted'

  const statusLabel =
    status === 'running' ? 'LIVE' :
    status === 'paused' ? 'PAUSED' :
    status === 'finished' ? 'DONE' : 'IDLE'

  const last = state.lastRoll
  const rollPct = last ? Math.min(100, Math.max(0, last.roll)) : 0

  return (
    <div
      ref={wrapRef}
      className={`flex flex-col h-full min-h-0 gap-2 ${fullscreen ? 'bg-background p-3' : ''}`}
    >
      {/* ── compact top bar ── */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-bold">📊 Live Monitor</span>
        <span className="flex items-center gap-1.5 text-[10px] font-mono bg-surface border border-border rounded-full px-2 py-0.5">
          <span className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
          {statusLabel}
        </span>
        <span className="text-[10px] font-mono text-muted truncate">
          {cfg.mode} · {cfg.chance}% · {cfg.multiplier}x
        </span>
        {state.reason && status === 'finished' && (
          <span className="text-[10px] text-muted bg-surface border border-border rounded-full px-2 py-0.5">
            {state.reason}
          </span>
        )}
        <div className="flex-1" />

        {/* compact controls */}
        <button
          onClick={status === 'running' ? pause : resume}
          disabled={status === 'stopped' || status === 'finished'}
          className={`btn text-[11px] px-2.5 py-1 disabled:opacity-35 ${status === 'running' ? 'btn-danger' : 'btn-primary'}`}
        >
          {status === 'running' ? '⏸ Pause' : '▶ Resume'}
        </button>
        <button onClick={start} className="btn btn-run text-[11px] px-2.5 py-1">
          🚀 {status === 'stopped' ? 'Run' : 'Restart'}
        </button>
        <button
          onClick={stop}
          disabled={status === 'stopped' || status === 'finished'}
          className="btn btn-danger text-[11px] px-2.5 py-1 disabled:opacity-35"
        >
          ⏹ Stop
        </button>
        <button
          onClick={toggleStopOnHit}
          className={`btn text-[11px] px-2.5 py-1 ${stopOnHitArmed ? 'bg-gradient-to-br from-warning to-orange-500 border-0 text-on-neon-gold' : ''}`}
        >
          🎯 {stopOnHitArmed ? 'Armed' : 'Stop on Hit'}
        </button>

        <div className="flex items-center gap-0.5 bg-surface border border-border rounded-full px-1 py-0.5">
          {[1, 2, 5, 10].map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${speed === s ? 'bg-accent text-on-neon-gold' : 'text-muted hover:text-text'}`}
            >
              {s}x
            </button>
          ))}
        </div>

        <button onClick={toggleFullscreen} className="btn text-[11px] px-2 py-1" title="Fullscreen">
          {fullscreen ? '🗗' : '⛶'}
        </button>
      </div>

      {/* progress line */}
      <div className="h-1 rounded-full bg-surface overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent to-success transition-[width] duration-200"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* ── KPI chips ── */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { l: 'Balance', v: `$${state.balance.toFixed(2)}`, t: profit >= 0 ? 'text-success' : 'text-danger' },
          { l: 'P/L', v: `${profit >= 0 ? '+' : '-'}$${Math.abs(profit).toFixed(2)}`, t: profit >= 0 ? 'text-success' : 'text-danger' },
          { l: 'Win', v: `${winRate.toFixed(1)}%`, t: winRate >= 50 ? 'text-success' : 'text-warning' },
          { l: 'W/L', v: `${state.wins}/${state.losses}`, t: 'text-text' },
          { l: 'Bet', v: `$${state.bet.toFixed(2)}`, t: 'text-accent' },
          { l: 'Round', v: `${state.round}/${cfg.rounds}`, t: 'text-text' },
          { l: 'Peak', v: `$${state.peak.toFixed(2)}`, t: 'text-accent2' },
          { l: 'DD', v: `${state.maxDrawdown.toFixed(1)}%`, t: 'text-danger' },
        ].map((k) => (
          <div
            key={k.l}
            className="flex items-baseline gap-1.5 bg-surface border border-border rounded-md px-2 py-0.5"
          >
            <span className="text-[9px] uppercase tracking-wide text-muted">{k.l}</span>
            <span className={`text-xs font-bold font-mono ${k.t}`}>{k.v}</span>
          </div>
        ))}
      </div>

      {/* ── main: chart + live rolls ── */}
      <div className="grid grid-cols-4 gap-2 flex-1 min-h-0">
        {/* chart */}
        <div className="col-span-3 bg-card border border-border rounded-xl p-2 flex flex-col min-h-0 overflow-hidden">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-wider text-muted">Equity</span>
            <span className="text-[10px] font-mono text-muted">
              ${minEq.toFixed(2)} — ${maxEq.toFixed(2)}
            </span>
          </div>
          <div className="relative flex-1 min-h-0 bg-surface border border-border rounded-lg overflow-hidden">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
              {[0, 20, 40, 60, 80, 100].map((y) => (
                <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="rgb(var(--dl-dark-outline-variant))" strokeOpacity="0.6" strokeWidth="0.25" />
              ))}
              <line x1="0" y1={startY} x2="100" y2={startY} stroke="rgb(var(--dl-dark-outline))" strokeOpacity="0.6" strokeWidth="0.3" strokeDasharray="1.5 1.5" />
              {equity.length > 1 && (
                <>
                  <polyline
                    points={`0 100 ${points} 100 100`}
                    fill="rgb(var(--dl-neon-gold))"
                    fillOpacity="0.12"
                    stroke="none"
                  />
                  <polyline
                    points={points}
                    fill="none"
                    stroke="rgb(var(--dl-neon-gold))"
                    strokeWidth="1.4"
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </>
              )}
            </svg>
            {equity.length <= 1 && (
              <div className="absolute inset-0 grid place-items-center text-[11px] text-muted">
                กด 🚀 Run เพื่อเริ่มจำลอง
              </div>
            )}
          </div>
        </div>

        {/* live roll column */}
        <div className="col-span-1 bg-card border border-border rounded-xl p-2 flex flex-col min-h-0 overflow-hidden">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-wider text-muted">Live Roll</span>
            <span className="text-[10px] font-mono text-muted">last 60</span>
          </div>

          {/* big last roll */}
          <div
            className={`rounded-lg border px-2 py-2 mb-2 text-center ${
              last ? (last.win ? 'border-success/40 bg-success/10' : 'border-danger/40 bg-danger/10') : 'border-border bg-surface'
            }`}
          >
            <div className={`font-mono font-black leading-none ${last ? (last.win ? 'text-success' : 'text-danger') : 'text-muted'}`}
                 style={{ fontSize: 'clamp(1.6rem, 4vw, 2.6rem)' }}>
              {last ? last.roll.toFixed(2) : '--.--'}
            </div>
            <div className="text-[10px] font-mono text-muted mt-1">
              {last ? (
                <>
                  #{last.round} · {last.win ? 'WIN' : 'LOSS'} · {last.pnl >= 0 ? '+' : '-'}${Math.abs(last.pnl).toFixed(2)}
                </>
              ) : (
                'waiting…'
              )}
            </div>
            {/* threshold bar */}
            <div className="relative h-1.5 mt-2 rounded-full bg-border overflow-hidden">
              <div className="absolute inset-y-0 left-0 bg-success/60" style={{ width: `${cfg.chance}%` }} />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-dark-on-surface"
                style={{ left: `${rollPct}%` }}
              />
            </div>
          </div>

          {/* roll list */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5">
            {state.rolls.length === 0 && (
              <div className="text-[10px] text-muted text-center py-3">ยังไม่มี roll</div>
            )}
            {state.rolls.map((r) => (
              <div
                key={r.id}
                className={`flex items-center justify-between gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                  r.win ? 'border-success/25 bg-success/5' : 'border-danger/25 bg-danger/5'
                }`}
              >
                <span className="text-muted w-9 shrink-0">#{r.round}</span>
                <span className={r.win ? 'text-success' : 'text-danger'}>{r.roll.toFixed(2)}</span>
                <span className="text-muted">${r.stake.toFixed(2)}</span>
                <span className={`${r.pnl >= 0 ? 'text-success' : 'text-danger'} text-right`}>
                  {r.pnl >= 0 ? '+' : '-'}{Math.abs(r.pnl).toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default DiceMonitor
