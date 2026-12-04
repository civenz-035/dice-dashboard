import { useState } from 'react'
import Header from './components/Header'
import TabNavigation from './components/TabNavigation'
import ConfigPanel from './components/ConfigPanel'
import FusionPanel from './components/FusionPanel'
import LiveMonitor from './components/LiveMonitor'
import Calculator from './components/Calculator'
import SettingsPanel from './components/SettingsPanel'
import HistoryPanel from './components/HistoryPanel'

export type TabType = 'config' | 'fusion' | 'monitor' | 'calc' | 'history' | 'settings'

function App() {
  const [activeTab, setActiveTab] = useState<TabType>('config')

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <TabNavigation activeTab={activeTab} onTabChange={setActiveTab} />

      <main className="flex-1 min-h-0 relative">
        {activeTab === 'config' && <ConfigPanel />}
        {activeTab === 'fusion' && <FusionPanel />}
        {activeTab === 'monitor' && <LiveMonitor />}
        {activeTab === 'calc' && <Calculator />}
        {activeTab === 'history' && <HistoryPanel />}
        {activeTab === 'settings' && <SettingsPanel />}
      </main>

      <footer className="py-2 text-center text-[10px] text-muted border-t border-border mt-2">
        🎲 Dice Lab Dashboard · dice + fusion engines · local simulation only
      </footer>
    </div>
  )
}

export default App
