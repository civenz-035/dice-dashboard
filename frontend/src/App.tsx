import { useState } from 'react'
import Header from './components/Header'
import FusionPanel from './components/FusionPanel'
import LiveMonitor from './components/LiveMonitor'
import SettingsPanel from './components/SettingsPanel'
import HistoryPanel from './components/HistoryPanel'
import AutomationPanel from './components/AutomationPanel'
import { loadAutomationConfig, DEFAULT_AUTOMATION, type AutomationConfig } from './lib/automation'

export type TabType = 'monitor' | 'fusion' | 'automation' | 'history' | 'settings'

function App() {
  const [activeTab, setActiveTab] = useState<TabType>('monitor')
  const [automationConfig, setAutomationConfig] = useState<AutomationConfig>(() => {
    const saved = loadAutomationConfig()
    return saved ?? DEFAULT_AUTOMATION
  })
  return (
    <div className="h-dvh flex flex-col overflow-hidden">
      <Header activeTab={activeTab} onTabChange={setActiveTab} />

      <main className="flex-1 min-h-0 relative py-2 overflow-hidden">
        <div className={activeTab === 'monitor' ? 'h-full min-h-0' : 'hidden'}>
          <LiveMonitor isActive={activeTab === 'monitor'} />
        </div>
        {activeTab === 'fusion' && <FusionPanel />}
        {activeTab === 'automation' && <AutomationPanel config={automationConfig} onConfigChange={setAutomationConfig} />}
        {activeTab === 'history' && <HistoryPanel />}
        {activeTab === 'settings' && <SettingsPanel />}
      </main>

      <footer className="py-1.5 text-center text-[10px] text-muted border-t border-border shrink-0">
        🎲 Dice Lab · Fusion Bot Dashboard
      </footer>
    </div>
  )
}

export default App
