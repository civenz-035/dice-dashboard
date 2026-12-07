import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  clearSimSession,
  fmtMoney,
  loadSimSession,
  SIM_SESSION_SYNC_EVENT,
  type SimSessionSnapshot,
} from '../lib/fusion'

interface BetRecord {
  id: string
  timestamp: string
  mode: 'SIM' | 'LIVE'
  balance: number
  bet: number
  chance: number
  multiplier: number
  round: number
  won: boolean
  pnl: number
  vault?: number
  profit?: number
  notes?: string
}

interface SessionSummary {
  totalRounds: number
  wins: number
  losses: number
  wagered: number
  profit: number
  vault: number
  currentBalance: number
  maxWinStreak: number
  maxLossStreak: number
}

function summarizeLiveRecords(records: BetRecord[]): SessionSummary {
  if (records.length === 0) {
    return {
      totalRounds: 0,
      wins: 0,
      losses: 0,
      wagered: 0,
      profit: 0,
      vault: 0,
      currentBalance: 0,
      maxWinStreak: 0,
      maxLossStreak: 0,
    }
  }

  // Sort chronologically to calculate streaks and latest state accurately
  const chrono = [...records].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime()
    const tb = new Date(b.timestamp).getTime()
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb
    return (a.round ?? 0) - (b.round ?? 0)
  })

  let wins = 0
  let losses = 0
  let wagered = 0
  let profit = 0
  let curWin = 0
  let curLoss = 0
  let maxWinStreak = 0
  let maxLossStreak = 0

  for (const r of chrono) {
    wagered += Number(r.bet ?? 0)
    profit += Number(r.pnl ?? 0)
    if (r.won) {
      wins += 1
      curWin += 1
      curLoss = 0
      if (curWin > maxWinStreak) maxWinStreak = curWin
    } else {
      losses += 1
      curLoss += 1
      curWin = 0
      if (curLoss > maxLossStreak) maxLossStreak = curLoss
    }
  }

  const latest = chrono[chrono.length - 1]
  return {
    totalRounds: chrono.length,
    wins,
    losses,
    wagered,
    profit,
    vault: Number(latest.vault ?? 0),
    currentBalance: Number(latest.balance ?? 0),
    maxWinStreak,
    maxLossStreak,
  }
}

