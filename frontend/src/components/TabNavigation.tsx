import type { TabType } from '../App'

interface TabNavigationProps {
  activeTab: TabType
  onTabChange: (tab: TabType) => void
}

const TABS: { id: TabType; icon: string; label: string }[] = [
  { id: 'config', icon: '🎲', label: 'Dice' },
  { id: 'fusion', icon: '💎', label: 'Fusion' },
  { id: 'monitor', icon: '📊', label: 'Monitor' },
  { id: 'calc', icon: '🧮', label: 'Calc' },
  { id: 'history', icon: '📚', label: 'History' },
  { id: 'settings', icon: '⚙️', label: 'Settings' },
]

const TabNavigation = ({ activeTab, onTabChange }: TabNavigationProps) => {
  return (
    <nav className="flex items-center gap-1 p-1.5 bg-gray-900/50 rounded-full w-fit">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onTabChange(tab.id)}
          className={`
            relative px-4 py-2 text-sm font-medium transition-all duration-200
            rounded-full flex items-center gap-2
            ${activeTab === tab.id
              ? 'bg-white text-gray-950 shadow-lg'
              : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
            }
          `}
        >
          <span className="text-base">{tab.icon}</span>
          <span className="hidden sm:inline">{tab.label}</span>
        </button>
      ))}
    </nav>
  )
}

export default TabNavigation
