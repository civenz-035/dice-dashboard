import { useEffect, useState } from 'react'
import type { TabType } from '../App'
import TabNavigation from './TabNavigation'
import { FUSION_KEY } from '../lib/fusion'

interface HeaderProps {
  activeTab: TabType
  onTabChange: (tab: TabType) => void
}

type ApiState = 'checking' | 'online' | 'offline'

const Header = ({ activeTab, onTabChange }: HeaderProps) => {
  const [apiState, setApiState] = useState<ApiState>('checking')
  const [latency, setLatency] = useState<number | null>(null)
  const [currency, setCurrency] = useState('TRX')

  useEffect(() => {
    let alive = true
    const check = () => {
      const started = performance.now()
      fetch('/api/health', { cache: 'no-store' })
        .then((res) => {
          if (!alive) return
          setLatency(Math.max(1, Math.round(performance.now() - started)))
          setApiState(res.ok ? 'online' : 'offline')
        })
        .catch(() => {
          if (!alive) return
          setLatency(null)
          setApiState('offline')
        })
    }
    check()
    const id = window.setInterval(check, 30000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  useEffect(() => {
    const read = () => {
      try {
        const raw = localStorage.getItem(FUSION_KEY)
        if (raw) {
          const cfg = JSON.parse(raw)
          if (cfg?.currency) setCurrency(String(cfg.currency).toUpperCase())
        }
      } catch {
        /* keep last known currency */
      }
    }
    read()
    window.addEventListener('focus', read)
    window.addEventListener('storage', read)
    window.addEventListener('dice-lab-config-saved', read)
    return () => {
      window.removeEventListener('focus', read)
      window.removeEventListener('storage', read)
      window.removeEventListener('dice-lab-config-saved', read)
    }
  }, [])

  const online = apiState === 'online'
  const badgeClass = online
    ? 'border-dark-success text-dark-success bg-dark-surface-container'
    : apiState === 'offline'
      ? 'border-dark-success text-dark-success bg-dark-surface-container'
      : 'border-dark-outline-variant text-dark-on-surface-variant bg-dark-surface-container'

  const badgeText =
    apiState === 'online'
      ? `Connected${latency !== null ? ` • ${latency}ms` : ''}`
      : apiState === 'offline'
        ? 'SIM Ready'
        : 'Checking…'

  return (
    <header className="w-full shrink-0 border-b border-dark-outline-variant bg-dark-surface-container-lowest">
      <div className="max-w-7xl mx-auto px-gutter-md md:px-gutter-lg pt-gutter-md flex flex-col gap-gutter-md">
        {/* Top Bar: Brand + Live/Sim Status */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <div className="w-10 h-10 rounded-lg bg-dark-primary-container text-neon-gold flex items-center justify-center border border-neon-gold">
              <span
                className="material-symbols-outlined"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                casino
              </span>
            </div>
            <div className="flex flex-col">
              <span className="font-headline text-headline-md text-neon-gold leading-none">DICE LAB</span>
              <span className="font-body text-label-sm text-dark-on-surface-variant uppercase tracking-widest">
                Fusion Bot · Stake.bz
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span
              className={`inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full border font-body text-label-sm ${badgeClass}`}
              title={
                online
                  ? `/api/health OK${latency !== null ? ` · ${latency}ms` : ''}`
                  : 'Backend unreachable — Local SIM ใช้ได้ปกติ'
              }
            >
              <span
                className="material-symbols-outlined"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                {apiState === 'checking' ? 'progress_activity' : 'check_circle'}
              </span>
              <span>{badgeText}</span>
            </span>
            <span
              className="inline-flex items-center px-gutter-md py-gutter-xs rounded-full bg-dark-surface-container-high border border-dark-outline-variant font-mono text-mono-sm text-neon-gold uppercase"
              title="Stake currency"
            >
              {currency}
            </span>
          </div>
        </div>

        {/* 5-Tab Navigation */}
        <TabNavigation activeTab={activeTab} onTabChange={onTabChange} />
      </div>
    </header>
  )
}

export default Header
