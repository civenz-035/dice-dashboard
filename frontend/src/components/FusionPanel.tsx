import { useMemo, useState } from 'react'
import {
  type FusionConfig,
  DEFAULT_FUSION,
  loadFusionConfig,
  saveFusionConfig,
  allowedLossesFor,
  divisorByMul,
  fmtMoney,
  multiplierFor,
  payoutFor,
} from '../lib/fusion'

type FieldDef = {
  key: keyof FusionConfig
  label: string
  type: 'number' | 'bool' | 'select'
  step?: number
  options?: { value: string; label: string }[]
  hint?: string
}

type Group = { title: string; icon: string; note?: string; fields: FieldDef[] }

const GROUPS: Group[] = [
  {
    title: 'Bankroll & Rounds',
    icon: '💰',
    fields: [
      { key: 'startBalance', label: 'Start Balance', type: 'number', step: 0.0001 },
      { key: 'houseEdge', label: 'House Edge %', type: 'number', step: 0.1 },
      { key: 'maxRounds', label: 'Max Rounds', type: 'number', step: 100 },
    ],
  },
  {
    title: 'Strategy',
    icon: '🧠',
    note: 'Mode 1 = Wager + Recovery · Mode 2 = Profit (martingale)',
    fields: [
      {
        key: 'mainMode',
        label: 'Main Mode',
        type: 'select',
        options: [
          { value: '1', label: '1 — Wager + Recovery' },
          { value: '2', label: '2 — Profit Focus' },
        ],
      },
      { key: 'enableVault', label: 'Profit Vault', type: 'bool', hint: 'แยกกำไรเข้า Vault แล้วรีเซ็ตทุน' },
    ],
  },
  {
    title: 'Base Bet',
    icon: '🎯',
    fields: [
      { key: 'autoCalBaseBet', label: 'Auto Base Bet', type: 'bool' },
      { key: 'manualBaseBet', label: 'Manual Base Bet', type: 'number', step: 0.0001 },
      { key: 'minBet', label: 'Min Bet', type: 'number', step: 0.0001 },
    ],
  },
  {
    title: 'Loss Multiplier',
    icon: '📈',
    fields: [
      { key: 'autoCalLossMul', label: 'Auto Loss Mul', type: 'bool' },
      { key: 'manualLossMul', label: 'Manual Loss Mul', type: 'number', step: 0.01 },
      { key: 'riskBonusPct', label: 'Risk Bonus %', type: 'number', step: 1 },
    ],
  },
  {
    title: 'Allowed Losses',
    icon: '🛡️',
    fields: [
      { key: 'autoCalAllowedLoss', label: 'Auto Allowed Loss', type: 'bool' },
      { key: 'riskAlpha', label: 'Risk Alpha', type: 'number', step: 0.001 },
      { key: 'allowedLosses', label: 'Manual Allowed Losses', type: 'number', step: 1 },
    ],
  },
  {
    title: 'Wager Mode (Mode 1)',
    icon: '🎲',
    fields: [
      { key: 'wagerChance', label: 'Wager Chance %', type: 'number', step: 0.5 },
      { key: 'wagerBetPct', label: 'Wager Bet %', type: 'number', step: 0.1 },
      { key: 'wagerTarget', label: 'Wager Target', type: 'number', step: 10 },
      { key: 'enableWagerTarget', label: 'Stop at Target', type: 'bool' },
    ],
  },
  {
    title: 'Loss Cut & Recovery (Mode 1)',
    icon: '♻️',
    fields: [
      { key: 'lossCutPct', label: 'Loss Cut %', type: 'number', step: 0.5 },
      { key: 'recoverProfitPct', label: 'Recover Profit %', type: 'number', step: 0.5 },
    ],
  },
  {
    title: 'Chance',
    icon: '🎰',
    fields: [
      { key: 'autoChance', label: 'Auto Chance', type: 'bool' },
      { key: 'chanceMin', label: 'Chance Min %', type: 'number', step: 0.1 },
      { key: 'chanceMax', label: 'Chance Max %', type: 'number', step: 0.1 },
      { key: 'chanceFixed', label: 'Chance Fixed %', type: 'number', step: 0.1 },
      { key: 'randomOnWin', label: 'Randomize on Win', type: 'bool' },
      { key: 'randomOnLose', label: 'Randomize on Lose', type: 'bool' },
    ],
  },
  {
    title: 'Stop Rules',
    icon: '🛑',
    note: '0 = ปิด · ค่าเป็นสัดส่วน (1 = +100% ROI)',
    fields: [
      { key: 'stopProfit', label: 'Stop Profit (ratio)', type: 'number', step: 0.1 },
      { key: 'stopLoss', label: 'Stop Loss (ratio)', type: 'number', step: 0.1 },
      { key: 'stopLossStreak', label: 'Stop Loss Streak', type: 'number', step: 1 },
    ],
  },
]

