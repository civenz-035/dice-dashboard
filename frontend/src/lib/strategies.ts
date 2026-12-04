// Named strategy snapshots for the Fusion tab.
//
// Backend is the shared store (`config/strategies.json` beside fusion.env on
// the API host, i.e. the phone). localStorage mirrors the list so the UI still
// works when /api is unreachable (502 / phone asleep) and so tab switches are
// instant. The backend list wins whenever a request succeeds.

import { DEFAULT_FUSION, type FusionConfig } from './fusion'

export type Strategy = {
  name: string
  createdAt: string
  updatedAt: string
  config: Partial<FusionConfig>
}

export type StrategyListResult = {
  ok: boolean
  strategies: Strategy[]
  path?: string
  error?: string
  /** True when the request failed and the list came from localStorage. */
  offline?: boolean
}

export const STRATEGIES_KEY = 'dice-lab-fusion-strategies'
export const PENDING_KEY = 'dice-lab-fusion-strategies-pending'

const NAME_MAX = 60

/** Reject shapes the UI cannot render safely (mirrors the backend rules). */
export function cleanStrategyName(name: string): string | null {
  const text = name.trim()
  if (!text || text.length > NAME_MAX) return null
  if (/[\u0000-\u001f/\\]/.test(text)) return null
  return text
}

function sanitize(list: unknown): Strategy[] {
  if (!Array.isArray(list)) return []
  const out: Strategy[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Partial<Strategy>
    const name = typeof raw.name === 'string' ? cleanStrategyName(raw.name) : null
    if (!name || !raw.config || typeof raw.config !== 'object') continue
    out.push({
      name,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      config: raw.config as Partial<FusionConfig>,
    })
  }
  return out
}

export function loadLocalStrategies(): Strategy[] {
  try {
    const raw = localStorage.getItem(STRATEGIES_KEY)
    return raw ? sanitize(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

export function saveLocalStrategies(strategies: Strategy[]): void {
  try {
    localStorage.setItem(STRATEGIES_KEY, JSON.stringify(strategies))
  } catch {
    /* storage unavailable — keep in-memory only */
  }
}

/** Saves made while /api was down; pushed to the backend on reconnect. */
export function loadPendingStrategies(): Strategy[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY)
    return raw ? sanitize(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

export function savePendingStrategies(strategies: Strategy[]): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(strategies))
  } catch {
    /* ignore */
  }
}

export function removePendingStrategy(name: string): void {
  const next = loadPendingStrategies().filter((s) => s.name !== name)
  savePendingStrategies(next)
}

const FIELDS = Object.keys(DEFAULT_FUSION).sort() as (keyof FusionConfig)[]

/** Stable comparison string: same values in any key order compare equal. */
export function configFingerprint(cfg: Partial<FusionConfig>): string {
  const full = { ...DEFAULT_FUSION, ...cfg }
  return JSON.stringify(FIELDS.map((field) => [field, full[field] ?? null]))
}

async function readJson(res: Response): Promise<any> {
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

type PostResult = {
  ok: boolean
  strategies?: Strategy[]
  path?: string
  error?: string
}

async function postStrategy(name: string, cfg: Partial<FusionConfig>): Promise<PostResult> {
  try {
    const res = await fetch('/api/fusion/strategies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, config: cfg }),
    })
    const data = await readJson(res)
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` }
    }
    return {
      ok: true,
      strategies: sanitize(data.strategies),
      path: typeof data.path === 'string' ? data.path : undefined,
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Strategy store unreachable' }
  }
}

/** Push strategies saved during an outage; keeps the ones that still fail. */
export async function flushPendingStrategies(): Promise<PostResult> {
  const pending = loadPendingStrategies()
  if (!pending.length) return { ok: false }

  const remaining: Strategy[] = []
  let last: PostResult | null = null
  for (const item of pending) {
    const result = await postStrategy(item.name, item.config)
    if (result.ok) last = result
    else remaining.push(item)
  }
  savePendingStrategies(remaining)
  return last ?? { ok: false, error: remaining[0] ? 'Strategy store unreachable' : undefined }
}

export async function fetchStrategies(): Promise<StrategyListResult> {
  try {
    const res = await fetch('/api/fusion/strategies')
    const data = await readJson(res)
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        strategies: loadLocalStrategies(),
        error: data?.error || `HTTP ${res.status}`,
        offline: true,
      }
    }

    let strategies = sanitize(data.strategies)
    let path = typeof data.path === 'string' ? data.path : undefined

    // Reconnected: upload anything that was saved while the backend was down.
    if (loadPendingStrategies().length) {
      const pushed = await flushPendingStrategies()
      if (pushed.ok && pushed.strategies) {
        strategies = pushed.strategies
        path = pushed.path ?? path
      }
      // Anything that still failed stays visible from the local mirror.
      const remaining = loadPendingStrategies()
      if (remaining.length) {
        const names = new Set(remaining.map((s) => s.name))
        strategies = [...remaining, ...strategies.filter((s) => !names.has(s.name))]
      }
    }

    saveLocalStrategies(strategies)
    return { ok: true, strategies, path }
  } catch (e) {
    return {
      ok: false,
      strategies: loadLocalStrategies(),
      error: e instanceof Error ? e.message : 'Strategy store unreachable',
      offline: true,
    }
  }
}

export async function saveStrategy(
  name: string,
  cfg: FusionConfig,
): Promise<StrategyListResult> {
  const clean = cleanStrategyName(name)
  if (!clean) {
    return {
      ok: false,
      strategies: loadLocalStrategies(),
      error: 'ชื่อ strategy ต้องมี 1-60 ตัวอักษร และห้ามมี / หรือ \\',
    }
  }

  const result = await postStrategy(clean, cfg)
  if (result.ok) {
    removePendingStrategy(clean)
    const strategies = result.strategies ?? loadLocalStrategies()
    saveLocalStrategies(strategies)
    return { ok: true, strategies, path: result.path }
  }

  // Offline: keep the snapshot locally AND queue it for the next successful call.
  const local = loadLocalStrategies().filter((s) => s.name !== clean)
  const now = new Date().toISOString()
  const snapshot: Strategy = {
    name: clean,
    createdAt: now,
    updatedAt: now,
    config: { ...cfg },
  }
  local.unshift(snapshot)
  saveLocalStrategies(local)
  savePendingStrategies([...loadPendingStrategies().filter((s) => s.name !== clean), snapshot])
  return {
    ok: false,
    strategies: local,
    error: result.error ?? 'Strategy store unreachable',
    offline: true,
  }
}

export async function deleteStrategy(name: string): Promise<StrategyListResult> {
  const clean = cleanStrategyName(name)
  if (!clean) {
    return { ok: false, strategies: loadLocalStrategies(), error: 'Invalid strategy name' }
  }

  try {
    const res = await fetch(`/api/fusion/strategies/${encodeURIComponent(clean)}`, {
      method: 'DELETE',
    })
    const data = await readJson(res)
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        strategies: loadLocalStrategies(),
        error: data?.error || `HTTP ${res.status}`,
        offline: true,
      }
    }
    removePendingStrategy(clean)
    const strategies = sanitize(data.strategies)
    saveLocalStrategies(strategies)
    return {
      ok: true,
      strategies,
      path: typeof data.path === 'string' ? data.path : undefined,
    }
  } catch (e) {
    const local = loadLocalStrategies().filter((s) => s.name !== clean)
    saveLocalStrategies(local)
    removePendingStrategy(clean)
    return {
      ok: false,
      strategies: local,
      error: e instanceof Error ? e.message : 'Strategy store unreachable',
      offline: true,
    }
  }
}
