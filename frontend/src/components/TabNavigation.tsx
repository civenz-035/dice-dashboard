import type { TabType } from '../App'

interface TabNavigationProps {
  activeTab: TabType
  onTabChange: (tab: TabType) => void
}

const TABS: { id: TabType; icon: string; label: string }[] = [
  { id: 'monitor', icon: 'monitoring', label: 'Monitor' },
  { id: 'fusion', icon: 'tune', label: 'Fusion' },
  { id: 'automation', icon: 'smart_toy', label: 'Automation' },
  { id: 'history', icon: 'history', label: 'History' },
  { id: 'settings', icon: 'settings', label: 'Settings' },
]

const TabNavigation = ({ activeTab, onTabChange }: TabNavigationProps) => {
  return (
    <nav aria-label="Primary Tabs" className="flex items-center gap-gutter-xs overflow-x-auto">
      {TABS.map((tab) => {
        const active = activeTab === tab.id
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm border-b-2 font-body text-label-lg whitespace-nowrap transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-gold/60 ${
              active
                ? 'border-neon-gold text-neon-gold'
                : 'border-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              {tab.icon}
            </span>
            <span>{tab.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

export default TabNavigation
