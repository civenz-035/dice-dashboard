import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  clearSimSession,
  fmtMoney,
  loadFusionConfig,
  loadSimSession,
  saveSimSession,
  SIM_SESSION_SYNC_EVENT,
  type SimSessionRoll,
  type SimSessionSnapshot,
} from '../lib/fusion'
import BetInfoModal from './BetInfoModal'

type Filter = 'ALL' | 'LIVE' | 'SIM'

interface HistoryRow {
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
  roll?: number
  payout?: number
  conLoss?: number
  betId?: string
  nonce?: number
  currency?: string
}

interface RawLiveRecord extends Partial<HistoryRow> {
  win?: boolean
  id?: string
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

const EMPTY_SUMMARY: SessionSummary = {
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

const tsOf = (value: string | undefined): number => {
  const t = new Date(value ?? '').getTime()
  return Number.isNaN(t) ? 0 : t
}

/** Newest first; ties broken by round number high → low. */
const byNewest = (a: HistoryRow, b: HistoryRow): number => {
  const ta = tsOf(a.timestamp)
  const tb = tsOf(b.timestamp)
  if (ta !== tb) return tb - ta
  return (b.round ?? 0) - (a.round ?? 0)
}

function summarizeRecords(records: HistoryRow[]): SessionSummary {
  if (records.length === 0) return { ...EMPTY_SUMMARY }

  // Sort chronologically to calculate streaks and latest state accurately.
  const chrono = [...records].sort((a, b) => {
    const ta = tsOf(a.timestamp)
    const tb = tsOf(b.timestamp)
    if (ta !== tb) return ta - tb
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

function summarizeSimRolls(
  rolls: SimSessionRoll[],
): Pick<SimSessionSnapshot, 'vault' | 'currentBalance' | 'maxWinStreak' | 'maxLossStreak'> {
  const chrono = [...rolls].sort((a, b) => {
    const ta = tsOf(a.timestamp)
    const tb = tsOf(b.timestamp)
    if (ta !== tb) return ta - tb
    return (a.round ?? 0) - (b.round ?? 0)
  })
  let curWin = 0
  let curLoss = 0
  let maxWinStreak = 0
  let maxLossStreak = 0
  for (const r of chrono) {
    if (r.won) {
      curWin += 1
      curLoss = 0
      if (curWin > maxWinStreak) maxWinStreak = curWin
    } else {
      curLoss += 1
      curWin = 0
      if (curLoss > maxLossStreak) maxLossStreak = curLoss
    }
  }
  const latest = chrono[chrono.length - 1]
  return {
    vault: Number(latest?.vault ?? 0),
    currentBalance: Number(latest?.balance ?? 0),
    maxWinStreak,
    maxLossStreak,
  }
}

const shortTime = (timestamp: string): string => {
  const d = new Date(timestamp)
  if (Number.isNaN(d.getTime())) return timestamp || '—'
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

const fullTime = (timestamp: string): string => {
  const d = new Date(timestamp)
  if (Number.isNaN(d.getTime())) return timestamp || '—'
  return d.toLocaleString()
}

const signed = (v: number, digits = 4) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(digits)}`

const HistoryPanel = () => {
  const [filter, setFilter] = useState<Filter>('ALL')
  const [liveHistory, setLiveHistory] = useState<RawLiveRecord[]>([])
  const [simSession, setSimSession] = useState<SimSessionSnapshot | null>(() => loadSimSession())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [detail, setDetail] = useState<HistoryRow | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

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
      const list: RawLiveRecord[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.history)
          ? data.history
          : []
      list.sort((a, b) => {
        const ta = tsOf(b.timestamp)
        const tb = tsOf(a.timestamp)
        if (ta !== tb) return ta - tb
        return (b.round ?? 0) - (a.round ?? 0)
      })
      setLiveHistory(list)
    } catch {
      if (!silent) setError('Cannot reach /api/fusion/history/mode/LIVE')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  // Subscribe to SIM session updates from FusionMonitor (and our own deletes).
  useEffect(() => {
    const onSimUpdate = (ev: Event) => {
      const detailEvent = (ev as CustomEvent<SimSessionSnapshot | null>).detail
      setSimSession(detailEvent ?? loadSimSession())
    }
    window.addEventListener(SIM_SESSION_SYNC_EVENT, onSimUpdate)
    return () => window.removeEventListener(SIM_SESSION_SYNC_EVENT, onSimUpdate)
  }, [])

  // Initial load + live polling whenever the filter includes LIVE records.
  const showLive = filter !== 'SIM'
  useEffect(() => {
    if (!showLive) {
      setError(null)
      return
    }
    void loadLiveHistory(false)
    const timer = window.setInterval(() => {
      void loadLiveHistory(true)
    }, 2000)
    return () => window.clearInterval(timer)
  }, [showLive, loadLiveHistory])

  // Esc closes the BET INFORMATION modal.
  useEffect(() => {
    if (!detail) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetail(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detail])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!confirmClear) return
    const timer = window.setTimeout(() => setConfirmClear(false), 4000)
    return () => window.clearTimeout(timer)
  }, [confirmClear])

  const simRows: HistoryRow[] = useMemo(() => {
    const cur = (loadFusionConfig().currency || 'pol').toUpperCase()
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
      roll: r.roll,
      conLoss: r.conLoss,
      currency: cur,
    }))
  }, [simSession])

  const liveRows: HistoryRow[] = useMemo(
    () =>
      liveHistory.map((r) => ({
        id: String(r.id ?? ''),
        timestamp: String(r.timestamp ?? ''),
        mode: 'LIVE' as const,
        balance: Number(r.balance ?? 0),
        bet: Number(r.bet ?? 0),
        chance: Number(r.chance ?? 0),
        multiplier: Number(r.multiplier ?? 0),
        round: Number(r.round ?? 0),
        won: Boolean(r.won ?? r.win),
        pnl: Number(r.pnl ?? 0),
        vault: r.vault !== undefined ? Number(r.vault) : undefined,
        betId: r.betId || undefined,
        nonce: r.nonce !== undefined ? Number(r.nonce) : undefined,
        currency: r.currency ? String(r.currency).toUpperCase() : undefined,
      })),
    [liveHistory],
  )

  const rows: HistoryRow[] = useMemo(() => {
    const sim = filter === 'ALL' || filter === 'SIM' ? simRows : []
    const live = filter === 'ALL' || filter === 'LIVE' ? liveRows : []
    return [...sim, ...live].sort(byNewest)
  }, [filter, simRows, liveRows])

  const summary: SessionSummary = useMemo(() => summarizeRecords(rows), [rows])

  const displayCurrency = useMemo(() => {
    const first = rows.find((r) => r.currency)?.currency
    return first || (loadFusionConfig().currency || 'POL').toUpperCase()
  }, [rows])

  const removeRow = async (row: HistoryRow): Promise<boolean> => {
    setError(null)
    setNotice(null)

    if (row.mode === 'SIM') {
      if (!simSession) return true
      const nextRolls = simSession.rolls.filter((r) => r.id !== row.id)
      if (nextRolls.length === 0) {
        clearSimSession()
        setSimSession(null)
        setNotice(`ลบ SIM record #${row.round} แล้ว — ไม่มี record เหลือ`)
        return true
      }
      const stats = summarizeSimRolls(nextRolls)
      const next: SimSessionSnapshot = {
        ...simSession,
        rolls: nextRolls,
        totalRounds: Math.max(0, (simSession.totalRounds || simSession.rolls.length) - 1),
        wins: Math.max(0, (simSession.wins || 0) - (row.won ? 1 : 0)),
        losses: Math.max(0, (simSession.losses || 0) - (row.won ? 0 : 1)),
        wagered: Math.max(0, (simSession.wagered || 0) - row.bet),
        profit: (simSession.profit || 0) - row.pnl,
        ...stats,
      }
      saveSimSession(next)
      setSimSession(next)
      setNotice(`ลบ SIM record #${row.round} แล้ว`)
      return true
    }

    setBusyId(row.id)
    try {
      const res = await fetch(`/api/fusion/history/${encodeURIComponent(row.id)}`, {
        method: 'DELETE',
      })
      const text = await res.text()
      let data: { ok?: boolean; error?: string } | null = null
      try {
        data = text ? JSON.parse(text) : null
      } catch {
        /* non-JSON reply */
      }
      if (!res.ok || data?.ok === false) {
        setError(data?.error || `Delete failed (HTTP ${res.status})`)
        return false
      }
      setLiveHistory((prev) => prev.filter((r) => String(r.id) !== row.id))
      setNotice(`ลบ LIVE record #${row.round} แล้ว`)
      return true
    } catch {
      setError('Cannot reach /api/fusion/history/{id} — ลบรายการ LIVE ไม่สำเร็จ')
      return false
    } finally {
      setBusyId(null)
    }
  }

  const resetSession = async () => {
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    setConfirmClear(false)
    const scopeLabel = filter === 'ALL' ? 'ALL SIM + LIVE' : filter
    setError(null)
    setNotice(null)

    if (filter !== 'LIVE') {
      clearSimSession()
      setSimSession(null)
    }
    if (filter !== 'SIM') {
      try {
        const response = await fetch('/api/fusion/history/clear', { method: 'POST' })
        const text = await response.text()
        let data: { ok?: boolean; error?: string } | null = null
        try {
          data = text ? JSON.parse(text) : null
        } catch {
          /* non-JSON reply */
        }
        if (response.ok && data?.ok !== false) {
          setLiveHistory([])
        } else {
          setError(data?.error || `Clear LIVE failed (HTTP ${response.status})`)
          return
        }
      } catch {
        setError('Cannot reach /api/fusion/history/clear — ล้างรายการ LIVE ไม่สำเร็จ')
        return
      }
    }
    setNotice(`ล้างประวัติ ${scopeLabel} แล้ว`)
  }

  const replayInSim = (row: HistoryRow) => {
    try {
      localStorage.setItem(
        'dice-lab-replay-request',
        JSON.stringify({
          chance: row.chance,
          bet: row.bet,
          currency: row.currency,
          round: row.round,
          at: Date.now(),
        }),
      )
    } catch {
      /* storage unavailable */
    }
    window.dispatchEvent(new CustomEvent('dice-lab-goto-tab', { detail: 'monitor' }))
    window.dispatchEvent(new CustomEvent('dice-lab-replay-sim'))
    setNotice(
      `โหลด Round #${row.round} (${Number(row.chance).toFixed(2)}% · ${fmtMoney(row.bet)} ${displayCurrency}) เข้า Monitor SIM แล้ว`,
    )
  }

  const winRate =
    summary.totalRounds > 0 ? ((summary.wins / summary.totalRounds) * 100).toFixed(1) : '0.0'

  return (
    <div className="w-full max-w-7xl mx-auto px-gutter-md md:px-gutter-lg py-gutter-lg flex flex-col gap-gutter-lg">
      {/* Page Header + Mode Filters + Clear All */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-neon-gold">Bet History</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">
            Up to 1,000 recent SIM and LIVE bet records with client-side mode filtering.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          {/* Mode Filter Chips */}
          <div
            role="group"
            aria-label="Filter history by mode"
            className="flex items-center gap-gutter-xs p-gutter-xs rounded-lg bg-dark-surface-container border border-dark-outline-variant"
          >
            {(['ALL', 'LIVE', 'SIM'] as const).map((m) => {
              const active = filter === m
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(m)
                    setDetail(null)
                    setNotice(null)
                    setConfirmClear(false)
                  }}
                  className={`px-gutter-md py-gutter-xs rounded font-body text-label-lg transition-colors duration-state-change ${
                    active
                      ? 'bg-neon-gold text-on-neon-gold'
                      : 'bg-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {m}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => void resetSession()}
            className={`inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-lg border font-body text-label-lg transition-colors duration-state-change ${
              confirmClear
                ? 'bg-neon-gold text-on-neon-gold border-neon-gold'
                : 'bg-dark-danger-container text-dark-on-danger-container border-dark-danger hover:brightness-110'
            }`}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              delete_forever
            </span>
            <span>
              {confirmClear
                ? 'Confirm Clear?'
                : filter === 'ALL'
                  ? 'Clear All'
                  : filter === 'SIM'
                    ? 'Clear SIM'
                    : 'Clear LIVE'}
            </span>
          </button>
        </div>
      </div>

      {/* Session Summary Strip */}
      <section aria-label="Session Summary" className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-gutter-md">
        <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Total Rounds</span>
          <span className="font-mono text-mono-md text-dark-on-surface tabular-nums">
            {summary.totalRounds.toLocaleString()}
          </span>
        </div>
        <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Win / Loss</span>
          <span className="font-mono text-mono-md text-dark-on-surface tabular-nums">
            <span className="text-dark-success">{summary.wins}W</span>
            <span className="text-dark-on-surface-variant"> / </span>
            <span className="text-dark-danger">{summary.losses}L</span>
          </span>
        </div>
        <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Total Wagered</span>
          <span className="font-mono text-mono-md text-dark-on-surface tabular-nums">
            {fmtMoney(summary.wagered)} {displayCurrency}
          </span>
        </div>
        <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Net Profit</span>
          <span
            className={`font-mono text-mono-md tabular-nums ${
              summary.profit >= 0 ? 'text-dark-success' : 'text-dark-danger'
            }`}
          >
            {signed(summary.profit)} {displayCurrency}
          </span>
        </div>
        <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Vault</span>
          <span className="font-mono text-mono-md text-dark-primary tabular-nums">
            {fmtMoney(summary.vault)} {displayCurrency}
          </span>
        </div>
        <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Max Streaks</span>
          <span className="font-mono text-mono-md text-neon-gold tabular-nums">
            {summary.maxWinStreak}W / {summary.maxLossStreak}L
          </span>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-dark-danger-container text-dark-on-danger-container border border-dark-danger px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md"
        >
          <div className="flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined" aria-hidden="true">
              error
            </span>
            <span className="font-body text-body-md">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="hover:opacity-80"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-lg bg-dark-success-container text-dark-on-success-container border border-dark-success px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md"
        >
          <div className="flex items-center gap-gutter-sm">
            <span
              className="material-symbols-outlined"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              check_circle
            </span>
            <span className="font-body text-body-md">{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-80"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
      )}

      {/* History Table */}
      <section
        aria-label="Bet Records Table"
        className="rounded-xl bg-dark-surface-container border border-dark-outline-variant overflow-hidden flex flex-col"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-dark-outline-variant bg-dark-surface-container-low text-dark-on-surface-variant">
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Timestamp</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Mode</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Round</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Bet</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Chance</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Mult</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase">Outcome</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">PnL</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Balance</th>
                <th className="px-gutter-md py-gutter-sm font-body text-label-sm uppercase text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-outline-variant font-mono text-mono-sm tabular-nums">
              {rows.map((r) => (
                <tr
                  key={`${r.mode}-${r.id}`}
                  tabIndex={0}
                  onClick={() => setDetail(r)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setDetail(r)
                    }
                  }}
                  title={`#${r.round} · ${r.won ? 'WON' : 'LOSS'} · คลิกดู BET INFORMATION`}
                  className="cursor-pointer hover:bg-dark-surface-container-high focus-visible:bg-dark-surface-container-high focus-visible:outline-none transition-colors duration-state-change"
                >
                  <td
                    className="px-gutter-md py-gutter-sm text-dark-on-surface-variant whitespace-nowrap"
                    title={fullTime(r.timestamp)}
                  >
                    {shortTime(r.timestamp)}
                  </td>
                  <td className="px-gutter-md py-gutter-sm">
                    <span
                      className={`px-gutter-sm py-gutter-xs rounded font-body text-label-sm ${
                        r.mode === 'LIVE'
                          ? 'bg-dark-primary-container text-dark-on-primary-container'
                          : 'bg-dark-surface-container-highest text-dark-on-surface'
                      }`}
                    >
                      {r.mode}
                    </span>
                  </td>
                  <td className="px-gutter-md py-gutter-sm">#{r.round}</td>
                  <td className="px-gutter-md py-gutter-sm text-right">{fmtMoney(r.bet)}</td>
                  <td className="px-gutter-md py-gutter-sm text-right">{Number(r.chance ?? 0).toFixed(2)}%</td>
                  <td className="px-gutter-md py-gutter-sm text-right">
                    {Number(r.multiplier ?? 0).toFixed(2)}x
                  </td>
                  <td className="px-gutter-md py-gutter-sm">
                    <span
                      className={`px-gutter-sm py-gutter-xs rounded-full font-body text-label-sm ${
                        r.won
                          ? 'bg-dark-success-container text-dark-on-success-container'
                          : 'bg-dark-danger-container text-dark-on-danger-container'
                      }`}
                    >
                      {r.won ? 'WON' : 'LOST'}
                    </span>
                  </td>
                  <td
                    className={`px-gutter-md py-gutter-sm text-right ${
                      r.pnl >= 0 ? 'text-dark-success' : 'text-dark-danger'
                    }`}
                  >
                    {r.pnl >= 0 ? '+' : '-'}
                    {fmtMoney(Math.abs(r.pnl))}
                  </td>
                  <td className="px-gutter-md py-gutter-sm text-right">{fmtMoney(r.balance)}</td>
                  <td className="px-gutter-md py-gutter-sm text-right">
                    <div className="inline-flex items-center gap-gutter-xs">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setDetail(r)
                        }}
                        className="text-neon-gold hover:underline font-body text-label-sm"
                      >
                        Detail
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void removeRow(r)
                        }}
                        disabled={busyId === r.id}
                        aria-label={`Delete record ${r.round}`}
                        title="ลบ record นี้"
                        className="text-dark-on-surface-variant hover:text-dark-danger disabled:opacity-40 transition-colors"
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          {busyId === r.id ? 'hourglass_top' : 'delete'}
                        </span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {rows.length === 0 && (
          <div className="p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-dark-on-surface-variant" aria-hidden="true">
              {loading && showLive ? 'progress_activity' : 'inbox'}
            </span>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              {loading && showLive && liveRows.length === 0
                ? 'Loading LIVE records…'
                : 'No bet records match the selected filter.'}
            </p>
            <p className="font-body text-label-sm text-dark-on-surface-variant">
              {showLive
                ? `Win rate ${winRate}% · Backend records stream in automatically.`
                : 'Run a SIM session in Monitor to stream rolls here.'}
            </p>
          </div>
        )}
      </section>

      {detail && (
        <BetInfoModal
          info={{
            round: detail.round,
            mode: detail.mode,
            win: detail.won,
            roll: detail.roll ?? null,
            chance: detail.chance,
            bet: detail.bet,
            payout: detail.won ? (detail.payout ?? detail.multiplier) : null,
            pnl: detail.pnl,
            balance: detail.balance,
            vault: detail.vault,
            conLoss: detail.conLoss,
            betId: detail.betId,
            nonce: detail.nonce,
          }}
          currency={detail.currency || displayCurrency}
          onClose={() => setDetail(null)}
          onReplay={() => replayInSim(detail)}
          onDelete={() => {
            void removeRow(detail).then((ok) => {
              if (ok) setDetail(null)
            })
          }}
        />
      )}
    </div>
  )
}

export default HistoryPanel
