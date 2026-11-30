import { useState } from 'react'
import {
  type FusionConfig,
  DEFAULT_FUSION,
  loadFusionConfig,
  saveFusionConfig,
} from '../lib/fusion'

// ══════════════════════════════════════════════════════════════════
// FUSION CONFIG - SSOT from config/fusion.env
// Shared with FusionMonitor through lib/fusion.ts so edits made here
// are the same values the simulator runs with (single source of truth).
// ══════════════════════════════════════════════════════════════════

const MODE_NAMES: Record<1 | 2, string> = {
  1: 'Wager + Recovery',
  2: 'Profit Focus',
}

// ══════════════════════════════════════════════════════════════════
// PRESETS
// ══════════════════════════════════════════════════════════════════

const PRESETS = [
  { 
    name: 'Conservative', 
    icon: '🛡️', 
    desc: 'Low risk, safe growth',
    values: { 
      mainMode: 2 as const,
      autoCalBaseBet: true,
      autoCalLossMul: true,
      autoCalAllowedLoss: true,
      chanceFixed: 2,
      riskAlpha: 0.001,
      riskBonusPct: 5,
      stopProfit: 0.2,
    } 
  },
  { 
    name: 'Aggressive', 
    icon: '⚡', 
    desc: 'High risk, fast profit',
    values: { 
      mainMode: 2 as const,
      autoCalBaseBet: true,
      autoCalLossMul: true,
      autoCalAllowedLoss: true,
      chanceFixed: 0.5,
      riskAlpha: 0.01,
      riskBonusPct: 20,
      stopProfit: 1.0,
    } 
  },
  { 
    name: 'Vault Mode', 
    icon: '🔒', 
    desc: 'Auto-skim profits',
    values: { 
      mainMode: 2 as const,
      enableVault: true,
      autoCalBaseBet: true,
      stopProfit: 0.1,
    } 
  },
  { 
    name: 'Wager Farm', 
    icon: '🎲', 
    desc: 'Mode 1: Wager + Recovery',
    values: { 
      mainMode: 1 as const,
      wagerChance: 98,
      lossCutPct: 4,
      recoverProfitPct: 1,
    } 
  },
]

// ══════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════════════

