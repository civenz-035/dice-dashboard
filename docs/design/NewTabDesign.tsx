/**
 * New Clean Tab Design for Dice Dashboard
 * 
 * Principles:
 * - Minimal visual noise
 * - High contrast for active state only
 * - Icon + label only, no borders when not needed
 * - Ample spacing
 */

import { useState } from 'react'

// Simple tab types
const TABS = [
  { id: 'dice', icon: '🎲', label: 'Dice', desc: 'Standard dice sim' },
  { id: 'fusion', icon: '💎', label: 'Fusion', desc: 'Advanced bot' },
  { id: 'monitor', icon: '📊', label: 'Monitor', desc: 'Live results' },
  { id: 'calc', icon: '🧮', label: 'Calc', desc: 'Risk calculator' },
  { id: 'settings', icon: '⚙️', label: 'Settings', desc: 'Config & API' },
] as const

type TabId = typeof TABS[number]['id']

// ══════════════════════════════════════════════════════════════════
// DESIGN 1: Minimal Pill Tabs (�� Recommendation)
// ══════════════════════════════════════════════════════════════════

export const MinimalPillTabs = () => {
  const [active, setActive] = useState<TabId>('fusion')

  return (
    <div className="w-full bg-gray-950 p-6">
      {/* Tab Container */}
      <nav className="flex items-center gap-1 p-1 bg-gray-900/50 rounded-full w-fit">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActive(tab.id)}
            className={`
              relative px-5 py-2.5 text-sm font-medium transition-all duration-200
              rounded-full flex items-center gap-2
              ${active === tab.id
                ? 'bg-white text-gray-950 shadow-lg'
                : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
              }
            `}
          >
            <span className="text-base">{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* Active Indicator Info */}
      <div className="mt-6 text-gray-500 text-sm">
        <span className="text-white font-medium">{TABS.find(t => t.id === active)?.label}</span>
        {' — '}
        {TABS.find(t => t.id === active)?.desc}
      </div>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════
// DESIGN 2: Underline Clean (Alternative)
// ══════════════════════════════════════════════════════════════════

export const UnderlineTabs = () => {
  const [active, setActive] = useState<TabId>('fusion')

  return (
    <div className="w-full bg-gray-950 p-6">
      {/* Tab Container */}
      <nav className="flex items-center border-b border-gray-800">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActive(tab.id)}
            className={`
              relative px-6 py-4 text-sm font-medium transition-colors
              flex items-center gap-2
              ${active === tab.id
                ? 'text-white'
                : 'text-gray-500 hover:text-gray-300'
              }
            `}
          >
            <span className="text-base">{tab.icon}</span>
            <span>{tab.label}</span>
            
            {/* Active underline */}
            {active === tab.id && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-white rounded-full" />
            )}
          </button>
        ))}
      </nav>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════
// DESIGN 3: Vertical Sidebar (For complex configs)
// ══════════════════════════════════════════════════════════════════

export const SidebarTabs = () => {
  const [active, setActive] = useState<TabId>('fusion')

  return (
    <div className="flex h-screen bg-gray-950">
      {/* Sidebar */}
      <nav className="w-20 flex flex-col items-center py-6 gap-2 border-r border-gray-800/50">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActive(tab.id)}
            className={`
              w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-1
              transition-all duration-200
              ${active === tab.id
                ? 'bg-white text-gray-950'
                : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800/30'
              }
            `}
          >
            <span className="text-lg">{tab.icon}</span>
            <span className="text-[10px] font-medium">{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* Content area */}
      <main className="flex-1 p-8">
        <h1 className="text-2xl font-bold text-white mb-2">
          {TABS.find(t => t.id === active)?.icon} {TABS.find(t => t.id === active)?.label}
        </h1>
        <p className="text-gray-500">{TABS.find(t => t.id === active)?.desc}</p>
      </main>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════
// DESIGN 4: Floating Bottom Bar (Mobile-friendly)
// ══════════════════════════════════════════════════════════════════

export const FloatingBottomBar = () => {
  const [active, setActive] = useState<TabId>('fusion')

  return (
    <div className="relative h-screen bg-gray-950">
      {/* Main content would go here */}
      <div className="p-8">
        <h1 className="text-2xl font-bold text-white">
          {TABS.find(t => t.id === active)?.label}
        </h1>
      </div>

      {/* Floating bottom bar */}
      <nav className="fixed bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-1 p-2 bg-gray-900/90 backdrop-blur-xl rounded-2xl shadow-2xl border border-gray-800">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActive(tab.id)}
            className={`
              px-4 py-3 rounded-xl flex flex-col items-center gap-0.5 min-w-[3.5rem]
              transition-all duration-200
              ${active === tab.id
                ? 'bg-white text-gray-950'
                : 'text-gray-400 hover:text-gray-200'
              }
            `}
          >
            <span className="text-lg">{tab.icon}</span>
            <span className="text-[10px] font-medium">{tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════
// DESIGN 5: Card Style (For desktop with previews)
// ══════════════════════════════════════════════════════════════════

export const CardTabs = () => {
  const [active, setActive] = useState<TabId>('fusion')

  return (
    <div className="w-full bg-gray-950 p-6">
      {/* Horizontal scrollable tabs */}
      <nav className="flex gap-3 overflow-x-auto pb-4 scrollbar-hide">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActive(tab.id)}
            className={`
              flex-shrink-0 p-4 rounded-2xl text-left min-w-[140px] transition-all
              ${active === tab.id
                ? 'bg-white text-gray-950 shadow-lg scale-105'
                : 'bg-gray-900 text-gray-400 hover:bg-gray-800'
              }
            `}
          >
            <span className="text-2xl block mb-2">{tab.icon}</span>
            <span className="font-semibold block">{tab.label}</span>
            <span className={`text-xs mt-1 block ${active === tab.id ? 'text-gray-600' : 'text-gray-600'}`}>
              {tab.desc}
            </span>
          </button>
        ))}
      </nav>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════
// CSS UTILITIES (Add to index.css)
// ══════════════════════════════════════════════════════════════════

export const tabStyles = `
/* Hide scrollbar for tabs */
.scrollbar-hide {
  -ms-overflow-style: none;
  scrollbar-width: none;
}
.scrollbar-hide::-webkit-scrollbar {
  display: none;
}

/* Smooth transitions */
.tab-transition {
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

/* Active glow effect (optional) */
.tab-active-glow {
  box-shadow: 0 0 20px rgba(255, 255, 255, 0.1);
}
`

// ══════════════════════════════════════════════════════════════════
// MAIN EXPORT (Recommended: Minimal Pill)
// ══════════════════════════════════════════════════════════════════

export default MinimalPillTabs
