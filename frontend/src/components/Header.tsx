import { useEffect, useState } from 'react'
import type { TabType } from '../App'
import TabNavigation from './TabNavigation'

interface HeaderProps {
  activeTab: TabType
  onTabChange: (tab: TabType) => void
}

const Header = ({ activeTab, onTabChange }: HeaderProps) => {
  const [apiState, setApiState] = useState<'checking' | 'online' | 'offline'>('checking')

  useEffect(() => {
    let alive = true
    const check = () => {
      fetch('/api/health', { cache: 'no-store' })
        .then((res) => {
          if (alive) setApiState(res.ok ? 'online' : 'offline')
        })
        .catch(() => {
          if (alive) setApiState('offline')
        })
    }
    check()
    const id = window.setInterval(check, 30000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  const dotClass =
    apiState === 'online'
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
      : apiState === 'offline'
        ? 'bg-amber-400'
        : 'bg-gray-400 animate-pulse'

  const label =
    apiState === 'online' ? 'API Online' : apiState === 'offline' ? 'SIM Only' : 'Checking…'

  return (
    <header className="flex items-center justify-between gap-3 py-2.5 border-b border-border shrink-0">
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-accent to-accent2 text-white flex items-center justify-center text-base shadow-md shadow-accent/25">
          💎
        </div>
        <div className="hidden md:block leading-tight">
          <div className="text-sm font-bold text-text tracking-tight">Dice Lab</div>
          <div className="text-[10px] text-muted">Fusion Engine</div>
        </div>
      </div>

      <TabNavigation activeTab={activeTab} onTabChange={onTabChange} />

      <div
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface border border-border shrink-0"
        title={apiState === 'online' ? '/api/health OK' : 'Backend unreachable — SIM mode available'}
      >
        <span className={`w-2 h-2 rounded-full ${dotClass}`} />
        <span className="text-[11px] font-mono text-muted hidden sm:inline">{label}</span>
      </div>
    </header>
  )
}

export default Header
