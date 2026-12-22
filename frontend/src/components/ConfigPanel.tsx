import { useState } from 'react'
import { StableNumberInput } from './StableInput'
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
  hint?: string
  type: 'number' | 'boolean' | 'select'
  step?: number
  options?: string[]
}

const FIELDS: FieldDef[] = [
  { id: 'baseBet', label: 'Base Bet', hint: 'Starting bet', type: 'number', step: 0.01 },
  { id: 'balance', label: 'Balance', hint: 'Starting cap', type: 'number', step: 0.01 },
  { id: 'multiplier', label: 'Multiplier', hint: 'Payout mult', type: 'number', step: 0.01 },
  { id: 'chance', label: 'Chance', hint: 'Win %', type: 'number', step: 0.1 },
  { id: 'mode', label: 'Mode', hint: 'Strategy', type: 'select', options: ['1-Escalation', '2-High-Freq', '3-Dual', '4-Config', '5-Survivor'] },
  { id: 'rounds', label: 'Rounds', hint: 'Sim length', type: 'number', step: 1 },
  { id: 'riskPercentage', label: 'Risk', hint: 'Per bet risk%', type: 'number', step: 0.01 },
  { id: 'martingale', label: 'Martingale', hint: '2x on loss', type: 'boolean' },
  { id: 'stopOnProfit', label: 'Stop Profit', hint: 'Target (0=off)', type: 'number', step: 0.5 },
  { id: 'stopOnLoss', label: 'Stop Loss', hint: 'Limit (0=off)', type: 'number', step: 0.5 },
  { id: 'vaultMode', label: 'Vault', hint: 'Skim profit', type: 'boolean' },
  { id: 'wagerLimit', label: 'Max Wager', hint: 'Limit', type: 'number', step: 0.5 },
]

const PRESETS = [
  { name: 'Safe', icon: '🛡️', values: { baseBet: 0.5, multiplier: 1.5, chance: 60, riskPercentage: 0.05, stopOnLoss: 10 } },
  { name: 'Fast', icon: '⚡', values: { baseBet: 2, multiplier: 3, chance: 40, riskPercentage: 0.2, stopOnProfit: 20, martingale: true } },
  { name: 'Test', icon: '🎮', values: { baseBet: 1, multiplier: 2, chance: 49.5, rounds: 100, riskPercentage: 0.1 } },
  { name: 'Deep', icon: '📊', values: { baseBet: 1, multiplier: 2, chance: 49.5, rounds: 10000, riskPercentage: 0.1 } },
]

