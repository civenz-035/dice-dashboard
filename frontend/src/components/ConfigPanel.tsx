import { useMemo, useState } from 'react'
import {
  type SimConfig,
  DEFAULT_CONFIG,
  loadConfig,
  saveConfig,
  loadVisibility,
  saveVisibility,
} from '../lib/config'

type FieldId = keyof SimConfig

type FieldDef = {
  id: FieldId
  label: string
  description: string
  category: 'global' | 'mode-specific' | 'advanced' | 'fusion'
  type: 'number' | 'boolean' | 'select'
  step?: number
  options?: string[]
}

const FIELDS: FieldDef[] = [
  { id: 'baseBet', label: 'Base Bet', description: 'Starting bet amount', category: 'global', type: 'number', step: 0.01 },
  { id: 'balance', label: 'Balance', description: 'Starting balance', category: 'global', type: 'number', step: 0.01 },
  { id: 'multiplier', label: 'Multiplier', description: 'Payout multiplier', category: 'global', type: 'number', step: 0.01 },
  { id: 'chance', label: 'Chance %', description: 'Win probability', category: 'global', type: 'number', step: 0.1 },
  { id: 'mode', label: 'Simulation Mode', description: 'Dice strategy mode', category: 'mode-specific', type: 'select',
    options: ['1-Escalation', '2-High-Frequency', '3-Dual', '4-Configurable', '5-Survivor'] },
  { id: 'rounds', label: 'Rounds', description: 'Number of simulation rounds', category: 'mode-specific', type: 'number', step: 1 },
  { id: 'riskPercentage', label: 'Risk %', description: 'Risk per bet', category: 'mode-specific', type: 'number', step: 0.01 },
  { id: 'martingale', label: 'Martingale', description: 'Double bet on loss, reset on win', category: 'advanced', type: 'boolean' },
  { id: 'stopOnProfit', label: 'Stop on Profit', description: 'Stop when target profit reached (0 = off)', category: 'advanced', type: 'number', step: 0.5 },
  { id: 'stopOnLoss', label: 'Stop on Loss', description: 'Stop when loss limit reached (0 = off)', category: 'advanced', type: 'number', step: 0.5 },
  { id: 'vaultMode', label: 'Vault Mode', description: 'Skim profit into a vault', category: 'fusion', type: 'boolean' },
  { id: 'wagerLimit', label: 'Wager Limit', description: 'Maximum wager per bet', category: 'fusion', type: 'number', step: 0.5 },
]

const CATEGORIES: { id: FieldDef['category']; label: string; icon: string }[] = [
  { id: 'global', label: 'Global Parameters', icon: '🌍' },
  { id: 'mode-specific', label: 'Mode Specific', icon: '🎯' },
  { id: 'advanced', label: 'Advanced Settings', icon: '⚙️' },
  { id: 'fusion', label: 'Fusion Bot', icon: '💎' },
]

const PRESETS: { name: string; icon: string; hint: string; values: Partial<SimConfig> }[] = [
  { name: 'Conservative', icon: '🛡️', hint: 'Low risk, slow growth', values: { baseBet: 0.5, multiplier: 1.5, chance: 60, riskPercentage: 0.05, stopOnLoss: 10, martingale: false } },
  { name: 'Aggressive', icon: '⚡', hint: 'High risk, quick profit', values: { baseBet: 2, multiplier: 3, chance: 40, riskPercentage: 0.2, stopOnProfit: 20, martingale: true } },
  { name: 'Research Mode', icon: '📊', hint: 'Long simulation, data collection', values: { baseBet: 1, multiplier: 2, chance: 49.5, rounds: 10000, riskPercentage: 0.1 } },
  { name: 'Live Testing', icon: '🎮', hint: 'Small rounds, quick feedback', values: { baseBet: 1, multiplier: 2, chance: 49.5, rounds: 100, riskPercentage: 0.1 } },
]

