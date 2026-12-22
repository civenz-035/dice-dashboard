import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StableNumberInput } from './StableInput'
import {
  type FusionConfig,
  type FusionEnvSource,
  DEFAULT_CURRENCY_PRESETS,
  DEFAULT_FUSION,
  loadFusionConfig,
  loadLiveApiKey,
  loadLiveRounds,
  parseCurrencyPresets,
  saveFusionConfig,
  saveFusionConfigToEnv,
  saveLiveApiKey,
  saveLiveBalances,
  saveLiveRounds,
  syncFusionConfigFromEnv,
  createNewSession,
  resetSession
} from '../lib/fusion'
import {
  type Strategy,
  cleanStrategyName,
  configFingerprint,
  deleteStrategy,
  fetchStrategies,
  loadLocalStrategies,
  saveStrategy,
} from '../lib/strategies'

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
    },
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
    },
  },
  {
    name: 'Vault',
    icon: '🔒',
    desc: 'Auto-skim profits',
    values: {
      mainMode: 2 as const,
      enableVault: true,
      autoCalBaseBet: true,
      stopProfit: 0.1,
    },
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
    },
  },
]

// ══════════════════════════════════════════════════════════════════
// SECTIONS
// ══════════════════════════════════════════════════════════════════

const CURRENCY_CATALOG = [
  'usdt',
  'thb',
  'btc',
  'eth',
  'ltc',
  'sol',
  'trx',
  'pol',
  'doge',
  'xrp',
  'bnb',
  'usdc',
]

const GROUPS = [
  { id: 'live_setting', icon: '💻', label: 'Live setting', desc: 'Bankroll & Live API' },
  { id: 'core', icon: '🎯', label: 'Core', desc: 'Mode & Wager' },
  { id: 'configurations', icon: '🚀', label: 'Configurations', desc: 'Auto, Chance & Safety' },
]

// ══════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════════════