const ConfigPanel = () => {
  const [config, setConfig] = useState<SimConfig>(() => loadConfig())
  const [visibility, setVisibility] = useState<Record<string, boolean>>(() => {
    const saved = loadVisibility()
    const base: Record<string, boolean> = {}
    FIELDS.forEach((f) => {
      base[f.id] = saved[f.id] ?? ['baseBet', 'balance', 'multiplier', 'chance', 'mode', 'rounds'].includes(f.id)
    })
    return base
  })
  const [showAll, setShowAll] = useState(false)
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const visibleFields = FIELDS.filter(f => visibility[f.id] || showAll)
  const activeCount = FIELDS.filter(f => visibility[f.id]).length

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
    setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
  }

  const applyPreset = (values: Partial<SimConfig>) => {
    const next = { ...config, ...values }
    setConfig(next)
    saveConfig(next)
    setSavedAt('preset')
    setFieldsOpen(true)
  }

  const resetDefaults = () => {
    setConfig({ ...DEFAULT_CONFIG })
    saveConfig({ ...DEFAULT_CONFIG })
    setSavedAt('reset')
  }

  return (
    <div className="relative h-full min-h-0">
      
      {/* ========== MAIN CONTENT ========== */}
      <div className="pr-16 pb-20 overflow-y-auto h-full scrollbar-hide">
        
        {/* Config Fields */}
        <div className="mb-4">
          {visibleFields.length === 0 ? (
            <div className="text-center py-12 text-gray-600">
              <div className="text-2xl mb-2">🎛️</div>
              <p className="text-xs">Select a preset or open fields</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {visibleFields.map((field) => (
                <div key={field.id} className="group bg-gray-900/50 rounded-lg p-2.5 border border-gray-800 hover:border-gray-700 transition-colors">
                  {/* Label */}
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div>
                      <span className="text-xs font-medium text-dark-on-surface">{field.label}</span>
                      {field.hint && <span className="text-[10px] text-gray-500 ml-1.5">{field.hint}</span>}
                    </div>
                    <button 
                      onClick={() => toggleField(field.id)} 
                      className="opacity-0 group-hover:opacity-100 text-[9px] text-gray-600 hover:text-gray-400 transition-opacity"
                    >
                      ×
                    </button>
                  </div>

                  {/* Input */}
                  {field.type === 'number' && (
                    <StableNumberInput
                      value={config[field.id] as number}
                      step={field.step ?? 0.01}
                      onChange={(v) => setValue(field.id, v as never)}
                    />
                  )}

                  {field.type === 'boolean' && (
                    <button
                      onClick={() => setValue(field.id, !config[field.id] as never)}
                      className="flex items-center justify-between w-full"
                    >
                      <span className={`text-xs ${config[field.id] ? 'text-green-400' : 'text-gray-500'}`}>
                        {config[field.id] ? 'On' : 'Off'}
                      </span>
                      <span className={`w-7 h-3.5 rounded-full relative transition-colors ${(config[field.id] as boolean) ? 'bg-green-500/50' : 'bg-gray-700'}`}>
                        <span className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-white transition-all ${(config[field.id] as boolean) ? 'left-4' : 'left-0.5'}`} />
                      </span>
                    </button>
                  )}

                  {field.type === 'select' && field.options && (
                    <select
                      value={config[field.id] as string}
                      onChange={(e) => setValue(field.id, e.target.value as never)}
                      className="w-full bg-gray-950 border border-gray-800 rounded px-2 py-1 text-xs text-dark-on-surface focus:border-gray-600 focus:outline-none"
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
      </div>

      {/* ========== FLOATING CONTROLS (Right side) ========== */}
      <div className="fixed top-20 right-4 z-20 flex flex-col gap-2">
        
        {/* Presets Panel */}
        <div className="bg-gray-900/90 backdrop-blur rounded-xl border border-gray-800 p-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              onClick={() => applyPreset(preset.values)}
              className="block p-2 hover:bg-dark-on-surface/10 rounded-lg transition-colors mb-1 last:mb-0"
              title={preset.name}
            >
              <span className="text-xl">{preset.icon}</span>
            </button>
          ))}
        </div>

        {/* Toggle Fields Button */}
        <button
          onClick={() => setFieldsOpen(!fieldsOpen)}
          className={`p-3 rounded-full transition-all relative ${
            fieldsOpen 
              ? 'bg-neon-gold text-on-neon-gold rotate-45' 
              : 'bg-dark-surface-container-low text-dark-on-surface-variant hover:text-dark-on-surface border border-dark-outline-variant'
          }`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          
          {/* Active count badge */}
          {!fieldsOpen && activeCount > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-green-500 text-gray-900 text-[10px] font-bold rounded-full flex items-center justify-center">
              {activeCount}
            </span>
          )}
        </button>

        {/* Saved indicator */}
        {savedAt && (
          <div className="text-[10px] text-green-400 text-center">
            saved
          </div>
        )}
      </div>

      {/* ========== SLIDE PANEL ========== */}
      <div className={`fixed inset-y-0 right-0 w-64 bg-gray-950 border-l border-gray-800 transform transition-transform duration-300 ease-out z-50 ${
        fieldsOpen ? 'translate-x-0' : 'translate-x-full'
      }`}>
        {/* Custom scrollbar styles */}
        <style>{`
          .custom-scrollbar::-webkit-scrollbar {
            width: 4px;
          }
          .custom-scrollbar::-webkit-scrollbar-track {
            background: transparent;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb {
            background: rgb(var(--dl-dark-outline-variant));
            border-radius: 2px;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb:hover {
            background: rgb(var(--dl-dark-outline));
          }
        `}</style>
        
        <div className="flex flex-col h-full p-4">
          
          {/* Header */}
          <div className="flex items-center justify-between mb-4 shrink-0">
            <span className="text-xs font-medium text-gray-400">Fields</span>
            <button onClick={() => setFieldsOpen(false)} className="text-gray-500 hover:text-dark-on-surface p-1">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Apply Button */}
          <button 
            onClick={() => {
              applyConfig()
              setFieldsOpen(false)
            }}
            className="w-full py-2 mb-3 bg-neon-gold text-on-neon-gold rounded-full text-xs font-medium hover:brightness-110 shrink-0"
          >
            Apply & Close
          </button>

          {/* Active count */}
          <div className="text-[10px] text-gray-500 mb-2 shrink-0">
            {activeCount} active
          </div>

          {/* Fields List - scrollable */}
          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1 pr-1">
            {FIELDS.map((field) => {
              const on = visibility[field.id]
              return (
                <button
                  key={field.id}
                  onClick={() => toggleField(field.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-all flex items-center justify-between ${
                    on ? 'bg-neon-gold/15 text-neon-gold' : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  <span className={on ? 'font-medium' : ''}>{field.label}</span>
                  <span className={`w-2 h-2 rounded-full ${on ? 'bg-dark-success' : 'bg-dark-outline/60'}`} />
                </button>
              )
            })}
          </div>

          {/* Footer */}
          <div className="mt-4 pt-3 border-t border-gray-800 space-y-2">
            <button
              onClick={() => setShowAll(!showAll)}
              className="w-full text-left text-[10px] text-gray-500 hover:text-gray-300 flex items-center gap-2"
            >
              <span className={`w-3 h-3 rounded border flex items-center justify-center ${showAll ? 'bg-neon-gold border-neon-gold' : 'border-gray-600'}`}>
                {showAll && <span className="text-on-neon-gold text-[8px]">✓</span>}
              </span>
              Show all
            </button>
            <button 
              onClick={resetDefaults}
              className="w-full py-1.5 text-[10px] text-gray-500 hover:text-gray-300"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Backdrop */}
      {fieldsOpen && (
        <div 
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40"
          onClick={() => setFieldsOpen(false)}
        />
      )}
      
      {/* Bottom spacer for scroll */}
      <div className="h-32" />
    </div>
  )
}

export default ConfigPanel
