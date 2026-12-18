import { useEffect, useState } from 'react'
import { fmtMoney } from '../lib/fusion'

export type BetInfo = {
  round: number
  mode?: string
  source?: string
  win: boolean
  roll?: number | null
  chance: number
  bet: number
  payout?: number | null
  pnl: number
  balance: number
  vault?: number
  conLoss?: number
  betId?: string
  nonce?: number
}

/**
 * Shared BET INFORMATION card — opened from Monitor rolls and History rows.
 * Layout mirrors the exported `dice_lab_bet_record_detail` / history modal.
 */
const BetInfoModal = ({
  info,
  currency,
  onClose,
  onCopy,
  onReplay,
  onDelete,
}: {
  info: BetInfo
  currency?: string
  onClose: () => void
  onCopy?: () => void
  onReplay?: () => void
  onDelete?: () => void
}) => {
  const cur = (currency || '').toUpperCase()
  const curTag = cur ? ` ${cur}` : ''
  const target = Math.max(0, 100 - Number(info.chance ?? 0))
  const hasRoll = typeof info.roll === 'number' && Number.isFinite(info.roll)
  const multiplier = typeof info.payout === 'number' && info.payout > 0 ? info.payout : null
  const payoutValue = info.win && multiplier ? info.bet * multiplier : null

  const [copied, setCopied] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!confirmDelete) return
    const timer = window.setTimeout(() => setConfirmDelete(false), 3500)
    return () => window.clearTimeout(timer)
  }, [confirmDelete])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const cells: Array<{ label: string; value: string; tone: string }> = [
    {
      label: 'ROLL',
      value: hasRoll ? (info.roll as number).toFixed(2) : '—',
      tone: hasRoll ? (info.win ? 'text-dark-success' : 'text-dark-danger') : 'text-dark-on-surface-variant',
    },
    {
      label: 'CHANCE',
      value: `${Number(info.chance ?? 0).toFixed(2)}%`,
      tone: 'text-dark-on-surface',
    },
    {
      label: 'TARGET',
      value: `over ${target.toFixed(2)}`,
      tone: 'text-dark-on-surface',
    },
    {
      label: 'BET',
      value: `${fmtMoney(info.bet)}${curTag}`,
      tone: 'text-neon-gold',
    },
    {
      label: 'PAYOUT',
      value: payoutValue !== null ? `${fmtMoney(payoutValue)}${curTag}` : '—',
      tone: info.win ? 'text-dark-success' : 'text-dark-on-surface-variant',
    },
    {
      label: 'P/L',
      value: `${info.pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(info.pnl))}${curTag}`,
      tone: info.pnl >= 0 ? 'text-dark-success' : 'text-dark-danger',
    },
    {
      label: 'BALANCE',
      value: `${fmtMoney(info.balance)}${curTag}`,
      tone: 'text-dark-on-surface',
    },
    {
      label: 'EQUITY',
      value: `${fmtMoney(info.balance + (info.vault ?? 0))}${curTag}`,
      tone: 'text-dark-on-surface',
    },
    {
      label: 'CON. LOSS',
      value: `${info.conLoss ?? 0}`,
      tone: (info.conLoss ?? 0) > 0 ? 'text-dark-danger' : 'text-dark-on-surface-variant',
    },
  ]

  const handleCopy = () => {
    const payload = {
      round: info.round,
      mode: info.mode ?? null,
      source: info.source ?? null,
      won: info.win,
      roll: hasRoll ? info.roll : null,
      chance: info.chance,
      target,
      bet: info.bet,
      multiplier,
      payout: payoutValue,
      pnl: info.pnl,
      balance: info.balance,
      vault: info.vault ?? 0,
      equity: info.balance + (info.vault ?? 0),
      conLoss: info.conLoss ?? 0,
      betId: info.betId ?? null,
      nonce: info.nonce ?? null,
      currency: cur || null,
    }
    try {
      void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2))
    } catch {
      /* clipboard unavailable */
    }
    setCopied(true)
    onCopy?.()
  }

  const hasActions = Boolean(onReplay || onDelete)

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-gutter-md bg-dark-scrim/80 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`BET INFORMATION #${info.round}`}
    >
      <div
        className="w-full max-w-lg my-auto rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Card Header */}
        <div className="flex items-start justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
              BET INFORMATION
            </span>
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <h2 className="font-headline text-headline-lg-mobile md:text-headline-md text-dark-on-surface tabular-nums leading-none">
                #{info.round}
              </h2>
              {info.mode && (
                <span className="px-gutter-sm py-gutter-xs rounded-sm bg-dark-surface-container-low border border-dark-outline-variant font-body text-label-sm uppercase text-dark-on-surface-variant">
                  {info.mode}
                </span>
              )}
              {info.source && info.source !== info.mode && (
                <span className="px-gutter-sm py-gutter-xs rounded-sm bg-dark-surface-container-highest font-body text-label-sm uppercase text-dark-on-surface-variant">
                  {info.source}
                </span>
              )}
              <span
                className={`px-gutter-sm py-gutter-xs rounded-sm font-body text-label-sm uppercase ${
                  info.win
                    ? 'bg-dark-success-container text-dark-on-success-container'
                    : 'bg-dark-danger-container text-dark-on-danger-container'
                }`}
              >
                {info.win ? 'WON' : 'LOSS'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bet information"
            title="Close (Esc)"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors duration-state-change shrink-0"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* 2-Column Metric Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
          {cells.map((c) => (
            <div
              key={c.label}
              className="p-gutter-md rounded-md bg-dark-surface-container-low border border-dark-outline-variant flex flex-col gap-gutter-xs"
            >
              <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">{c.label}</span>
              <span className={`font-mono text-mono-md tabular-nums truncate ${c.tone}`} title={c.value}>
                {c.value}
              </span>
            </div>
          ))}
        </div>

        {/* Full-width Bet ID Note */}
        <div className="px-gutter-md py-gutter-sm rounded-md bg-dark-surface-container-low border border-dark-outline-variant">
          {info.betId ? (
            <div className="flex flex-col gap-gutter-xs">
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">Stake bet id</span>
                {info.nonce !== undefined && (
                  <span className="font-mono text-mono-sm text-dark-on-surface-variant">nonce {info.nonce}</span>
                )}
              </div>
              <span className="font-mono text-mono-sm text-dark-on-surface break-all">{info.betId}</span>
            </div>
          ) : (
            <span className="font-body text-body-md text-dark-on-surface-variant">
              ไม่มี bet id — รอบจำลอง (SIM) หรือ API ไม่ได้ส่งมา
            </span>
          )}
        </div>

        {/* Key Actions */}
        <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-sm border-t border-dark-outline-variant">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-lg bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant font-body text-label-lg hover:border-neon-gold hover:text-neon-gold transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              content_copy
            </span>
            <span>{copied ? 'Copied JSON' : 'Copy Record JSON'}</span>
          </button>

          {onReplay && (
            <button
              type="button"
              onClick={() => {
                onReplay()
                onClose()
              }}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-lg bg-neon-gold text-on-neon-gold font-body text-label-lg uppercase tracking-wider hover:bg-dark-secondary-container active:scale-95 transition-transform duration-state-change"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                replay
              </span>
              <span>Replay in SIM</span>
            </button>
          )}

          {onDelete && (
            <button
              type="button"
              disabled={!info.round && !info.betId}
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true)
                  return
                }
                setConfirmDelete(false)
                onDelete()
              }}
              className={`inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-lg border font-body text-label-lg transition-colors duration-state-change sm:ml-auto ${
                confirmDelete
                  ? 'bg-neon-gold text-on-neon-gold border-neon-gold'
                  : 'bg-dark-danger-container text-dark-on-danger-container border-dark-danger hover:brightness-110'
              }`}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                delete
              </span>
              <span>{confirmDelete ? 'Confirm Delete?' : 'Delete Record'}</span>
            </button>
          )}
        </div>

        {!hasActions && (
          <p className="font-body text-label-sm text-dark-on-surface-variant">
            กด Esc หรือคลิกด้านนอกเพื่อปิด
          </p>
        )}
      </div>
    </div>
  )
}

export default BetInfoModal