const ConfigPanel = () => {
  const [config, setConfig] = useState<SimConfig>(() => loadConfig())
  const [visibility, setVisibility] = useState<Record<string, boolean>>(() => {
    const saved = loadVisibility()
    const base: Record<string, boolean> = {}
    FIELDS.forEach((f) => {
      base[f.id] = saved[f.id] ?? ['baseBet', 'balance', 'multiplier', 'chance', 'mode', 'rounds', 'riskPercentage'].includes(f.id)
    })
    return base
  })
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const filteredFields = useMemo(
    () =>
      FIELDS.filter((field) => {
        const q = searchTerm.toLowerCase()
        const matchesSearch =
          field.label.toLowerCase().includes(q) || field.description.toLowerCase().includes(q)
        const matchesCategory = selectedCategory === 'all' || field.category === selectedCategory
        return matchesSearch && matchesCategory
      }),
    [searchTerm, selectedCategory],
  )

  const visibleCount = FIELDS.filter((f) => visibility[f.id]).length

  const toggleField = (id: FieldId) => {
    setVisibility((prev) => {
      const next = { ...prev, [id]: !prev[id] }
      saveVisibility(next)
      return next
    })
  }

  const setValue = <K extends FieldId>(id: K, value: SimConfig[K]) => {
    setConfig((prev) => ({ ...prev, [id]: value }))
  }

  const applyConfig = () => {
    saveConfig(config)
    saveVisibility(visibility)
    setSavedAt(new Date().toLocaleTimeString())
  }

  const applyPreset = (values: Partial<SimConfig>) => {
    const next = { ...config, ...values }
    setConfig(next)
    saveConfig(next)
    setSavedAt(new Date().toLocaleTimeString())
  }

  const resetDefaults = () => {
    setConfig({ ...DEFAULT_CONFIG })
    saveConfig({ ...DEFAULT_CONFIG })
    setSavedAt(new Date().toLocaleTimeString())
  }

  return (
    <div className="grid grid-cols-12 gap-4 h-full min-h-0">
      {/* Left: field selector */}
      <div className="col-span-3 card">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">Field Selector</h2>

        <input
          type="text"
          placeholder="Search fields..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="input-field mb-3"
        />

        <div className="space-y-1.5 mb-4">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${selectedCategory === 'all' ? 'bg-accent/15 text-accent' : 'hover:bg-surface'}`}
          >
            📋 All Fields ({FIELDS.length})
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${selectedCategory === cat.id ? 'bg-accent/15 text-accent' : 'hover:bg-surface'}`}
            >
              {cat.icon} {cat.label}
            </button>
          ))}
        </div>

        <h3 className="text-xs font-bold text-muted mb-2">Available Fields</h3>
        <div className="space-y-1.5">
          {filteredFields.map((field) => {
            const on = visibility[field.id]
            return (
              <button
                key={field.id}
                onClick={() => toggleField(field.id)}
                className={`w-full text-left p-2.5 border rounded-lg transition-all ${on ? 'border-accent bg-accent/10' : 'border-border hover:border-accent/50'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm truncate">{field.label}</span>
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${on ? 'bg-accent' : 'bg-border'}`} />
                </div>
                <p className="text-[11px] text-muted truncate">{field.description}</p>
              </button>
            )
          })}
        </div>
      </div>

      {/* Middle: visible fields */}
      <div className="col-span-6 card">
        <div className="mb-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">🎮 Dashboard</h2>
            <button onClick={applyConfig} className="btn btn-primary text-xs px-4 py-1.5 shrink-0">
              🚀 Apply
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="text-[11px] text-muted truncate">
              {visibleCount} of {FIELDS.length} fields visible
              {savedAt && <span className="text-success"> · saved {savedAt}</span>}
            </p>
            <button onClick={resetDefaults} className="btn text-[11px] px-2.5 py-0.5 shrink-0">
              Reset
            </button>
          </div>
        </div>

        {visibleCount === 0 ? (
          <div className="text-center py-12 border border-dashed border-border rounded-xl">
            <div className="text-4xl mb-3">🎛️</div>
            <h3 className="font-bold mb-1">No Fields Selected</h3>
            <p className="text-muted text-sm mb-4">Select fields from the sidebar</p>
            <button
              className="btn btn-primary"
              onClick={() => {
                const all: Record<string, boolean> = {}
                FIELDS.forEach((f) => { all[f.id] = true })
                setVisibility(all)
                saveVisibility(all)
              }}
            >
              Show All Fields
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {FIELDS.filter((f) => visibility[f.id]).map((field) => (
              <div key={field.id} className="border border-border rounded-xl p-3">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm truncate">{field.label}</h3>
                    <p className="text-[11px] text-muted truncate">{field.description}</p>
                  </div>
                  <button onClick={() => toggleField(field.id)} className="text-[11px] text-muted hover:text-danger shrink-0">
                    Hide
                  </button>
                </div>

                {field.type === 'number' && (
                  <input
                    type="number"
                    value={config[field.id] as number}
                    step={field.step ?? 0.01}
                    onChange={(e) => setValue(field.id, Number(e.target.value) as never)}
                    className="input-field"
                  />
                )}

                {field.type === 'boolean' && (
                  <button
                    onClick={() => setValue(field.id, !config[field.id] as never)}
                    className="w-full flex items-center justify-between bg-surface border border-border rounded-lg px-3 py-2"
                  >
                    <span className="text-sm">{(config[field.id] as boolean) ? 'Enabled' : 'Disabled'}</span>
                    <span className={`w-9 h-5 rounded-full relative transition-colors ${(config[field.id] as boolean) ? 'bg-accent' : 'bg-border'}`}>
                      <span className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all ${(config[field.id] as boolean) ? 'left-5' : 'left-1'}`} />
                    </span>
                  </button>
                )}

                {field.type === 'select' && field.options && (
                  <select
                    value={config[field.id] as string}
                    onChange={(e) => setValue(field.id, e.target.value as never)}
                    className="input-field"
                  >
                    {field.options.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right: presets */}
      <div className="col-span-3 card">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">⚡ Quick Presets</h2>
        <div className="space-y-2 mb-4">
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              onClick={() => applyPreset(preset.values)}
              className="w-full text-left p-3 border border-border rounded-lg hover:border-accent transition-colors"
            >
              <div className="font-medium text-sm">{preset.icon} {preset.name}</div>
              <div className="text-[11px] text-muted">{preset.hint}</div>
            </button>
          ))}
        </div>

        <div className="border-t border-border pt-3">
          <h3 className="text-xs font-bold text-muted mb-2">Export / Import</h3>
          <div className="space-y-2">
            <button
              className="btn w-full justify-center text-xs py-2"
              onClick={() => {
                const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = 'dice-lab-config.json'
                a.click()
                URL.revokeObjectURL(url)
              }}
            >
              📤 Export Config
            </button>
            <label className="btn w-full justify-center text-xs py-2 cursor-pointer flex">
              📥 Import Config
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  try {
                    const parsed = JSON.parse(await file.text()) as Partial<SimConfig>
                    const next = { ...DEFAULT_CONFIG, ...parsed }
                    setConfig(next)
                    saveConfig(next)
                    setSavedAt(new Date().toLocaleTimeString())
                  } catch {
                    /* ignore malformed file */
                  }
                }}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ConfigPanel
