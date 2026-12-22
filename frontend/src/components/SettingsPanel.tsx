import { useEffect, useState } from 'react'
import {
  CURRENCY_OPTIONS,
  MIN_BET_TABLE,
  STAKE_MIRRORS,
  appCacheBytes,
  clearAppCache,
  loadSettings,
  minBetForCurrency,
  saveSettings,
  type AppSettings,
} from '../lib/settings'
import {
  loadFusionConfig,
  saveFusionConfig,
  saveFusionConfigToEnv,
} from '../lib/fusion'
import { THEMES, applyTheme, themeMeta } from '../lib/themes'

const CURRENCY_LABELS: Record<string, string> = {
  trx: 'TRX (Tron)',
  usdt: 'USDT (Tether)',
  usdc: 'USDC',
  doge: 'DOGE (Dogecoin)',
  pol: 'POL / MATIC',
  sol: 'SOL (Solana)',
  ltc: 'LTC (Litecoin)',
  btc: 'BTC (Bitcoin)',
  eth: 'ETH (Ethereum)',
}

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const SettingsPanel = () => {
  const [draft, setDraft] = useState<AppSettings>(() => loadSettings())
  const [baseUrl, setBaseUrl] = useState(() => loadFusionConfig().baseUrl || STAKE_MIRRORS[0])
  const [currency, setCurrency] = useState(() => (loadFusionConfig().currency || 'trx').toLowerCase())
  const [banner, setBanner] = useState<string | null>(null)
  const [bannerError, setBannerError] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [cacheLabel, setCacheLabel] = useState(() => formatBytes(appCacheBytes()))

  useEffect(() => {
    if (!banner) return
    const timer = window.setTimeout(() => setBanner(null), 4000)
    return () => window.clearTimeout(timer)
  }, [banner])

  useEffect(() => {
    if (!confirmClear) return
    const timer = window.setTimeout(() => setConfirmClear(false), 4000)
    return () => window.clearTimeout(timer)
  }, [confirmClear])

  // Leaving Settings without saving reverts the live preview to the saved theme.
  useEffect(() => {
    return () => applyTheme(loadSettings().theme)
  }, [])

  const activeMirror = STAKE_MIRRORS.find((m) => m.replace(/\/+$/, '') === baseUrl.replace(/\/+$/, ''))
  const activeMinBet = minBetForCurrency(currency)

  const dirty =
    JSON.stringify(draft) !== JSON.stringify(loadSettings()) ||
    baseUrl.replace(/\/+$/, '') !== (loadFusionConfig().baseUrl || STAKE_MIRRORS[0]).replace(/\/+$/, '') ||
    currency !== (loadFusionConfig().currency || 'trx').toLowerCase()

  const patch = (next: Partial<AppSettings>) => {
    setDraft((prev) => ({ ...prev, ...next }))
  }

  const selectTheme = (theme: AppSettings['theme']) => {
    patch({ theme })
    applyTheme(theme)
  }

  const handleSave = async () => {
    const poll = Math.max(500, Math.min(5000, Math.round(Number(draft.livePollMs) || 500)))
    const clean: AppSettings = {
      ...draft,
      livePollMs: poll,
      maxFeedRows: draft.maxFeedRows === 100 ? 100 : draft.maxFeedRows === 25 ? 25 : 50,
    }
    setDraft(clean)
    const saved = saveSettings(clean)
    if (!saved) {
      setBannerError(true)
      setBanner('บันทึกไม่สำเร็จ — localStorage ถูกปิดอยู่')
      return
    }

    // Sync baseUrl / currency preset into the Fusion config (browser SSOT cache).
    const cfg = loadFusionConfig()
    const nextCfg = {
      ...cfg,
      baseUrl: baseUrl.trim() || STAKE_MIRRORS[0],
      currency,
      minBet: activeMinBet,
    }
    saveFusionConfig(nextCfg)
    try {
      window.dispatchEvent(new CustomEvent('dice-lab-config-saved', { detail: nextCfg }))
    } catch {
      /* ignore */
    }

    setBannerError(false)
    setBanner('บันทึกค่า Preferences + config ลง localStorage แล้ว — กำลัง sync กับ fusion.env…')
    const result = await saveFusionConfigToEnv(nextCfg)
    if (result.ok) {
      setBanner(
        `บันทึกแล้ว — Preferences ลง localStorage และ sync กับ ${result.path || 'config/fusion.env'}${typeof result.written === 'number' ? ` (${result.written} keys)` : ''}`,
      )
    } else {
      setBannerError(false)
      setBanner('บันทึก Preference ในเบราว์เซอร์แล้ว (offline) — ยัง sync fusion.env ไม่ได้: ' + (result.error || 'backend ไม่ตอบสนอง'))
    }
  }

  const handleClearCache = () => {
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    const removed = clearAppCache()
    setConfirmClear(false)
    setCacheLabel(formatBytes(appCacheBytes()))
    setDraft(loadSettings())
    setBaseUrl(STAKE_MIRRORS[0])
    setCurrency('trx')
    setBannerError(false)
    setBanner(`ล้าง cache ในเบราว์เซอร์แล้ว (${removed.length} keys) — ค่าเริ่มต้นถูกโหลดกลับมาแล้ว`)
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-gutter-md md:px-gutter-lg py-gutter-lg flex flex-col gap-gutter-lg">
      {/* Page Header + Save Action */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-neon-gold">Settings</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">
            Configure Stake mirror domain, currency presets, monitor polling, and local browser preferences.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSave()}
          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-sm rounded-lg bg-neon-gold text-on-neon-gold font-body text-label-lg uppercase tracking-wider shadow-lg hover:bg-dark-secondary-container active:scale-95 transition-transform duration-state-change"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            save
          </span>
          <span>Save Settings</span>
        </button>
      </div>

      {/* Save / Sync Banner */}
      {banner && (
        <div
          role="status"
          className={`rounded-lg px-gutter-md py-gutter-sm border flex items-center justify-between gap-gutter-md ${
            bannerError
              ? 'bg-dark-danger-container text-dark-on-danger-container border-dark-danger'
              : 'bg-dark-success-container text-dark-on-success-container border-dark-success'
          }`}
        >
          <div className="flex items-center gap-gutter-sm">
            <span
              className="material-symbols-outlined"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              {bannerError ? 'error' : 'check_circle'}
            </span>
            <span className="font-body text-body-md">{banner}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-80"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
      )}

      {/* Theme Studio */}
      <section
        aria-labelledby="theme-heading"
        className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-dark-outline-variant pb-gutter-sm">
          <div className="flex flex-col gap-gutter-xs">
            <h2
              id="theme-heading"
              className="font-body text-title-lg text-dark-on-surface flex items-center gap-gutter-sm"
            >
              <span className="material-symbols-outlined text-neon-gold" aria-hidden="true">
                palette
              </span>
              Theme Studio
            </h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              เลือกธีมได้ทันที — กด Save Settings เพื่อบันทึกใช้ครั้งถัดไป
            </p>
          </div>
          <span className="px-gutter-sm py-gutter-xs rounded-full bg-neon-gold/15 border border-neon-gold/40 font-body text-label-sm uppercase text-neon-gold">
            {themeMeta(draft.theme).name}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-gutter-md">
          {THEMES.map((theme) => {
            const active = draft.theme === theme.id
            return (
              <button
                key={theme.id}
                type="button"
                aria-pressed={active}
                aria-label={`Use ${theme.name} theme`}
                onClick={() => selectTheme(theme.id)}
                className={`group text-left rounded-lg border p-gutter-sm flex flex-col gap-gutter-sm transition-all duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-gold/60 ${
                  active
                    ? 'border-neon-gold bg-neon-gold/10 shadow-card ring-1 ring-neon-gold/50'
                    : 'border-dark-outline-variant bg-dark-surface-container-low hover:border-neon-gold/60 hover:-translate-y-0.5'
                }`}
              >
                <div
                  data-theme={theme.id}
                  className="theme-preview rounded-md overflow-hidden border border-dark-outline-variant bg-dark-surface p-gutter-sm h-24 flex flex-col gap-gutter-xs"
                >
                  <div className="flex items-center gap-gutter-xs">
                    <span className="h-2.5 w-2.5 rounded-full bg-neon-gold" />
                    <span className="h-2 w-16 rounded-full bg-dark-on-surface/80" />
                    <span className="ml-auto h-4 w-10 rounded-full bg-neon-gold/85" />
                  </div>
                  <div className="flex items-center gap-gutter-xs">
                    <span className="h-3 w-10 rounded-full bg-neon-gold/25 border border-neon-gold/40" />
                    <span className="h-3 w-8 rounded-full bg-dark-surface-container-highest" />
                    <span className="h-3 w-8 rounded-full bg-dark-surface-container-highest" />
                  </div>
                  <div className="mt-auto rounded-sm bg-dark-surface-container border border-dark-outline-variant p-gutter-xs flex items-end gap-gutter-xs">
                    <span className="h-3 w-1.5 rounded-full bg-neon-gold/70" />
                    <span className="h-5 w-1.5 rounded-full bg-neon-gold" />
                    <span className="h-4 w-1.5 rounded-full bg-dark-success" />
                    <span className="h-7 w-1.5 rounded-full bg-neon-gold/60" />
                    <span className="ml-auto h-2 w-10 rounded-full bg-dark-on-surface-variant/60" />
                  </div>
                </div>

                <div className="flex items-start justify-between gap-gutter-xs">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="font-body text-title-md text-dark-on-surface truncate">{theme.name}</span>
                    <span className="font-body text-label-sm text-dark-on-surface-variant">{theme.tagline}</span>
                  </div>
                  <span
                    className={`material-symbols-outlined text-[18px] shrink-0 ${
                      active ? 'text-neon-gold' : 'text-dark-outline group-hover:text-neon-gold'
                    }`}
                    aria-hidden="true"
                  >
                    {active ? 'check_circle' : 'radio_button_unchecked'}
                  </span>
                </div>

                <span className="font-body text-[11px] uppercase tracking-wider text-dark-on-surface-variant/80">
                  {theme.mode === 'light' ? 'Light · Daylight' : 'Dark'}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
        {/* Left Column: Stake Endpoint & Currency Presets */}
        <section aria-label="Stake Domain and Currency Presets" className="lg:col-span-7 flex flex-col gap-gutter-lg">
          <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-gutter-md border-b border-dark-outline-variant pb-gutter-sm">
              <h2 className="font-body text-title-lg text-dark-on-surface">Stake Mirror &amp; Currency Presets</h2>
              <span className="font-body text-label-sm uppercase text-neon-gold">LIVE &amp; SIM</span>
            </div>

            {/* Base URL Input + Quick Mirror Chips */}
            <div className="flex flex-col gap-gutter-sm">
              <label
                htmlFor="base-url-input"
                className="font-body text-label-sm uppercase text-dark-on-surface-variant"
              >
                Stake Base URL (baseUrl)
              </label>
              <input
                id="base-url-input"
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://stake.bz"
                className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface font-mono text-mono-md px-gutter-md py-gutter-sm focus:border-neon-gold focus:ring-2 focus:ring-neon-gold/25 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-gutter-xs">
                <span className="font-body text-label-sm text-dark-on-surface-variant mr-gutter-xs">Mirrors:</span>
                {STAKE_MIRRORS.map((url) => {
                  const host = url.replace(/^https?:\/\//, '')
                  const active = activeMirror === url
                  return (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setBaseUrl(url)}
                      aria-pressed={active}
                      className={`px-gutter-sm py-gutter-xs rounded-full font-mono text-mono-sm transition-colors duration-state-change ${
                        active
                          ? 'bg-neon-gold text-on-neon-gold'
                          : 'bg-dark-surface-container-highest text-dark-on-surface border border-dark-outline-variant hover:border-neon-gold'
                      }`}
                    >
                      {host}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Default Currency Preset + Active Min Bet Clamp */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md pt-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="default-currency-select"
                  className="font-body text-label-sm uppercase text-dark-on-surface-variant"
                >
                  Default Currency Preset
                </label>
                <select
                  id="default-currency-select"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface font-mono text-mono-md px-gutter-sm py-gutter-sm focus:border-neon-gold focus:ring-2 focus:ring-neon-gold/25 focus:outline-none"
                >
                  {CURRENCY_OPTIONS.map((code) => (
                    <option key={code} value={code}>
                      {CURRENCY_LABELS[code] ?? code.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">
                  Active Min Bet Clamp
                </span>
                <div className="rounded bg-dark-surface-container-low border border-dark-outline-variant px-gutter-md py-gutter-sm font-mono text-mono-md text-neon-gold tabular-nums">
                  {activeMinBet} {currency.toUpperCase()}
                </div>
              </div>
            </div>

            {/* Stake Minimum Bet Reference Table */}
            <div className="flex flex-col gap-gutter-xs pt-gutter-sm">
              <span className="font-body text-label-sm uppercase text-dark-on-surface-variant">
                Stake Minimum Bet Reference (Auto-clamped by Backend)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-gutter-xs font-mono text-mono-sm tabular-nums">
                {MIN_BET_TABLE.map((row) => (
                  <div
                    key={row.label}
                    className="px-gutter-sm py-gutter-xs rounded bg-dark-surface-container-low border border-dark-outline-variant flex justify-between gap-2"
                  >
                    <span className="text-dark-on-surface-variant">{row.label}</span>
                    <span className="text-dark-on-surface">{row.min}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Security Policy Callout */}
          <div className="rounded-xl bg-dark-surface-container-low border border-dark-primary p-gutter-md flex items-start gap-gutter-md">
            <span
              className="material-symbols-outlined text-neon-gold shrink-0"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              shield_lock
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-body text-title-md text-dark-on-surface">API Key Security Policy</span>
              <p className="font-body text-body-md text-dark-on-surface-variant">
                Keys matching <span className="font-mono text-mono-sm text-neon-gold">*_API_KEY</span> or{' '}
                <span className="font-mono text-mono-sm text-neon-gold">*SECRET</span> are rejected by{' '}
                <span className="font-mono text-mono-sm">/api/fusion/config</span> and are never edited here. Paste
                your Stake API key per session on the Monitor tab.
              </p>
            </div>
          </div>
        </section>

        {/* Right Column: Monitor & LocalStorage Preferences */}
        <section aria-label="Monitor and Storage Preferences" className="lg:col-span-5 flex flex-col gap-gutter-lg">
          {/* Monitor Preferences */}
          <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-body text-title-lg text-dark-on-surface border-b border-dark-outline-variant pb-gutter-sm">
              Monitor Preferences
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="poll-interval-input"
                  className="font-body text-label-sm uppercase text-dark-on-surface-variant"
                >
                  Poll Interval (ms)
                </label>
                <input
                  id="poll-interval-input"
                  type="number"
                  min="500"
                  max="5000"
                  step="100"
                  value={draft.livePollMs}
                  onChange={(e) => patch({ livePollMs: e.target.value === '' ? 500 : Number(e.target.value) })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface font-mono text-mono-md tabular-nums px-gutter-sm py-gutter-sm focus:border-neon-gold focus:ring-2 focus:ring-neon-gold/25 focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="feed-limit-select"
                  className="font-body text-label-sm uppercase text-dark-on-surface-variant"
                >
                  Max Feed Rows
                </label>
                <select
                  id="feed-limit-select"
                  value={draft.maxFeedRows}
                  onChange={(e) => patch({ maxFeedRows: Number(e.target.value) as AppSettings['maxFeedRows'] })}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface font-mono text-mono-md px-gutter-sm py-gutter-sm focus:border-neon-gold focus:ring-2 focus:ring-neon-gold/25 focus:outline-none"
                >
                  <option value={25}>25 rows</option>
                  <option value={50}>50 rows</option>
                  <option value={100}>100 rows</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-gutter-sm pt-gutter-xs">
              <label className="flex items-center justify-between gap-gutter-md p-gutter-sm rounded-lg bg-dark-surface-container-low border border-dark-outline-variant cursor-pointer">
                <span className="font-body text-body-md text-dark-on-surface">Sound alerts on Win / Stop</span>
                <input
                  type="checkbox"
                  checked={draft.soundAlerts}
                  onChange={(e) => patch({ soundAlerts: e.target.checked })}
                  className="h-4 w-4 rounded accent-neon-gold focus:ring-neon-gold"
                />
              </label>

              <label className="flex items-center justify-between gap-gutter-md p-gutter-sm rounded-lg bg-dark-surface-container-low border border-dark-outline-variant cursor-pointer">
                <span className="font-body text-body-md text-dark-on-surface">
                  Force re-read fusion.env before Start
                </span>
                <input
                  type="checkbox"
                  checked={draft.forceReread}
                  onChange={(e) => patch({ forceReread: e.target.checked })}
                  className="h-4 w-4 rounded accent-neon-gold focus:ring-neon-gold"
                />
              </label>
            </div>
          </div>

          {/* LocalStorage & Offline Cache */}
          <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-body text-title-lg text-dark-on-surface border-b border-dark-outline-variant pb-gutter-sm">
              LocalStorage &amp; Offline Sync
            </h2>

            <label className="flex items-center justify-between gap-gutter-md p-gutter-sm rounded-lg bg-dark-surface-container-low border border-dark-outline-variant cursor-pointer">
              <div className="flex flex-col">
                <span className="font-body text-body-md text-dark-on-surface">Sync SIM session across tabs</span>
                <span className="font-body text-label-sm text-dark-on-surface-variant">
                  Keeps SIM monitor &amp; offline history aligned
                </span>
              </div>
              <input
                type="checkbox"
                checked={draft.syncSimTabs}
                onChange={(e) => patch({ syncSimTabs: e.target.checked })}
                className="h-4 w-4 rounded accent-neon-gold focus:ring-neon-gold"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-gutter-md pt-gutter-sm border-t border-dark-outline-variant">
              <div className="flex flex-col">
                <span className="font-body text-body-md text-dark-on-surface">Clear Local Browser Cache</span>
                <span className="font-body text-label-sm text-dark-on-surface-variant">
                  Clears saved session key, prefs &amp; offline SIM copy · {cacheLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearCache}
                aria-live="polite"
                className={`inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-lg border font-body text-label-lg transition-colors duration-state-change ${
                  confirmClear
                    ? 'bg-neon-gold text-on-neon-gold border-neon-gold'
                    : 'bg-dark-danger-container text-dark-on-danger-container border-dark-danger hover:brightness-110'
                }`}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  delete_sweep
                </span>
                <span>{confirmClear ? 'Confirm Clear?' : 'Clear Cache'}</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      <span className="sr-only" aria-live="polite">
        {dirty ? 'Unsynced local settings in the form' : 'Settings in sync'}
      </span>
    </div>
  )
}

export default SettingsPanel
