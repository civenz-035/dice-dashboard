import { useEffect, useState } from 'react'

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

const HistoryPanel = () => {
  const [betHistory, setBetHistory] = useState<BetRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'ALL' | 'SIM' | 'LIVE'>('ALL')

  const loadHistory = async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch('/api/fusion/history', { cache: 'no-store' })
      if (!response.ok) {
        setError(`API returned HTTP ${response.status}`)
        setBetHistory([])
        return
      }
      const data = await response.json()
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.history)
          ? data.history
          : []
      setBetHistory(list)
    } catch {
      setError('Cannot reach /api/fusion/history')
      setBetHistory([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadHistory()
  }, [])

  const formatTimestamp = (timestamp: string) => {
    const d = new Date(timestamp)
    return Number.isNaN(d.getTime()) ? timestamp : d.toLocaleString()
  }

  const resetSession = async () => {
    if (
      !window.confirm(
        'Clear all bet history and reset session? This cannot be undone.',
      )
    ) {
      return
    }
    try {
      const response = await fetch('/api/fusion/reset', { method: 'POST' })
      if (response.ok) {
        setBetHistory([])
      } else {
        setError(`Reset failed (HTTP ${response.status})`)
      }
    } catch {
      setError('Failed to reset session')
    }
  }

  const filtered =
    filter === 'ALL' ? betHistory : betHistory.filter((r) => r.mode === filter)
  const hasVault = filtered.some((r) => r.vault !== undefined)

  return (
    <div className="h-full flex flex-col gap-3 overflow-hidden">
      <div className="bg-surface border border-border rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-bold text-text">📚 Bet History</h2>
          <span className="text-[11px] font-mono text-muted bg-background border border-border rounded-full px-2.5 py-0.5">
            {filtered.length} records
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-background border border-border rounded-lg p-0.5">
            {(['ALL', 'SIM', 'LIVE'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFilter(m)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  filter === m
                    ? 'bg-accent text-white'
                    : 'text-muted hover:text-text'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadHistory()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-background border border-border text-muted hover:text-text hover:border-accent/50 transition-colors"
          >
            ↻ Refresh
          </button>

          <button
            type="button"
            onClick={() => void resetSession()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25 transition-colors"
          >
            Reset Session
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl px-4 py-2 text-xs shrink-0">
          ⚠ {error}
        </div>
      )}

      <div className="flex-1 min-h-0 bg-surface border border-border rounded-xl overflow-hidden flex flex-col">
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-muted text-xs">
            Loading bet history…
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-muted gap-1 p-6">
            <div className="text-2xl">📭</div>
            <div className="text-xs font-medium text-text">No bet history available</div>
            <div className="text-[11px] text-muted">
              Run a session in Monitor to record rolls here.
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-auto">
            <table className="w-full text-xs font-mono border-collapse">
              <thead className="sticky top-0 bg-card border-b border-border text-[10px] uppercase tracking-wider text-muted">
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
                {filtered.map((r) => (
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
