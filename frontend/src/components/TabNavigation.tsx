import type { TabType } from '../App'

interface TabNavigationProps {
  activeTab: TabType
  onTabChange: (tab: TabType) => void
}

const TABS: { id: TabType; label: string; short: string }[] = [
  { id: 'config', label: '🎛️ Dice Config', short: '🎛️' },
  { id: 'fusion', label: '💎 Fusion Config', short: '💎' },
  { id: 'monitor', label: '📊 Live Monitor', short: '📊' },
  { id: 'calc', label: '🧮 Calculator', short: '🧮' },
  { id: 'settings', label: '🎮 Controls', short: '🎮' },
]

const TabNavigation = ({ activeTab, onTabChange }: TabNavigationProps) => {
  return (
    <nav className="flex gap-1.5 flex-shrink-0 bg-surface border border-border rounded-xl p-1.5 mb-3">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onTabChange(tab.id)}
          className={`tab ${activeTab === tab.id ? 'tab-active' : ''}`}
        >
          <span className="hidden sm:inline">{tab.label}</span>
          <span className="sm:hidden">{tab.short}</span>
        </button>
      ))}
    </nav>
  )
}

export default TabNavigation