const FusionPanel = () => {
  const [config, setConfig] = useState<FusionConfig>(() => loadFusionConfig())
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const set = <K extends keyof FusionConfig>(key: K, value: FusionConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }))
  }

  const apply = () => {
    saveFusionConfig(config)
    setSavedAt(new Date().toLocaleTimeString())
  }

  const derived = useMemo(() => {
    const ref = config.autoChance ? config.chanceMin : config.chanceFixed
    const useHe = config.mainMode === 2
    const mul = config.autoCalLossMul
      ? multiplierFor(ref, config.riskBonusPct, useHe, config.houseEdge)
      : config.manualLossMul
    const n = config.autoCalAllowedLoss ? allowedLossesFor(ref, config.riskAlpha) : config.allowedLosses
    const d = divisorByMul(mul, n)
    const base = config.autoCalBaseBet
      ? Number.isFinite(d) && d > 0
        ? Math.max(config.startBalance / d, config.minBet)
        : config.minBet
      : Math.max(config.manualBaseBet, config.minBet)
    const payout = payoutFor(ref, useHe ? config.houseEdge : 0)
    return { ref, mul, n, d, base, payout }
  }, [config])

  return (
    <div className="flex flex-col h-full min-h-0 gap-2">
      {/* header */}
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        <h2 className="text-lg font-bold">💎 Fusion Bot Config</h2>
        <span className="text-[10px] text-muted font-mono">
          mirrors config/fusion.env
        </span>
        {savedAt && <span className="text-[10px] text-success">saved {savedAt}</span>}
        <div className="flex-1" />
        <button
          onClick={() => {
            setConfig({ ...DEFAULT_FUSION })
            saveFusionConfig({ ...DEFAULT_FUSION })
            setSavedAt(new Date().toLocaleTimeString())
          }}
          className="btn text-[11px] px-2.5 py-1"
        >
          Reset
        </button>
        <button
          onClick={() => {
            const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = 'fusion-config.json'
            a.click()
            URL.revokeObjectURL(url)
          }}
          className="btn text-[11px] px-2.5 py-1"
        >
          📤 Export
        </button>
        <label className="btn text-[11px] px-2.5 py-1 cursor-pointer flex">
          📥 Import
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              try {
                const parsed = JSON.parse(await file.text()) as Partial<FusionConfig>
                const next = { ...DEFAULT_FUSION, ...parsed }
                setConfig(next)
                saveFusionConfig(next)
                setSavedAt(new Date().toLocaleTimeString())
              } catch {
                /* ignore malformed */
              }
            }}
          />
        </label>
        <button onClick={apply} className="btn btn-primary text-[11px] px-3 py-1">
          🚀 Apply
        </button>
      </div>

      {/* derived readout */}
      <div className="flex flex-wrap gap-1.5 shrink-0">
        {[
          { l: 'Ref Chance', v: `${derived.ref.toFixed(2)}%` },
          { l: 'Payout', v: `${derived.payout.toFixed(2)}x` },
          { l: 'Loss Mul', v: `${derived.mul.toFixed(4)}x` },
          { l: 'Allowed', v: `${derived.n}` },
          { l: 'Divisor', v: Number.isFinite(derived.d) ? derived.d.toFixed(0) : '∞' },
          { l: 'Base Bet', v: fmtMoney(derived.base) },
        ].map((k) => (
          <div key={k.l} className="flex items-baseline gap-1.5 bg-surface border border-border rounded-md px-2 py-0.5">
            <span className="text-[9px] uppercase tracking-wide text-muted">{k.l}</span>
            <span className="text-xs font-bold font-mono text-accent2">{k.v}</span>
          </div>
        ))}
      </div>

      {/* groups */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
          {GROUPS.map((group) => (
            <div key={group.title} className="bg-card border border-border rounded-xl p-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1">
                {group.icon} {group.title}
              </h3>
              {group.note && <p className="text-[10px] text-muted mb-2">{group.note}</p>}

              <div className="space-y-1.5">
                {group.fields.map((field) => {
                  const value = config[field.key]

                  if (field.type === 'bool') {
                    return (
                      <button
                        key={String(field.key)}
                        onClick={() => set(field.key, !value as never)}
                        className="w-full flex items-center justify-between gap-2 bg-surface border border-border rounded-lg px-2.5 py-1.5"
                      >
                        <span className="text-[11px] truncate">{field.label}</span>
                        <span className={`w-8 h-4 rounded-full relative shrink-0 transition-colors ${value ? 'bg-accent' : 'bg-border'}`}>
                          <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${value ? 'left-4' : 'left-0.5'}`} />
                        </span>
                      </button>
                    )
                  }

                  if (field.type === 'select' && field.options) {
                    return (
                      <div key={String(field.key)} className="flex items-center gap-2">
                        <label className="text-[11px] text-muted w-28 shrink-0 truncate">{field.label}</label>
                        <select
                          value={String(value)}
                          onChange={(e) => set(field.key, Number(e.target.value) as never)}
                          className="input-field py-1 text-xs"
                        >
                          {field.options.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                      </div>
                    )
                  }

                  return (
                    <div key={String(field.key)} className="flex items-center gap-2">
                      <label className="text-[11px] text-muted w-28 shrink-0 truncate" title={field.hint ?? field.label}>
                        {field.label}
                      </label>
                      <input
                        type="number"
                        value={value as number}
                        step={field.step ?? 0.01}
                        onChange={(e) => set(field.key, Number(e.target.value) as never)}
                        className="input-field py-1 text-xs"
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default FusionPanel
