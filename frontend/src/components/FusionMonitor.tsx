import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type FusionConfig,
  type FusionState,
  createFusionState,
  fmtMoney,
  fusionTotalPnl,
  loadFusionConfig,
  stepFusion,
} from '../lib/fusion'

type Status = 'stopped' | 'running' | 'paused' | 'finished'

const FusionMonitor = () => {
  const [config, setConfig] = useState<FusionConfig>(() => loadFusionConfig())
  const [status, setStatus] = useState<Status>('stopped')
  const [state, setState] = useState<FusionState>(() => createFusionState(loadFusionConfig()))
  const [speed, setSpeed] = useState(2)

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const simRef = useRef<FusionState>(createFusionState(config))
  const configRef = useRef<FusionConfig>(config)
  const statusRef = useRef<Status>('stopped')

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

  const finish = useCallback((reason: string) => {
    clearTimer()
    statusRef.current = 'finished'
    setStatus('finished')
    simRef.current.reason = reason
    publish()
  }, [])

  const tick = useCallback(() => {
    const s = simRef.current
    const cfg = configRef.current
    const reason = stepFusion(s, cfg)
    if (reason) finish(reason)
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

  const start = useCallback(() => {
    const fresh = loadFusionConfig()
    configRef.current = fresh
    setConfig(fresh)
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
    statusRef.current = 'stopped'
    setStatus('stopped')
    simRef.current.reason = 'manual stop'
    publish()
  }

  useEffect(() => {
    return () => clearTimer()
  }, [])

  useEffect(() => {
    if (statusRef.current === 'running') startTimer()
  }, [speed, startTimer])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault()
        if (statusRef.current === 'running') pause()
        else resume()
        return
      }
      const k = e.key.toLowerCase()
      if (k === 's') start()
      else if (k === 'x') stop()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [start])

  const cfg = config
  const pnl = fusionTotalPnl(state, cfg)
  const equityTotal = state.balance + state.vault
  const total = state.wins + state.losses
  const winRate = total > 0 ? (state.wins / total) * 100 : 0
  const progress = cfg.maxRounds > 0 ? Math.min(100, (state.round / cfg.maxRounds) * 100) : 0
  const wagerProgress = cfg.wagerTarget > 0 ? Math.min(100, (state.wagered / cfg.wagerTarget) * 100) : 0

  const equity = state.equity
  const minEq = equity.length ? Math.min(...equity) : cfg.startBalance
  const maxEq = equity.length ? Math.max(...equity) : cfg.startBalance
  const span = maxEq - minEq || 1
  const points = equity
    .map((v, i) => {
      const x = equity.length > 1 ? (i / (equity.length - 1)) * 100 : 0
      const y = 100 - ((v - minEq) / span) * 100
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
  const startY = 100 - ((cfg.startBalance - minEq) / span) * 100

  const statusColor =
    status === 'running' ? 'bg-success animate-pulse' :
    status === 'paused' ? 'bg-warning' :
    status === 'finished' ? 'bg-accent' : 'bg-muted'

  const statusLabel =
    status === 'running' ? 'LIVE' :
    status === 'paused' ? 'PAUSED' :
    status === 'finished' ? 'DONE' : 'IDLE'

  const last = state.lastRoll

  return (
    <div className="flex flex-col h-full min-h-0 gap-2">
      {/* top bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-bold">💎 Fusion Bot</span>
        <span className="flex items-center gap-1.5 text-[10px] font-mono bg-surface border border-border rounded-full px-2 py-0.5">
          <span className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
          {statusLabel}
        </span>
        <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
          state.mode === 'WAGER' ? 'border-cyan/40 text-cyan' : 'border-warning/40 text-warning'
        }`}>
          {state.mode}
        </span>
        <span className="text-[10px] font-mono text-muted truncate">
          Mode {cfg.mainMode} · {cfg.enableVault ? 'vault' : 'compound'} · HE {cfg.houseEdge}%
        </span>
        {state.reason && status === 'finished' && (
          <span className="text-[10px] text-muted bg-surface border border-border rounded-full px-2 py-0.5">
            {state.reason}
          </span>
        )}
        <div className="flex-1" />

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
        <div className="flex items-center gap-0.5 bg-surface border border-border rounded-full px-1 py-0.5">
          {[1, 2, 5, 10].map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${speed === s ? 'bg-accent text-white' : 'text-muted hover:text-text'}`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>

      {/* progress */}
      <div className="h-1 rounded-full bg-surface overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent2 to-accent transition-[width] duration-200"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* chips */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { l: 'Balance', v: fmtMoney(state.balance), t: 'text-text' },
          { l: 'Vault', v: fmtMoney(state.vault), t: state.vault > 0 ? 'text-success' : 'text-muted' },
          { l: 'P/L', v: `${pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))}`, t: pnl >= 0 ? 'text-success' : 'text-danger' },
          { l: 'Equity', v: fmtMoney(equityTotal), t: 'text-accent2' },
          { l: 'Win', v: `${winRate.toFixed(1)}%`, t: winRate >= 50 ? 'text-success' : 'text-warning' },
          { l: 'W/L', v: `${state.wins}/${state.losses}`, t: 'text-text' },
          { l: 'Bet', v: fmtMoney(state.nextBet), t: 'text-accent' },
          { l: 'LossMul', v: `${state.lossMul.toFixed(4)}x`, t: 'text-warning' },
          { l: 'Con.Loss', v: `${state.consecutiveLosses}/${state.allowedLosses}`, t: state.consecutiveLosses > 0 ? 'text-danger' : 'text-muted' },
          { l: 'Wagered', v: `${fmtMoney(state.wagered)}/${cfg.wagerTarget}`, t: 'text-cyan' },
          { l: 'Round', v: `${state.round}/${cfg.maxRounds}`, t: 'text-text' },
          { l: 'DD', v: `${state.maxDrawdown.toFixed(1)}%`, t: 'text-danger' },
        ].map((k) => (
          <div key={k.l} className="flex items-baseline gap-1.5 bg-surface border border-border rounded-md px-2 py-0.5">
            <span className="text-[9px] uppercase tracking-wide text-muted">{k.l}</span>
            <span className={`text-xs font-bold font-mono ${k.t}`}>{k.v}</span>
          </div>
        ))}
      </div>

      {/* wager bar (mode 1 only) */}
      {cfg.mainMode === 1 && (
        <div className="flex items-center gap-2">
          <span className="text-[9px] uppercase text-muted w-14 shrink-0">Wager</span>
          <div className="flex-1 h-1.5 rounded-full bg-surface overflow-hidden">
            <div className="h-full bg-cyan/70" style={{ width: `${wagerProgress}%` }} />
          </div>
          <span className="text-[9px] font-mono text-muted shrink-0">{wagerProgress.toFixed(0)}%</span>
        </div>
      )}

      {/* main */}
      <div className="grid grid-cols-4 gap-2 flex-1 min-h-0">
        <div className="col-span-3 bg-card border border-border rounded-xl p-2 flex flex-col min-h-0 overflow-hidden">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-wider text-muted">Equity (balance + vault)</span>
            <span className="text-[10px] font-mono text-muted">
              {fmtMoney(minEq)} — {fmtMoney(maxEq)}
            </span>
          </div>
          <div className="relative flex-1 min-h-0 bg-surface border border-border rounded-lg overflow-hidden">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
              {[0, 20, 40, 60, 80, 100].map((y) => (
                <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="rgba(99,120,200,0.15)" strokeWidth="0.25" />
              ))}
              <line x1="0" y1={startY} x2="100" y2={startY} stroke="rgba(125,138,165,0.5)" strokeWidth="0.3" strokeDasharray="1.5 1.5" />
              {equity.length > 1 && (
                <>
                  <polyline points={`0,100 ${points} 100,100`} fill="rgba(167,139,250,0.10)" stroke="none" />
                  <polyline
                    points={points}
                    fill="none"
                    stroke="#a78bfa"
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
                กด 🚀 Run เพื่อเริ่ม fusion bot
              </div>
            )}
          </div>
        </div>

        {/* live rolls */}
        <div className="col-span-1 bg-card border border-border rounded-xl p-2 flex flex-col min-h-0 overflow-hidden">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-wider text-muted">Live Roll</span>
            <span className="text-[10px] font-mono text-muted">last 60</span>
          </div>

          <div
            className={`rounded-lg border px-2 py-2 mb-2 text-center ${
              last ? (last.win ? 'border-success/40 bg-success/10' : 'border-danger/40 bg-danger/10') : 'border-border bg-surface'
            }`}
          >
            <div
              className={`font-mono font-black leading-none ${last ? (last.win ? 'text-success' : 'text-danger') : 'text-muted'}`}
              style={{ fontSize: 'clamp(1.5rem, 3.6vw, 2.4rem)' }}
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
                  <span className="text-muted">ch {last.chance.toFixed(2)}% · pay {last.payout.toFixed(2)}x · </span>
                  <span className={last.pnl >= 0 ? 'text-success' : 'text-danger'}>
                    {last.pnl >= 0 ? '+' : '-'}{fmtMoney(Math.abs(last.pnl))}
                  </span>
                </>
              ) : (
                <span className="text-muted">—</span>
              )}
            </div>
          </div>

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
                <span className="text-muted w-8 shrink-0">#{r.round}</span>
                <span className={r.win ? 'text-success' : 'text-danger'}>{r.roll.toFixed(2)}</span>
                <span className={`${r.pnl >= 0 ? 'text-success' : 'text-danger'} text-right flex-1`}>
                  {r.pnl >= 0 ? '+' : '-'}{fmtMoney(Math.abs(r.pnl))}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default FusionMonitor