const HistoryPanel = () => {
  const [mode, setMode] = useState<'SIM' | 'LIVE'>(() => {
    const sim = loadSimSession()
    return sim && sim.rolls.length > 0 ? 'SIM' : 'LIVE'
  })
  const [liveHistory, setLiveHistory] = useState<BetRecord[]>([])
  const [simSession, setSimSession] = useState<SimSessionSnapshot | null>(() => loadSimSession())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [liveFollow, setLiveFollow] = useState(true)

  const loadLiveHistory = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError(null)
    try {
      const response = await fetch('/api/fusion/history/mode/LIVE', { cache: 'no-store' })
      if (!response.ok) {
        if (!silent) setError(`API returned HTTP ${response.status}`)
        return
      }
      const data = await response.json()
      const list: BetRecord[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.history)
          ? data.history
          : []
      // Newest on top so live logs flow downward
      list.sort((a, b) => {
        const ta = new Date(b.timestamp).getTime()
        const tb = new Date(a.timestamp).getTime()
        if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb
        return (b.round ?? 0) - (a.round ?? 0)
      })
      setLiveHistory(list)
    } catch {
      if (!silent) setError('Cannot reach /api/fusion/history/mode/LIVE')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  // Subscribe to live SIM session updates from FusionMonitor
  useEffect(() => {
    const onSimUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<SimSessionSnapshot | null>).detail
      setSimSession(detail ?? loadSimSession())
    }
    window.addEventListener(SIM_SESSION_SYNC_EVENT, onSimUpdate)
    return () => window.removeEventListener(SIM_SESSION_SYNC_EVENT, onSimUpdate)
  }, [])

  // Initial load + live polling for LIVE mode
  useEffect(() => {
    if (mode !== 'LIVE') {
      setError(null)
      return
    }
    void loadLiveHistory(false)
    if (!liveFollow) return
    const timer = window.setInterval(() => {
      void loadLiveHistory(true)
    }, 1500)
    return () => window.clearInterval(timer)
  }, [mode, liveFollow, loadLiveHistory])

  const formatTimestamp = (timestamp: string) => {
    const d = new Date(timestamp)
    return Number.isNaN(d.getTime()) ? timestamp : d.toLocaleString()
  }

  const resetSession = async () => {
    if (
      !window.confirm(
        `Clear ${mode} session history? This cannot be undone.`,
      )
    ) {
      return
    }
    if (mode === 'SIM') {
      clearSimSession()
      setSimSession(null)
      return
    }
    try {
      const response = await fetch('/api/fusion/history/clear', { method: 'POST' })
      if (response.ok) {
        setLiveHistory([])
      } else {
        setError(`Reset failed (HTTP ${response.status})`)
      }
    } catch {
      setError('Failed to reset session')
    }
  }

  const rows: BetRecord[] = useMemo(() => {
    if (mode === 'SIM') {
      return (simSession?.rolls ?? []).map((r) => ({
        id: r.id,
        timestamp: r.timestamp,
        mode: 'SIM' as const,
        balance: r.balance,
        bet: r.bet,
        chance: r.chance,
        multiplier: r.multiplier,
        round: r.round,
        won: r.won,
        pnl: r.pnl,
        vault: r.vault,
      }))
    }
    return liveHistory
  }, [mode, simSession, liveHistory])

  const summary: SessionSummary = useMemo(() => {
    if (mode === 'SIM') {
      if (!simSession) {
        return {
          totalRounds: 0,
          wins: 0,
          losses: 0,
          wagered: 0,
          profit: 0,
          vault: 0,
          currentBalance: 0,
          maxWinStreak: 0,
          maxLossStreak: 0,
        }
      }
      return {
        totalRounds: simSession.totalRounds,
        wins: simSession.wins,
        losses: simSession.losses,
        wagered: simSession.wagered,
        profit: simSession.profit,
        vault: simSession.vault,
        currentBalance: simSession.currentBalance,
        maxWinStreak: simSession.maxWinStreak,
        maxLossStreak: simSession.maxLossStreak,
      }
    }
    return summarizeLiveRecords(liveHistory)
  }, [mode, simSession, liveHistory])

  const winRate =
    summary.totalRounds > 0
      ? ((summary.wins / summary.totalRounds) * 100).toFixed(1)
      : '0.0'

  const hasVault = rows.some((r) => r.vault !== undefined) || summary.vault > 0
  const isLiveStreaming =
    mode === 'SIM'
      ? simSession?.status === 'running'
      : liveFollow

  return (
    <div className="h-full flex flex-col gap-3 overflow-hidden">
      {/* Header Bar */}
      <div className="bg-surface border border-border rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-bold text-text">📚 Live Session History</h2>
          <span className="text-[11px] font-mono text-muted bg-background border border-border rounded-full px-2.5 py-0.5">
            {rows.length} logs
          </span>
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded-full border ${
              isLiveStreaming
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-border bg-background text-muted'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isLiveStreaming ? 'bg-emerald-400 animate-pulse' : 'bg-muted'
              }`}
            />
            {isLiveStreaming ? 'LIVE LOGS' : 'PAUSED'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* SIM / LIVE selector (one at a time) */}
          <div className="flex items-center bg-background border border-border rounded-lg p-0.5">
            {(['SIM', 'LIVE'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-3 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  mode === m
                    ? m === 'LIVE'
                      ? 'bg-red-500 text-white'
                      : 'bg-accent text-white'
                    : 'text-muted hover:text-text'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {mode === 'LIVE' && (
            <button
              type="button"
              onClick={() => setLiveFollow((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                liveFollow
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-border bg-background text-muted hover:text-text'
              }`}
            >
              {liveFollow ? '⏸ Pause Poll' : '▶ Auto Poll'}
            </button>
          )}

          {mode === 'LIVE' && (
            <button
              type="button"
              onClick={() => void loadLiveHistory(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-background border border-border text-muted hover:text-text hover:border-accent/50 transition-colors"
            >
              ↻ Refresh
            </button>
          )}

          <button
            type="button"
            onClick={() => void resetSession()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25 transition-colors"
          >
            Reset Session
          </button>
        </div>
      </div>

      {/* Session Summary Block */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 shrink-0">
        <div className="bg-surface border border-border rounded-xl px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted">Total Round</div>
          <div className="font-mono text-sm font-bold text-text mt-0.5">
            {summary.totalRounds.toLocaleString()}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-xl px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted">Win / Lose</div>
          <div className="font-mono text-sm font-bold mt-0.5 flex items-baseline gap-1.5">
            <span className="text-emerald-400">{summary.wins}</span>
            <span className="text-muted">/</span>
            <span className="text-red-400">{summary.losses}</span>
            <span className="text-[10px] text-muted font-normal">({winRate}%)</span>
          </div>
        </div>

        <div className="bg-surface border border-border rounded-xl px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted">Wagered</div>
          <div className="font-mono text-sm font-bold text-cyan-300 mt-0.5">
            {fmtMoney(summary.wagered)}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-xl px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted">Profit</div>
          <div
            className={`font-mono text-sm font-bold mt-0.5 ${
              summary.profit >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {summary.profit >= 0 ? '+' : '-'}
            {fmtMoney(Math.abs(summary.profit))}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-xl px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted">Vault</div>
          <div className="font-mono text-sm font-bold text-amber-300 mt-0.5">
            {fmtMoney(summary.vault)}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-xl px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted">Current Balance</div>
          <div className="font-mono text-sm font-bold text-text mt-0.5">
            {fmtMoney(summary.currentBalance)}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-xl px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted">Best Win / Lose</div>
          <div className="font-mono text-sm font-bold mt-0.5 flex items-center gap-2">
            <span className="text-emerald-400">W:{summary.maxWinStreak}</span>
            <span className="text-muted">·</span>
            <span className="text-red-400">L:{summary.maxLossStreak}</span>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl px-4 py-2 text-xs shrink-0">
          ⚠ {error}
        </div>
      )}

      {/* Live Logs Table (newest on top, flowing down) */}
      <div className="flex-1 min-h-0 bg-surface border border-border rounded-xl overflow-hidden flex flex-col">
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-muted text-xs">
            Loading {mode} session logs…
          </div>
        ) : rows.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-muted gap-1 p-6">
            <div className="text-2xl">📭</div>
            <div className="text-xs font-medium text-text">No {mode} session logs yet</div>
            <div className="text-[11px] text-muted">
              Run a {mode} session in Monitor to stream live rolls here.
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-auto">
            <table className="w-full text-xs font-mono border-collapse">
              <thead className="sticky top-0 bg-card border-b border-border text-[10px] uppercase tracking-wider text-muted z-10">
                <tr>
                  <th className="text-left px-3 py-2.5">Time</th>
                  <th className="text-left px-3 py-2.5">Mode</th>
                  <th className="text-right px-3 py-2.5">Round</th>
                  <th className="text-right px-3 py-2.5">Bet</th>
                  <th className="text-right px-3 py-2.5">Chance</th>
                  <th className="text-right px-3 py-2.5">Mult</th>
                  <th className="text-center px-3 py-2.5">Result</th>
                  <th className="text-right px-3 py-2.5">P&amp;L</th>
                  <th className="text-right px-3 py-2.5">Balance</th>
                  {hasVault && <th className="text-right px-3 py-2.5">Vault</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="px-3 py-2 text-muted whitespace-nowrap">
                      {formatTimestamp(r.timestamp)}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          r.mode === 'LIVE'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-accent/20 text-accent'
                        }`}
                      >
                        {r.mode}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-muted">#{r.round}</td>
                    <td className="px-3 py-2 text-right text-text">
                      {Number(r.bet ?? 0).toFixed(4)}
                    </td>
                    <td className="px-3 py-2 text-right text-muted">
                      {Number(r.chance ?? 0).toFixed(2)}%
                    </td>
                    <td className="px-3 py-2 text-right text-muted">
                      {Number(r.multiplier ?? 0).toFixed(2)}x
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          r.won
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-red-500/15 text-red-400'
                        }`}
                      >
                        {r.won ? 'WIN' : 'LOSS'}
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-semibold ${
                        r.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {r.pnl >= 0 ? '+' : ''}
                      {Number(r.pnl ?? 0).toFixed(4)}
                    </td>
                    <td className="px-3 py-2 text-right text-text">
                      {Number(r.balance ?? 0).toFixed(4)}
                    </td>
                    {hasVault && (
                      <td className="px-3 py-2 text-right text-amber-300">
                        {r.vault !== undefined ? Number(r.vault).toFixed(4) : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

export default HistoryPanel