const FusionPanel = () => {
  const [config, setConfig] = useState<FusionConfig>(() => loadFusionConfig() ?? DEFAULT_FUSION)
  const [activeGroup, setActiveGroup] = useState<string | null>('core')
  const [showAll, setShowAll] = useState(false)
  const [lastSaved, setLastSaved] = useState<Date | null>(null)

  // ── Live API state (API key stays in memory only, never persisted) ──
  const [apiKey, setApiKey] = useState('')
  const [liveStatus, setLiveStatus] = useState<{
    connected?: boolean
    balance?: number
    latency?: number
    error?: string
  } | null>(null)
  const [checking, setChecking] = useState(false)
  const [runningLive, setRunningLive] = useState(false)
  const [liveResult, setLiveResult] = useState<any>(null)

  const currency = config.currency ?? 'pol'
  const baseUrl = config.baseUrl ?? 'https://stake.bz'

  /** POST JSON and parse safely, with a clear error for empty/invalid replies. */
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
    if (!apiKey.trim()) {
      setLiveStatus({ error: 'Please enter API key' })
      return
    }
    setChecking(true)
    setLiveStatus(null)
    try {
      const data = await postJson('/api/fusion/live/status', { apiKey, currency, baseUrl })
      if (data.ok) {
        setLiveStatus({ connected: true, balance: data.balance, latency: data.latency })
      } else {
        setLiveStatus({ error: data.error })
      }
    } catch (e: any) {
      setLiveStatus({ error: e.message || 'Connection failed' })
    } finally {
      setChecking(false)
    }
  }

  const runLive = async () => {
    if (!liveStatus?.connected) {
      alert('Please check connection first')
      return
    }
    if (!confirm(`LIVE MODE: place REAL bets in ${currency.toUpperCase()}?\n\nThis uses real money.`)) {
      return
    }
    setRunningLive(true)
    setLiveResult(null)
    try {
      const data = await postJson('/api/fusion/live/run', {
        apiKey,
        currency,
        baseUrl,
        mode: config.mainMode,
        rounds: 10, // safety cap (backend clamps at 50)
        chance: config.autoChance ? config.chanceMin : config.chanceFixed,
        lossMul: config.autoCalLossMul ? undefined : config.manualLossMul,
      })
      if (data.ok) {
        setLiveResult(data)
      } else {
        alert(`Live run failed: ${data.error}`)
      }
    } catch (e: any) {
      alert(`Error: ${e.message}`)
    } finally {
      setRunningLive(false)
    }
  }

  const setValue = <K extends keyof FusionConfig>(key: K, value: FusionConfig[K]) => {
    const newConfig = { ...config, [key]: value }
    setConfig(newConfig)
    // Auto-save on change
    saveFusionConfig(newConfig)
    setLastSaved(new Date())
  }

  const applyPreset = (values: Partial<FusionConfig>) => {
    const newConfig = { ...config, ...values }
    setConfig(newConfig)
    saveFusionConfig(newConfig)
    setActiveGroup('core')
    setLastSaved(new Date())
  }

  const handleSave = () => {
    saveFusionConfig(config)
    setLastSaved(new Date())
    setShowAll(false)
  }

  const handleReset = () => {
    setConfig(DEFAULT_FUSION)
    saveFusionConfig(DEFAULT_FUSION)
    setLastSaved(new Date())
  }

  // ══════════════════════════════════════════════════════════════════
  // FIELD RENDERERS
  // ══════════════════════════════════════════════════════════════════

  const NumberField = ({ 
    label, 
    hint, 
    value, 
    onChange, 
    step = 0.01,
    suffix = ''
  }: { 
    label: string
    hint?: string
    value: number
    onChange: (v: number) => void
    step?: number
    suffix?: string
  }) => (
    <div className="bg-gray-900/50 rounded-lg p-3 border border-gray-800 hover:border-gray-700 transition-colors">
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-xs font-medium text-white">{label}</span>
        {hint && <span className="text-[10px] text-gray-500">{hint}</span>}
      </div>
      <div className="relative">
        <input
          type="number"
          value={value}
          step={step}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full bg-gray-950 border border-gray-800 rounded px-2 py-1.5 text-xs text-white focus:border-gray-600 focus:outline-none pr-6"
        />
        {suffix && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-500">{suffix}</span>
        )}
      </div>
    </div>
  )

  const ToggleField = ({ 
    label, 
    hint, 
    value, 
    onChange 
  }: { 
    label: string
    hint?: string
    value: boolean
    onChange: (v: boolean) => void
  }) => (
    <div className="bg-gray-900/50 rounded-lg p-3 border border-gray-800 hover:border-gray-700 transition-colors">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-medium text-white">{label}</span>
          {hint && <span className="text-[10px] text-gray-500 ml-2">{hint}</span>}
        </div>
        <button
          onClick={() => onChange(!value)}
          className={`w-10 h-5 rounded-full relative transition-colors ${value ? 'bg-green-500/50' : 'bg-gray-700'}`}
        >
          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${value ? 'left-5' : 'left-0.5'}`} />
        </button>
      </div>
    </div>
  )

  const SelectField = ({ 
    label, 
    hint, 
    value, 
    options, 
    onChange,
    labels
  }: { 
    label: string
    hint?: string
    value: string | number
    options: (string | number)[]
    onChange: (v: any) => void
    labels?: Record<string | number, string>
  }) => (
    <div className="bg-gray-900/50 rounded-lg p-3 border border-gray-800 hover:border-gray-700 transition-colors">
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-xs font-medium text-white">{label}</span>
        {hint && <span className="text-[10px] text-gray-500">{hint}</span>}
      </div>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || e.target.value)}
        className="w-full bg-gray-950 border border-gray-800 rounded px-2 py-1.5 text-xs text-white focus:border-gray-600 focus:outline-none"
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {labels?.[opt] || opt}
          </option>
        ))}
      </select>
    </div>
  )

  // ══════════════════════════════════════════════════════════════════
  // GROUPS
  // ══════════════════════════════════════════════════════════════════

  const groups = [
    { id: 'bankroll', label: '💰 Bankroll', desc: 'Capital & limits' },
    { id: 'core', label: '🎯 Core', desc: 'Mode & vault' },
    { id: 'auto', label: '🤖 Auto', desc: 'Calculation settings' },
    { id: 'chance', label: '🎲 Chance', desc: 'Win probability' },
    { id: 'wager', label: '⚡ Wager', desc: 'Mode 1 settings' },
    { id: 'safety', label: '🛡️ Safety', desc: 'Stop rules' },
    { id: 'live', label: '🔴 Live', desc: 'Real money' },
  ]

  const renderGroupContent = () => {
    switch (activeGroup) {
      case 'bankroll':
        return (
          <div className="grid grid-cols-2 gap-2">
            <NumberField label="Start" hint="Capital" value={config.startBalance} onChange={v => setValue('startBalance', v)} step={0.01} />
            <NumberField label="Min" hint="Min bet" value={config.minBet} onChange={v => setValue('minBet', v)} step={0.001} />
          </div>
        )

      case 'core':
        return (
          <div className="grid grid-cols-1 gap-2">
            <SelectField 
              label="Mode" 
              hint="Strategy"
              value={config.mainMode} 
              options={[1, 2]} 
              onChange={v => setValue('mainMode', v)}
              labels={MODE_NAMES}
            />
            <ToggleField label="Vault" hint="Skim profits" value={config.enableVault} onChange={v => setValue('enableVault', v)} />
          </div>
        )

      case 'auto':
        return (
          <div className="grid grid-cols-1 gap-2">
            <ToggleField label="Auto Base" hint="Balance÷Divisor" value={config.autoCalBaseBet} onChange={v => setValue('autoCalBaseBet', v)} />
            {!config.autoCalBaseBet && (
              <NumberField label="Base" hint="Manual" value={config.manualBaseBet} onChange={v => setValue('manualBaseBet', v)} step={0.001} />
            )}
            
            <ToggleField label="Auto Loss Mul" hint="Dynamic" value={config.autoCalLossMul} onChange={v => setValue('autoCalLossMul', v)} />
            {!config.autoCalLossMul && (
              <NumberField label="Loss Mul" hint="Fixed" value={config.manualLossMul} onChange={v => setValue('manualLossMul', v)} step={0.001} />
            )}
            
            <ToggleField label="Auto N" hint="Allowed losses" value={config.autoCalAllowedLoss} onChange={v => setValue('autoCalAllowedLoss', v)} />
            {!config.autoCalAllowedLoss && (
              <NumberField label="N" hint="Max losses" value={config.allowedLosses} onChange={v => setValue('allowedLosses', v)} step={1} />
            )}
            
            {config.autoCalAllowedLoss && (
              <NumberField label="α" hint="Risk alpha" value={config.riskAlpha} onChange={v => setValue('riskAlpha', v)} step={0.001} />
            )}
          </div>
        )

      case 'chance':
        return (
          <div className="grid grid-cols-1 gap-2">
            <ToggleField label="Auto" hint="Randomize" value={config.autoChance} onChange={v => setValue('autoChance', v)} />
            {config.autoChance ? (
              <>
                <NumberField label="Min" hint="%" value={config.chanceMin} onChange={v => setValue('chanceMin', v)} step={0.1} suffix="%" />
                <NumberField label="Max" hint="%" value={config.chanceMax} onChange={v => setValue('chanceMax', v)} step={0.1} suffix="%" />
                <div className="grid grid-cols-2 gap-2">
                  <ToggleField label="On Win" hint="Random" value={config.randomOnWin} onChange={v => setValue('randomOnWin', v)} />
                  <ToggleField label="On Loss" hint="Random" value={config.randomOnLose} onChange={v => setValue('randomOnLose', v)} />
                </div>
              </>
            ) : (
              <NumberField label="Chance" hint="Fixed" value={config.chanceFixed} onChange={v => setValue('chanceFixed', v)} step={0.1} suffix="%" />
            )}
            <NumberField label="Bonus" hint="Multiplier boost" value={config.riskBonusPct} onChange={v => setValue('riskBonusPct', v)} step={1} suffix="%" />
          </div>
        )

      case 'wager':
        return config.mainMode === 1 ? (
          <div className="grid grid-cols-1 gap-2">
            <NumberField label="Chance" hint="Wager mode" value={config.wagerChance} onChange={v => setValue('wagerChance', v)} step={0.5} suffix="%" />
            <NumberField label="Bet %" hint="Of balance" value={config.wagerBetPct} onChange={v => setValue('wagerBetPct', v)} step={0.1} suffix="%" />
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Target" hint="Wager goal" value={config.wagerTarget} onChange={v => setValue('wagerTarget', v)} step={10} />
              <ToggleField label="Stop" hint="At target" value={config.enableWagerTarget} onChange={v => setValue('enableWagerTarget', v)} />
            </div>
            <NumberField label="Cut" hint="Loss cut %" value={config.lossCutPct} onChange={v => setValue('lossCutPct', v)} step={0.5} suffix="%" />
            <NumberField label="Recover" hint="Profit target %" value={config.recoverProfitPct} onChange={v => setValue('recoverProfitPct', v)} step={0.5} suffix="%" />
          </div>
        ) : (
          <div className="text-center py-8 text-gray-600">
            <div className="text-2xl mb-2">⚡</div>
            <p className="text-xs">Mode 1 only</p>
          </div>
        )

      case 'safety':
        return (
          <div className="grid grid-cols-1 gap-2">
            <NumberField label="Stop Profit" hint="ROI target" value={config.stopProfit} onChange={v => setValue('stopProfit', v)} step={0.1} suffix="×" />
            <NumberField label="Stop Loss" hint="Max drawdown" value={config.stopLoss} onChange={v => setValue('stopLoss', v)} step={0.1} suffix="×" />
            <NumberField label="Streak" hint="Max losses" value={config.stopLossStreak} onChange={v => setValue('stopLossStreak', v)} step={1} />
          </div>
        )

      case 'live':
        return (
          <div className="space-y-2">
            <div className="bg-red-950/40 border border-red-800/50 rounded-lg p-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-bold text-red-400">🔴 LIVE MODE</span>
                <span className="text-[10px] text-red-500/80">real money betting</span>
              </div>
              <p className="text-[10px] text-gray-500">
                Backend: <span className="font-mono">dice-dashboard/backend/live_api.py</span>
              </p>
            </div>

            <div className="bg-gray-900/50 rounded-lg p-3 border border-gray-800">
              <label className="text-[10px] text-gray-500 block mb-1">API Key (kept in memory, not saved)</label>
              <input
                type="password"
                placeholder="STAKE_API_KEY"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full bg-gray-950 border border-gray-800 rounded px-2 py-1.5 text-xs text-white focus:border-gray-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SelectField
                label="Currency"
                value={currency}
                options={['pol', 'trx', 'usdt', 'btc', 'eth', 'ltc', 'doge']}
                onChange={(v) => setValue('currency', v)}
              />
              <SelectField
                label="Base URL"
                value={baseUrl}
                options={['https://stake.bz', 'https://stake.com', 'https://playstake.club']}
                onChange={(v) => setValue('baseUrl', v)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={checkLive}
                disabled={checking || !apiKey.trim()}
                className="py-2 rounded-lg text-xs font-medium bg-gray-800 text-white hover:bg-gray-700 disabled:opacity-40 transition-colors"
              >
                {checking ? 'Checking…' : '🔌 Check'}
              </button>
              <button
                onClick={runLive}
                disabled={runningLive || !liveStatus?.connected}
                className="py-2 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-500 disabled:opacity-40 transition-colors"
              >
                {runningLive ? 'Running…' : '🚀 Run Live'}
              </button>
            </div>

            {liveStatus && (
              <div className="bg-gray-950 rounded-lg p-2 border border-gray-800 text-[11px]">
                {liveStatus.connected ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-green-400">✅ Connected</span>
                    <span className="text-white font-mono">
                      {liveStatus.balance?.toFixed(8)} {currency.toUpperCase()}
                    </span>
                    <span className="text-gray-500">{liveStatus.latency}ms</span>
                  </div>
                ) : (
                  <span className="text-red-400 break-words">❌ {liveStatus.error}</span>
                )}
              </div>
            )}

            {liveResult && (
              <div className="bg-gray-950 rounded-lg p-2 border border-gray-800 text-[11px] grid grid-cols-3 gap-1">
                <div>Rounds <b className="font-mono text-white">{liveResult.rounds}</b></div>
                <div>
                  W/L{' '}
                  <span className="text-green-400">{liveResult.wins}</span>/
                  <span className="text-red-400">{liveResult.losses}</span>
                </div>
                <div>
                  Net{' '}
                  <span className={liveResult.net_pnl >= 0 ? 'text-green-400' : 'text-red-400'}>
                    {liveResult.net_pnl >= 0 ? '+' : ''}
                    {liveResult.net_pnl?.toFixed(8)}
                  </span>
                </div>
                <div>Start <span className="font-mono text-gray-400">{liveResult.start_balance?.toFixed(8)}</span></div>
                <div>Final <span className="font-mono text-gray-400">{liveResult.final_balance?.toFixed(8)}</span></div>
                <div>Wager <span className="font-mono text-gray-400">{liveResult.total_wagered?.toFixed(8)}</span></div>
              </div>
            )}
          </div>
        )

      default:
        return null
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // RENDER
  // ══════════════════════════════════════════════════════════════════

  return (
    <div className="relative h-full min-h-0">
      {/* Main Content */}
      <div className="pr-20 pb-32 overflow-y-auto h-full custom-scrollbar">
        {/* Custom scrollbar styles */}
        <style>{`
          .custom-scrollbar::-webkit-scrollbar {
            width: 4px;
          }
          .custom-scrollbar::-webkit-scrollbar-track {
            background: transparent;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb {
            background: #374151;
            border-radius: 2px;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb:hover {
            background: #4b5563;
          }
        `}</style>
        
        {/* Current Mode Badge */}
        <div className="mb-4 flex items-center gap-2">
          <span className="px-3 py-1 bg-white/10 rounded-full text-xs text-white">
            {MODE_NAMES[config.mainMode]}
          </span>
          {config.enableVault && (
            <span className="px-3 py-1 bg-green-500/20 text-green-400 rounded-full text-xs">
              🔒 Vault
            </span>
          )}
        </div>

        {/* Active Group Content */}
        {activeGroup && (
          <div className="mb-6">
            <h3 className="text-xs font-medium text-gray-400 mb-3 uppercase tracking-wide">
              {groups.find(g => g.id === activeGroup)?.label}
            </h3>
            {renderGroupContent()}
          </div>
        )}
      </div>

      {/* Floating Groups + Presets - positioned higher to be visible */}
      <div className="fixed top-16 right-4 z-20 flex flex-col gap-3 max-h-[calc(100vh-8rem)]">
        {/* Presets */}
        <div className="bg-gray-900/90 backdrop-blur rounded-xl border border-gray-800 p-2">
          {PRESETS.map(preset => (
            <button
              key={preset.name}
              onClick={() => applyPreset(preset.values)}
              className="block p-2 hover:bg-white/10 rounded-lg transition-colors mb-1 last:mb-0"
              title={preset.desc}
            >
              <span className="text-xl">{preset.icon}</span>
            </button>
          ))}
        </div>

        {/* Group Selector */}
        <div className="bg-gray-900/90 backdrop-blur rounded-xl border border-gray-800 p-2">
          {groups.map(group => (
            <button
              key={group.id}
              onClick={() => setActiveGroup(activeGroup === group.id ? null : group.id)}
              className={`block w-full text-left p-2 rounded-lg transition-colors mb-1 last:mb-0 text-xs ${
                activeGroup === group.id 
                  ? 'bg-white text-gray-900' 
                  : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
              }`}
            >
              {group.label.split(' ')[0]}
            </button>
          ))}
        </div>

        {/* Show All Toggle */}
        <button
          onClick={() => setShowAll(!showAll)}
          className="p-3 bg-gray-900/90 backdrop-blur rounded-full border border-gray-800 text-gray-400 hover:text-white transition-colors"
          title="Show all"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </div>

      {/* SLIDE PANEL - All Config (from right like ConfigPanel) */}
      <div className={`fixed inset-y-0 right-0 w-72 bg-gray-950 border-l border-gray-800 transform transition-transform duration-300 ease-out z-50 ${
        showAll ? 'translate-x-0' : 'translate-x-full'
      }`}>
        <style>{`
          .slide-scrollbar::-webkit-scrollbar {
            width: 4px;
          }
          .slide-scrollbar::-webkit-scrollbar-track {
            background: transparent;
          }
          .slide-scrollbar::-webkit-scrollbar-thumb {
            background: #374151;
            border-radius: 2px;
          }
          .slide-scrollbar::-webkit-scrollbar-thumb:hover {
            background: #4b5563;
          }
        `}</style>
        
        <div className="flex flex-col h-full p-4">
          {/* Header */}
          <div className="flex items-center justify-between mb-4 shrink-0">
            <span className="text-xs font-medium text-gray-400">All Config</span>
            <button onClick={() => setShowAll(false)} className="text-gray-500 hover:text-white p-1">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-2 mb-3 shrink-0">
            <button 
              onClick={handleSave}
              className="flex-1 py-2 bg-white text-gray-900 rounded-full text-xs font-medium hover:bg-gray-100"
            >
              Save ✓
            </button>
            <button 
              onClick={handleReset}
              className="px-3 py-2 text-gray-500 hover:text-white text-xs"
            >
              Reset
            </button>
          </div>

          {/* Save Status */}
          {lastSaved && (
            <div className="text-[10px] text-green-400 mb-2 shrink-0">
              Saved {lastSaved.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
          )}

          {/* Config Groups */}
          <div className="flex-1 overflow-y-auto slide-scrollbar space-y-4 pr-1">
            {groups.map(group => (
              <div key={group.id} className="border-b border-gray-800/50 pb-3">
                <h4 className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">{group.label}</h4>
                <div className="space-y-1">
                  {(() => {
                    const groupFields: Record<string, (keyof FusionConfig)[]> = {
                      bankroll: ['startBalance', 'minBet'],
                      core: ['mainMode', 'enableVault'],
                      auto: ['autoCalBaseBet', 'autoCalLossMul', 'autoCalAllowedLoss', 'manualBaseBet', 'manualLossMul', 'allowedLosses', 'riskAlpha'],
                      chance: ['autoChance', 'chanceMin', 'chanceMax', 'chanceFixed', 'randomOnWin', 'randomOnLose', 'riskBonusPct'],
                      wager: ['wagerChance', 'wagerBetPct', 'wagerTarget', 'enableWagerTarget', 'lossCutPct', 'recoverProfitPct'],
                      safety: ['stopProfit', 'stopLoss', 'stopLossStreak'],
                      live: ['currency', 'baseUrl'],
                    }
                    return groupFields[group.id]?.map(key => (
                      <div key={key} className="flex justify-between py-1 text-xs">
                        <span className="text-gray-500">{key}</span>
                        <span className="text-white font-mono">{String(config[key]).substring(0, 15)}</span>
                      </div>
                    ))
                  })()}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Scroll hint at bottom */}
      <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-10">
        <div className="text-[10px] text-gray-600 flex items-center gap-1">
          <span>scroll for more</span>
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
          </svg>
        </div>
      </div>

      {/* Backdrop */}
      {showAll && (
        <div 
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40"
          onClick={() => setShowAll(false)}
        />
      )}
    </div>
  )
}

export default FusionPanel
