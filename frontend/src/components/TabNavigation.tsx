import type { TabType } from '../App'

interface TabNavigationProps {
  activeTab: TabType
  onTabChange: (tab: TabType) => void
}

const TABS: { id: TabType; icon: string; label: string }[] = [
  { id: 'monitor', icon: '📊', label: 'Monitor' },
  { id: 'fusion', icon: '💎', label: 'Fusion' },
  { id: 'automation', icon: '🤖', label: 'Auto' },
  { id: 'history', icon: '📚', label: 'History' },
  { id: 'settings', icon: '⚙️', label: 'Settings' },
]

const TabNavigation = ({ activeTab, onTabChange }: TabNavigationProps) => {
  return (
    <nav
      aria-label="Primary navigation"
      className="flex items-center gap-1 p-1 bg-surface border border-border rounded-full"
    >
      {TABS.map((tab) => {
        const active = activeTab === tab.id
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            aria-current={active ? 'page' : undefined}
            className={`px-3 sm:px-3.5 py-1.5 text-xs font-semibold rounded-full flex items-center gap-1.5 transition-all whitespace-nowrap ${
              active
                ? 'bg-gradient-to-r from-accent to-accent2 text-white shadow-md shadow-accent/25'
                : 'text-muted hover:text-text hover:bg-white/5'
            }`}
          >
            <span className="text-sm leading-none">{tab.icon}</span>
            <span className="hidden sm:inline">{tab.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

export default TabNavigation