const FusionPanel = () => {
  // Initialize with new session
  const [config, setConfig] = useState<FusionConfig>(() => {
    const savedConfig = loadFusionConfig();
    return savedConfig ? savedConfig : createNewSession();
  });
  const [activeGroup, setActiveGroup] = useState('core')
  const [lastSaved, setLastSaved] = useState<Date | null>(null)

  // ── config/fusion.env sync (SSOT) ──
  const [envSource, setEnvSource] = useState<FusionEnvSource | null>(null)
  const [envError, setEnvError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const syncedOnce = useRef(false)

  // File write-back state ("Saved → config/fusion.env")
  const [fileState, setFileState] = useState<{
    status: 'idle' | 'saving' | 'saved' | 'error'
    message?: string
  }>({ status: 'idle' })
  const fileSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Named strategies (config/strategies.json, localStorage fallback) ──
  const [strategies, setStrategies] = useState<Strategy[]>(() => loadLocalStrategies())
  const [activeStrategy, setActiveStrategy] = useState<string | null>(null)
  const [strategyName, setStrategyName] = useState('')
  const [strategyPath, setStrategyPath] = useState<string | null>(null)
  const [strategyBusy, setStrategyBusy] = useState(false)
  const [strategyNotice, setStrategyNotice] = useState<{
    kind: 'ok' | 'error' | 'offline'
    text: string
  } | null>(null)

  const persistToFile = async (cfg: FusionConfig) => {
    setFileState({ status: 'saving' })
    const result = await saveFusionConfigToEnv(cfg)
    if (!result.ok) {
      setFileState({ status: 'error', message: result.error })
      return
    }
    setFileState({
      status: 'saved',
      message: result.path ?? 'config/fusion.env',
    })
    setEnvSource((prev) => ({
      config: cfg,
      path: result.path ?? prev?.path ?? 'config/fusion.env',
      mtime: result.mtime ?? prev?.mtime ?? null,
    }))
    setEnvError(null)
  }

  /** Debounced write: field edits reach the file shortly after you stop. */
  const scheduleFileSave = (cfg: FusionConfig) => {
    if (fileSaveTimer.current !== null) clearTimeout(fileSaveTimer.current)
    setFileState({ status: 'saving' })
    fileSaveTimer.current = setTimeout(() => {
      fileSaveTimer.current = null
      void persistToFile(cfg)
    }, 600)
  }

  const flushFileSave = async (cfg: FusionConfig) => {
    if (fileSaveTimer.current !== null) {
      clearTimeout(fileSaveTimer.current)
      fileSaveTimer.current = null
    }
    await persistToFile(cfg)
  }

  useEffect(() => {
    return () => {
      if (fileSaveTimer.current !== null) clearTimeout(fileSaveTimer.current)
    }
  }, [])

  const syncFromFile = async (force = false) => {
    setSyncing(true)
    setEnvError(null)
    const source = await syncFusionConfigFromEnv(force)
    setSyncing(false)
    if (!source) {
      setEnvError('⚠ config/fusion.env unreachable — using browser values')
      return
    }
    setEnvSource(source)
    setConfig(source.config)
    setLastSaved(null)
  }

  useEffect(() => {
    if (syncedOnce.current) return
    syncedOnce.current = true
    void syncFromFile(false)
    // Runs once per mount; the lib caches the file for the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Live API state (API key + liveRounds saved in browser localStorage, never to fusion.env) ──
  const [apiKey, setApiKeyState] = useState(() => loadLiveApiKey())
  const [liveRounds, setLiveRoundsState] = useState(() => loadLiveRounds(config.maxRounds || 10))
  const setApiKey = (val: string) => {
    setApiKeyState(val)
    saveLiveApiKey(val)
  }
  const setLiveRounds = (n: number) => {
    setLiveRoundsState(n)
    saveLiveRounds(n)
  }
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
        if (data.balances && typeof data.balances === 'object') {
          saveLiveBalances(data.balances as Record<string, number>)
        }
        if (typeof data.balance === 'number' && !Number.isNaN(data.balance)) {
          setValue('startBalance', data.balance)
        }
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
    const rounds = Math.max(1, Math.floor(config.maxRounds || 1))
    const modeLabel = config.mainMode === 1 ? '1 (WAGER)' : '2 (PROFIT)'
    if (
      !confirm(
        `LIVE MODE: place up to ${rounds} REAL bets in ${currency.toUpperCase()}?

` +
          `Mode: ${modeLabel}
This uses real money.`,
      )
    ) {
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
        rounds,
        houseEdge: config.houseEdge,
        enableVault: config.enableVault,
        autoCalBaseBet: config.autoCalBaseBet,
        manualBaseBet: config.manualBaseBet,
        autoCalLossMul: config.autoCalLossMul,
        manualLossMul: config.manualLossMul,
        autoCalAllowedLoss: config.autoCalAllowedLoss,
        riskAlpha: config.riskAlpha,
        allowedLosses: config.allowedLosses,
        minBet: config.minBet,
        wagerChance: config.wagerChance,
        wagerBetPct: config.wagerBetPct,
        wagerTarget: config.wagerTarget,
        enableWagerTarget: config.enableWagerTarget,
        lossCutPct: config.lossCutPct,
        recoverProfitPct: config.recoverProfitPct,
        autoChance: config.autoChance,
        chanceMin: config.chanceMin,
        chanceMax: config.chanceMax,
        chanceFixed: config.chanceFixed,
        randomOnWin: config.randomOnWin,
        randomOnLose: config.randomOnLose,
        riskBonusPct: config.riskBonusPct,
        stopProfit: config.stopProfit,
        stopLoss: config.stopLoss,
        stopLossStreak: config.stopLossStreak,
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
    // Browser cache first (instant), then debounce the real fusion.env write.
    saveFusionConfig(newConfig)
    scheduleFileSave(newConfig)
    setLastSaved(new Date())
  }

  const applyPreset = (values: Partial<FusionConfig>) => {
    const newConfig = { ...config, ...values }
    setConfig(newConfig)
    saveFusionConfig(newConfig)
    void flushFileSave(newConfig)
    setActiveGroup('core')
    setActiveStrategy(null)
    setLastSaved(new Date())
  }

  const handleSave = async () => {
    saveFusionConfig(config)
    await flushFileSave(config)
    setLastSaved(new Date())
  }

  const handleReset = () => {
    setConfig(DEFAULT_FUSION)
    saveFusionConfig(DEFAULT_FUSION)
    void flushFileSave(DEFAULT_FUSION)
    setActiveStrategy(null)
    setLastSaved(new Date())
  }

  // ══════════════════════════════════════════════════════════════════
  // NAMED STRATEGIES
  // ══════════════════════════════════════════════════════════════════

  const applyStrategyResult = (result: {
    ok: boolean
    strategies: Strategy[]
    path?: string
    error?: string
    offline?: boolean
  }) => {
    setStrategies(result.strategies)
    if (result.path) setStrategyPath(result.path)
    if (result.offline) {
      setStrategyNotice({
        kind: 'offline',
        text: `⚠ backend ไม่ตอบ — เก็บไว้ใน browser นี้ก่อน (${result.error ?? 'offline'})`,
      })
    }
  }

  const refreshStrategies = async () => {
    setStrategyBusy(true)
    const result = await fetchStrategies()
    setStrategyBusy(false)
    applyStrategyResult(result)
    if (result.ok) {
      setStrategyNotice(
        result.strategies.length
          ? { kind: 'ok', text: `โหลด ${result.strategies.length} strategy จาก ${result.path ?? 'backend'}` }
          : { kind: 'ok', text: 'ยังไม่มี strategy — ตั้งค่าแล้วกด Save current' },
      )
    }
  }

  useEffect(() => {
    void refreshStrategies()
    // Once per mount; the Reload button refreshes on demand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Apply a saved snapshot to the UI and write it to fusion.env (the SSOT). */
  const applyStrategy = (strategy: Strategy) => {
    const newConfig: FusionConfig = { ...DEFAULT_FUSION, ...strategy.config }
    setConfig(newConfig)
    saveFusionConfig(newConfig)
    void flushFileSave(newConfig)
    setActiveStrategy(strategy.name)
    setLastSaved(new Date())
    setStrategyNotice({ kind: 'ok', text: `โหลด strategy “${strategy.name}” → fusion.env` })
  }

  const handleSaveStrategy = async () => {
    const clean = cleanStrategyName(strategyName)
    if (!clean) {
      setStrategyNotice({
        kind: 'error',
        text: 'ใส่ชื่อ strategy ก่อน (1-60 ตัวอักษร, ห้ามมี / หรือ \)',
      })
      return
    }
    const exists = strategies.some((s) => s.name === clean)
    if (
      exists &&
      !confirm(`มี strategy ชื่อ “${clean}” อยู่แล้ว — เขียนทับด้วยค่าปัจจุบัน?`)
    ) {
      return
    }
    setStrategyBusy(true)
    const result = await saveStrategy(clean, config)
    setStrategyBusy(false)
    applyStrategyResult(result)
    if (result.ok || result.offline) {
      setActiveStrategy(clean)
      setStrategyName('')
    }
    if (result.ok) {
      setStrategyNotice({ kind: 'ok', text: `บันทึก strategy “${clean}” แล้ว` })
    } else if (!result.offline) {
      setStrategyNotice({ kind: 'error', text: result.error ?? 'บันทึกไม่สำเร็จ' })
    }
  }

  const handleDeleteStrategy = async (name: string) => {
    if (!confirm(`ลบ strategy “${name}”? (ไม่กระทบ fusion.env)`)) return
    setStrategyBusy(true)
    const result = await deleteStrategy(name)
    setStrategyBusy(false)
    applyStrategyResult(result)
    if (activeStrategy === name) setActiveStrategy(null)
    if (result.ok) {
      setStrategyNotice({ kind: 'ok', text: `ลบ strategy “${name}” แล้ว` })
    } else if (!result.offline) {
      setStrategyNotice({ kind: 'error', text: result.error ?? 'ลบไม่สำเร็จ' })
    }
  }

  const activeStrategyObj = strategies.find((s) => s.name === activeStrategy) ?? null
  const strategyDirty =
    activeStrategyObj !== null &&
    configFingerprint(config) !== configFingerprint(activeStrategyObj.config)

  // ══════════════════════════════════════════════════════════════════
  // FIELD RENDERERS
  // ══════════════════════════════════════════════════════════════════

  const Field = ({
    label,
    hint,
    children,
  }: {
    label: string
    hint?: string
    children: ReactNode
  }) => (
    <div className="bg-surface/60 border border-border rounded-lg p-3">
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <span className="text-xs font-medium text-text">{label}</span>
        {hint && <span className="text-[10px] text-muted">{hint}</span>}
      </div>
      {children}
    </div>
  )

  const NumberField = ({
    label,
    hint,
    value,
    onChange,
    step = 0.01,
    suffix = '',
  }: {
    label: string
    hint?: string
    value: number
    onChange: (v: number) => void
    step?: number
    suffix?: string
  }) => (
    <Field label={label} hint={hint}>
      <div className="relative">
        <StableNumberInput
          value={value}
          step={step}
          onChange={onChange}
          className="w-full bg-background border border-border rounded-lg px-2.5 py-2 text-xs font-mono text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 pr-7"
        />
        {suffix && (
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted">
            {suffix}
          </span>
        )}
      </div>
    </Field>
  )

  const ToggleField = ({
    label,
    hint,
    value,
    onChange,
  }: {
    label: string
    hint?: string
    value: boolean
    onChange: (v: boolean) => void
  }) => (
    <Field label={label} hint={hint}>
      <div className="flex items-center justify-between gap-3">
        <span className={`text-xs font-medium ${value ? 'text-accent' : 'text-muted'}`}>
          {value ? 'ON' : 'OFF'}
        </span>
        <button
          type="button"
          onClick={() => onChange(!value)}
          aria-pressed={value}
          className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${
            value ? 'bg-accent' : 'bg-dark-outline'
          }`}
        >
          <span
            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
              value ? 'left-[22px]' : 'left-0.5'
            }`}
          />
        </button>
      </div>
    </Field>
  )

  const SelectField = ({
    label,
    hint,
    value,
    options,
    onChange,
    labels,
  }: {
    label: string
    hint?: string
    value: string | number
    options: (string | number)[]
    onChange: (v: any) => void
    labels?: Record<string | number, string>
  }) => (
    <Field label={label} hint={hint}>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || e.target.value)}
        className="w-full bg-background border border-border rounded-lg px-2.5 py-2 text-xs text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {labels?.[opt] || opt}
          </option>
        ))}
      </select>
    </Field>
  )

  // ══════════════════════════════════════════════════════════════════
  // GROUP CONTENT
  // ══════════════════════════════════════════════════════════════════

  const selectedPresets = parseCurrencyPresets(config.currencyPresets)
  const allPresetOptions = Array.from(new Set([...CURRENCY_CATALOG, ...selectedPresets]))
  const toggleCurrencyPreset = (code: string) => {
    const lower = code.toLowerCase()
    const exists = selectedPresets.includes(lower)
    if (exists && selectedPresets.length <= 1) return // keep at least 1
    const next = exists
      ? selectedPresets.filter((c) => c !== lower)
      : [...selectedPresets, lower]
    setValue('currencyPresets', next.join(','))
  }

  const renderGroupContent = () => {
    switch (activeGroup) {
      case 'live_setting':
        return (
          <div className="space-y-3">
            {/* Bankroll */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <NumberField
                label="Start balance"
                hint="Default = live balance (Check API)"
                value={config.startBalance}
                onChange={v => setValue('startBalance', v)}
                step={0.01}
              />
              <NumberField
                label="Minimum bet"
                hint="Floor"
                value={config.minBet}
                onChange={v => setValue('minBet', v)}
                step={0.001}
              />
            </div>

            {/* Currency Preset for Monitor Live Dropdown */}
            <div className="bg-surface/60 border border-border rounded-lg p-3">
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <span className="text-xs font-medium text-text">Monitor currency presets</span>
                <span className="text-[10px] text-muted">
                  Shown in Monitor (LIVE) dropdown · saved to fusion.env
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {allPresetOptions.map((code) => {
                  const active = selectedPresets.includes(code)
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => toggleCurrencyPreset(code)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border transition-colors ${
                        active
                          ? 'bg-accent/20 border-accent text-accent'
                          : 'bg-background border-border text-muted hover:text-text'
                      }`}
                    >
                      {active ? '✓ ' : ''}
                      {code.toUpperCase()}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Live API */}
            <div className="bg-red-950/40 border border-red-800/50 rounded-lg p-3 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-red-400">🔴 Real money</div>
                <div className="text-[10px] text-red-500/80">Places live bets on Stake</div>
              </div>
              <span className="text-[10px] text-muted font-mono">live_api.py</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="bg-surface/60 border border-border rounded-lg p-3 sm:col-span-2">
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                  <span className="text-xs font-medium text-text">API key</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-emerald-400">saved in browser (localStorage)</span>
                    {apiKey && (
                      <button
                        type="button"
                        onClick={() => setApiKey('')}
                        className="text-[10px] text-red-400 hover:text-red-300 underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="password"
                  placeholder="STAKE_API_KEY"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="w-full bg-background border border-border rounded-lg px-2.5 py-2 text-xs font-mono text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
                />
              </div>

              <SelectField
                label="Currency"
                value={currency}
                options={Array.from(new Set([...(selectedPresets.length ? selectedPresets : DEFAULT_CURRENCY_PRESETS), currency]))}
                labels={Object.fromEntries(
                  Array.from(new Set([...(selectedPresets.length ? selectedPresets : DEFAULT_CURRENCY_PRESETS), currency])).map((c) => [c, c.toUpperCase()]),
                )}
                onChange={(v) => setValue('currency', v)}
              />
              <SelectField
                label="Base URL"
                value={baseUrl}
                options={['https://stake.bz', 'https://stake.com', 'https://playstake.club']}
                onChange={(v) => setValue('baseUrl', v)}
              />
              <NumberField
                label="Max rounds (live)"
                hint="Fusion maxRounds"
                value={config.maxRounds}
                step={10}
                onChange={(v) => setValue('maxRounds', Math.max(1, Math.floor(v)))}
              />
              <div className="bg-surface/60 border border-border rounded-lg p-3">
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                  <span className="text-xs font-medium text-text">Monitor live rounds</span>
                  <span className="text-[10px] text-muted">Per Run Live</span>
                </div>
                <select
                  aria-label="Monitor live rounds limit"
                  value={liveRounds}
                  onChange={(e) => setLiveRounds(Number(e.target.value))}
                  className="w-full bg-background border border-border rounded-lg px-2.5 py-2 text-xs font-mono text-text focus:border-accent focus:outline-none"
                >
                  {[5, 10, 25, 50, 100, 500, ...(config.maxRounds > 0 && ![5, 10, 25, 50, 100, 500].includes(config.maxRounds) ? [config.maxRounds] : [])].map((n) => (
                    <option key={n} value={n}>
                      {n} rounds{n === config.maxRounds ? ' (cfg)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={checkLive}
                disabled={checking || !apiKey.trim()}
                className="py-2 rounded-lg text-xs font-medium bg-gray-800 text-dark-on-surface hover:bg-gray-700 disabled:opacity-40 transition-colors"
              >
                {checking ? 'Checking…' : '🔌 Check API'}
              </button>
              <button
                onClick={runLive}
                disabled={runningLive || !liveStatus?.connected}
                className="py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:brightness-110 disabled:opacity-40 transition-colors"
              >
                {runningLive ? 'Running…' : '🚀 Run live'}
              </button>
            </div>

            {liveStatus && (
              <div className="bg-background rounded-lg p-2.5 border border-border text-[11px]">
                {liveStatus.connected ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-success">✅ Connected</span>
                    <span className="text-text font-mono">
                      {liveStatus.balance?.toFixed(8)} {currency.toUpperCase()}
                    </span>
                    <span className="text-muted">{liveStatus.latency}ms</span>
                    <span className="text-emerald-400/80 text-[10px]">· Start balance synced</span>
                  </div>
                ) : (
                  <span className="text-danger break-words">❌ {liveStatus.error}</span>
                )}
              </div>
            )}

            {liveResult && (
              <div className="bg-background rounded-lg p-2.5 border border-border text-[11px] grid grid-cols-3 gap-1">
                <div>Rounds <b className="font-mono text-text">{liveResult.rounds}</b></div>
                <div>
                  W/L{' '}
                  <span className="text-success">{liveResult.wins}</span>/
                  <span className="text-danger">{liveResult.losses}</span>
                </div>
                <div>
                  Net{' '}
                  <span className={liveResult.net_pnl >= 0 ? 'text-success' : 'text-danger'}>
                    {liveResult.net_pnl >= 0 ? '+' : ''}
                    {liveResult.net_pnl?.toFixed(8)}
                  </span>
                </div>
                <div>Start <span className="font-mono text-muted">{liveResult.start_balance?.toFixed(8)}</span></div>
                <div>Final <span className="font-mono text-muted">{liveResult.final_balance?.toFixed(8)}</span></div>
                <div>Wager <span className="font-mono text-muted">{liveResult.total_wagered?.toFixed(8)}</span></div>
              </div>
            )}
          </div>
        )

      case 'core':
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <SelectField
                label="Strategy mode"
                hint="Engine"
                value={config.mainMode}
                options={[1, 2]}
                onChange={v => setValue('mainMode', v)}
                labels={MODE_NAMES}
              />
              <ToggleField label="Profit vault" hint="Skim wins" value={config.enableVault} onChange={v => setValue('enableVault', v)} />
            </div>

            {config.mainMode === 1 && (
              <div className="pt-2 border-t border-border/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-cyan-300">⚡ Wager &amp; Recovery</span>
                  <span className="text-[10px] text-muted">Mode 1: Wager + Recovery</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <NumberField label="Wager chance" hint="Mode 1" value={config.wagerChance} onChange={v => setValue('wagerChance', v)} step={0.5} suffix="%" />
                  <NumberField label="Bet % of balance" hint="Size" value={config.wagerBetPct} onChange={v => setValue('wagerBetPct', v)} step={0.1} suffix="%" />
                  <NumberField label="Wager target" hint="Goal" value={config.wagerTarget} onChange={v => setValue('wagerTarget', v)} step={10} />
                  <ToggleField label="Stop at target" value={config.enableWagerTarget} onChange={v => setValue('enableWagerTarget', v)} />
                  <NumberField label="Loss cut" hint="Drawdown" value={config.lossCutPct} onChange={v => setValue('lossCutPct', v)} step={0.5} suffix="%" />
                  <NumberField label="Recover profit" hint="Target" value={config.recoverProfitPct} onChange={v => setValue('recoverProfitPct', v)} step={0.5} suffix="%" />
                </div>
              </div>
            )}
          </div>
        )

      case 'configurations':
        return (
          <div className="space-y-4">
            {/* Auto */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-text">🤖 Auto Calculation</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <ToggleField label="Auto base bet" hint="Balance ÷ divisor" value={config.autoCalBaseBet} onChange={v => setValue('autoCalBaseBet', v)} />
                {!config.autoCalBaseBet && (
                  <NumberField label="Manual base bet" hint="Fixed" value={config.manualBaseBet} onChange={v => setValue('manualBaseBet', v)} step={0.001} />
                )}

                <ToggleField label="Auto loss multiplier" hint="Dynamic" value={config.autoCalLossMul} onChange={v => setValue('autoCalLossMul', v)} />
                {!config.autoCalLossMul && (
                  <NumberField label="Manual loss multiplier" hint="Fixed" value={config.manualLossMul} onChange={v => setValue('manualLossMul', v)} step={0.001} />
                )}

                <ToggleField label="Auto allowed losses" hint="From risk" value={config.autoCalAllowedLoss} onChange={v => setValue('autoCalAllowedLoss', v)} />
                {!config.autoCalAllowedLoss && (
                  <NumberField label="Allowed losses" hint="Max streak" value={config.allowedLosses} onChange={v => setValue('allowedLosses', v)} step={1} />
                )}

                {config.autoCalAllowedLoss && (
                  <NumberField label="Risk alpha (α)" hint="Tolerance" value={config.riskAlpha} onChange={v => setValue('riskAlpha', v)} step={0.001} />
                )}
              </div>
            </div>

            {/* Chance */}
            <div className="pt-2 border-t border-border/60 space-y-2">
              <div className="text-[11px] font-bold text-text">🎲 Chance &amp; Multiplier</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <ToggleField label="Randomize chance" hint="Per round" value={config.autoChance} onChange={v => setValue('autoChance', v)} />
                {config.autoChance ? (
                  <>
                    <NumberField label="Chance min" hint="Range" value={config.chanceMin} onChange={v => setValue('chanceMin', v)} step={0.1} suffix="%" />
                    <NumberField label="Chance max" hint="Range" value={config.chanceMax} onChange={v => setValue('chanceMax', v)} step={0.1} suffix="%" />
                    <div className="grid grid-cols-2 gap-2">
                      <ToggleField label="On win" value={config.randomOnWin} onChange={v => setValue('randomOnWin', v)} />
                      <ToggleField label="On loss" value={config.randomOnLose} onChange={v => setValue('randomOnLose', v)} />
                    </div>
                  </>
                ) : (
                  <NumberField label="Chance" hint="Fixed" value={config.chanceFixed} onChange={v => setValue('chanceFixed', v)} step={0.1} suffix="%" />
                )}
                <NumberField label="Multiplier bonus" hint="Boost" value={config.riskBonusPct} onChange={v => setValue('riskBonusPct', v)} step={1} suffix="%" />
              </div>
            </div>

            {/* Safety */}
            <div className="pt-2 border-t border-border/60 space-y-2">
              <div className="text-[11px] font-bold text-text">🛡️ Safety Caps</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <NumberField label="Stop profit" hint="ROI target" value={config.stopProfit} onChange={v => setValue('stopProfit', v)} step={0.1} suffix="×" />
                <NumberField label="Stop loss" hint="Max drawdown" value={config.stopLoss} onChange={v => setValue('stopLoss', v)} step={0.1} suffix="×" />
                <NumberField label="Max loss streak" hint="Stops run" value={config.stopLossStreak} onChange={v => setValue('stopLossStreak', v)} step={1} />
              </div>
            </div>
          </div>
        )

      default:
        return null
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // SUMMARY VALUES
  // ══════════════════════════════════════════════════════════════════

  const summary = [
    { label: 'Mode', value: config.mainMode === 1 ? 'Wager' : 'Profit' },
    {
      label: 'Base bet',
      value: config.autoCalBaseBet ? 'AUTO' : String(config.manualBaseBet),
    },
    {
      label: 'Chance',
      value:
        config.mainMode === 1
          ? `${config.wagerChance}%`
          : config.autoChance
          ? `${config.chanceMin}–${config.chanceMax}%`
          : `${config.chanceFixed}%`,
    },
    {
      label: 'Loss mul',
      value: config.autoCalLossMul ? 'AUTO' : `${config.manualLossMul}×`,
    },
    { label: 'Vault', value: config.enableVault ? 'ON' : 'OFF' },
  ]

  const activeMeta = GROUPS.find((g) => g.id === activeGroup) ?? GROUPS[0]

  // ══════════════════════════════════════════════════════════════════
  // RENDER
  // ══════════════════════════════════════════════════════════════════

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="w-full max-w-4xl mx-auto pb-8">

        {/* ── Page heading (Midnight Obsidian) ───────────────────── */}
        <div className="pt-2 pb-3">
          <div className="text-label-sm uppercase tracking-[0.2em] text-neon-gold">Fusion Strategy Engine</div>
          <h1 className="mt-1 font-headline text-headline-md text-dark-on-surface">ปรับแต่งกลยุทธ์ · เขียนลง fusion.env</h1>
        </div>

        {/* ── Toolbar: mode + save/reset ─────────────────────────── */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 bg-dark-surface-container-highest rounded-full text-xs text-dark-on-surface">
              {MODE_NAMES[config.mainMode]}
            </span>
            {config.enableVault && (
              <span className="px-3 py-1 bg-success/15 text-success rounded-full text-xs">
                🔒 Vault
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {lastSaved && (
              <span className="text-[10px] text-success">
                Saved {lastSaved.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
            <button
              onClick={() => void syncFromFile(true)}
              disabled={syncing}
              title={envSource ? `Reload ${envSource.path}` : 'Read config/fusion.env'}
              className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted hover:text-accent hover:border-accent transition disabled:opacity-50"
            >
              {syncing ? 'Loading…' : '⟳ fusion.env'}
            </button>
            <button
              onClick={() => void handleSave()}
              className="px-4 py-1.5 rounded-lg bg-accent text-on-neon-gold text-xs font-semibold hover:brightness-110 transition"
              title="Write these values into config/fusion.env"
            >
              Save → fusion.env
            </button>
            <button
              onClick={handleReset}
              className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted hover:text-text hover:border-accent transition"
            >
              Reset
            </button>
            <button
              onClick={() => {
                const newConfig = resetSession(config);
                setConfig(newConfig);
                saveFusionConfig(newConfig);
                void flushFileSave(newConfig);
                setLastSaved(new Date());
              }}
              className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted hover:text-text hover:border-accent transition"
              title="Reset session (clear history and create new session ID)"
            >
              Reset Session
            </button>
          </div>
        </div>

        {/* ── SSOT source (config/fusion.env) ────────────────────── */}
        <div className="mt-1.5 text-[10px] flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {envSource ? (
            <span className="text-success">
              ✓ Loaded from <span className="font-mono">{envSource.path}</span>
              {envSource.mtime
                ? ` · ${new Date(envSource.mtime * 1000).toLocaleString()}`
                : ''}
            </span>
          ) : (
            <span className={envError ? 'text-danger' : 'text-muted'}>
              {envError ?? 'Loading config/fusion.env…'}
            </span>
          )}
          {fileState.status === 'saving' && (
            <span className="text-muted">· writing config/fusion.env…</span>
          )}
          {fileState.status === 'saved' && (
            <span className="text-success">
              · saved <span className="font-mono">{fileState.message}</span>
            </span>
          )}
          {fileState.status === 'error' && (
            <span className="text-danger">· file save failed: {fileState.message}</span>
          )}
        </div>

        {/* ── Named strategies (saved snapshots) ─────────────────── */}
        <div className="mt-3 rounded-xl border border-border bg-surface/40 p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wide text-muted mr-1">
              My strategies
            </span>

            {strategies.length === 0 && (
              <span className="text-[11px] text-muted">
                ยังไม่มี — ตั้งค่าให้ถูกใจแล้วตั้งชื่อแล้วกด Save current
              </span>
            )}

            {strategies.length > 0 && (
              <span className="text-[10px] text-success mr-1">
                👆 คลิกชื่อด้านล่างเพื่อโหลดใช้งาน
              </span>
            )}

            {strategies.map((strategy) => {
              const isActive = strategy.name === activeStrategy
              return (
                <span
                  key={strategy.name}
                  className={`inline-flex items-center rounded-lg border text-xs transition-all ${
                    isActive
                      ? 'border-accent bg-accent/15 text-accent shadow-sm'
                      : 'border-border bg-surface/60 text-muted hover:border-accent hover:text-accent hover:bg-accent/5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applyStrategy(strategy)}
                    title={`📥 โหลด "${strategy.name}" ลง fusion.env`}
                    className="pl-2.5 pr-1 py-1.5 flex items-center gap-1 font-medium"
                  >
                    {isActive ? (
                      <span className="text-success">✓</span>
                    ) : (
                      <span className="opacity-50">📥</span>
                    )}
                    {strategy.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteStrategy(strategy.name)}
                    disabled={strategyBusy}
                    title={`ลบ "${strategy.name}"`}
                    className="pr-2 pl-1 py-1.5 opacity-60 hover:opacity-100 hover:text-danger disabled:opacity-30 text-sm"
                  >
                    ×
                  </button>
                </span>
              )
            })}

            <button
              type="button"
              onClick={() => void refreshStrategies()}
              disabled={strategyBusy}
              title="อ่าน config/strategies.json ใหม่"
              className="ml-auto px-2 py-1 rounded-lg border border-border text-[11px] text-muted hover:text-accent hover:border-accent transition disabled:opacity-40"
            >
              {strategyBusy ? '…' : '⟳'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            <input
              value={strategyName}
              onChange={(e) => setStrategyName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveStrategy()
              }}
              placeholder="ชื่อ strategy เช่น Vault-5%"
              maxLength={60}
              className="flex-1 min-w-[160px] bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-text placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
            <button
              type="button"
              onClick={() => void handleSaveStrategy()}
              disabled={strategyBusy}
              className="px-3 py-1.5 rounded-lg bg-accent text-on-neon-gold text-xs font-semibold hover:brightness-110 disabled:opacity-40 transition"
              title="บันทึกค่าปัจจุบันทั้งชุดเป็น strategy นี้"
            >
              💾 Save current
            </button>

            {strategyDirty && (
              <span className="text-[10px] text-warning">
                ● แก้จาก “{activeStrategy}” แล้ว — กด Save current เพื่อทับ
              </span>
            )}
            {!strategyDirty && strategyNotice && (
              <span
                className={`text-[10px] ${
                  strategyNotice.kind === 'error'
                    ? 'text-danger'
                    : strategyNotice.kind === 'offline'
                    ? 'text-warning'
                    : 'text-success'
                }`}
              >
                {strategyNotice.text}
              </span>
            )}
          </div>

          <div className="text-[10px] text-muted mt-1.5">
            เก็บที่ <span className="font-mono">{strategyPath ?? 'config/strategies.json'}</span>{' '}
            · โหลดแล้วเขียนลง <span className="font-mono">fusion.env</span> ทันที
          </div>
        </div>

        {/* ── Presets ────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center gap-1.5 mt-3">
          <span className="text-[10px] uppercase tracking-wide text-muted mr-1">
            Built-in
          </span>
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              onClick={() => applyPreset(preset.values)}
              title={preset.desc}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface/60 text-xs text-muted hover:border-accent hover:text-accent transition-colors"
            >
              <span>{preset.icon}</span>
              <span>{preset.name}</span>
            </button>
          ))}
        </div>

        {/* ── Current config at a glance ─────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 mt-3">
          {summary.map((item) => (
            <div
              key={item.label}
              className="bg-surface/60 border border-border rounded-lg px-2.5 py-1.5"
            >
              <div className="text-[9px] uppercase tracking-wide text-muted">{item.label}</div>
              <div className="text-xs font-mono text-text truncate">{item.value}</div>
            </div>
          ))}
        </div>

        {/* ── Section navigation ─────────────────────────────────── */}
        <div className="flex flex-wrap gap-1 mt-4 p-1 bg-surface rounded-xl border border-border">
          {GROUPS.map((group) => (
            <button
              key={group.id}
              onClick={() => setActiveGroup(group.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeGroup === group.id
                  ? 'bg-dark-inverse-surface text-dark-inverse-on-surface'
                  : 'text-muted hover:text-text hover:bg-dark-on-surface/10'
              }`}
            >
              <span>{group.icon}</span>
              <span>{group.label}</span>
            </button>
          ))}
        </div>

        {/* ── Active section ─────────────────────────────────────── */}
        <div className="mt-3 bg-card border border-border rounded-xl p-4 min-h-[220px]">
          <div className="flex items-baseline gap-2 mb-3">
            <h3 className="text-sm font-semibold text-text">
              {activeMeta.icon} {activeMeta.label}
            </h3>
            <span className="text-[11px] text-muted">{activeMeta.desc}</span>
          </div>
          {renderGroupContent()}
        </div>

        <p className="text-[10px] text-muted mt-3">
          Edits write straight to <span className="font-mono">config/fusion.env</span>{' '}
          (debounced) · <span className="font-mono">⟳ fusion.env</span> reloads the file ·
          the live monitor re-reads the file before every run
        </p>
      </div>
    </div>
  )
}

export default FusionPanel