import { useEffect, useState } from 'react'
import Header from './components/Header'
import FusionPanel from './components/FusionPanel'
import LiveMonitor from './components/LiveMonitor'
import SettingsPanel from './components/SettingsPanel'
import HistoryPanel from './components/HistoryPanel'
import AutomationPanel from './components/AutomationPanel'
import { loadAutomationConfig, DEFAULT_AUTOMATION, type AutomationConfig } from './lib/automation'
import { SETTINGS_SYNC_EVENT, loadSettings } from './lib/settings'
import { applyTheme } from './lib/themes'

export type TabType = 'monitor' | 'fusion' | 'automation' | 'history' | 'settings'

function App() {
  const [activeTab, setActiveTab] = useState<TabType>('monitor')
  const [automationConfig, setAutomationConfig] = useState<AutomationConfig>(() => {
    const saved = loadAutomationConfig()
    return saved ?? DEFAULT_AUTOMATION
  })

  useEffect(() => {
    const onGoto = (ev: Event) => {
      const tab = (ev as CustomEvent<string>).detail
      if (tab === 'monitor' || tab === 'fusion' || tab === 'automation' || tab === 'history' || tab === 'settings') {
        setActiveTab(tab)
      }
    }
    window.addEventListener('dice-lab-goto-tab', onGoto)
    return () => window.removeEventListener('dice-lab-goto-tab', onGoto)
  }, [])

  useEffect(() => {
    const onSettingsSync = () => applyTheme(loadSettings().theme)
    window.addEventListener(SETTINGS_SYNC_EVENT, onSettingsSync)
    return () => window.removeEventListener(SETTINGS_SYNC_EVENT, onSettingsSync)
  }, [])

  return (
    <div className="app-shell min-h-dvh flex flex-col text-dark-on-surface">
      <Header activeTab={activeTab} onTabChange={setActiveTab} />

      <main className="flex-1 w-full min-w-0">
        <div className={activeTab === 'monitor' ? 'block' : 'hidden'}>
          <LiveMonitor isActive={activeTab === 'monitor'} />
        </div>
        {activeTab === 'fusion' && <FusionPanel />}
        {activeTab === 'automation' && <AutomationPanel config={automationConfig} onConfigChange={setAutomationConfig} />}
        {activeTab === 'history' && <HistoryPanel />}
        {activeTab === 'settings' && <SettingsPanel />}
      </main>

      <footer className="w-full border-t border-dark-outline-variant bg-dark-surface-container-lowest">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-gutter-lg py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-md">
          <span className="font-body text-label-sm text-dark-on-surface-variant">
            Backend: http://localhost:7374 • Polling: 1s cursor (?after=round)
          </span>
          <span className="font-body text-label-sm text-dark-on-surface-variant">Local SIM available offline</span>
        </div>
      </footer>
    </div>
  )
}

export default App
