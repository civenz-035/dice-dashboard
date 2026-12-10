import { useState } from 'react'

const SettingsPanel = () => {
  const [autoStart, setAutoStart] = useState(false)
  const [autoStopProfit, setAutoStopProfit] = useState(10.0)
  const [autoStopLoss, setAutoStopLoss] = useState(50.0)
  const [enableSound, setEnableSound] = useState(true)
  const [enableNotifications, setEnableNotifications] = useState(true)
  const [refreshRate, setRefreshRate] = useState(500)
  const [theme, setTheme] = useState<'dark' | 'light' | 'auto'>('dark')

  return (
    <div className="h-full overflow-y-auto pr-1">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pb-4">
        {/* Game Control Settings */}
        <div className="card lg:col-span-2">
        <h2 className="text-lg font-bold mb-6">🎮 Game Control Settings</h2>
        
        <div className="space-y-6">
          {/* Auto Controls */}
          <div className="border border-border rounded-xl p-5">
            <h3 className="font-bold text-sm uppercase tracking-wider text-muted mb-4">🤖 Auto Controls</h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 bg-surface border border-border rounded-lg">
                <div>
                  <div className="font-medium">Auto Start Session</div>
                  <div className="text-xs text-muted">Start simulation immediately on page load</div>
                </div>
                <button
                  type="button"
                  aria-label="Auto Start Session"
                  onClick={() => setAutoStart(!autoStart)}
                  className={`w-12 h-6 rounded-full relative shrink-0 ${autoStart ? 'bg-accent' : 'bg-border'}`}
                >
                  <div className={`absolute w-4 h-4 rounded-full bg-white transition-transform ${autoStart ? 'translate-x-7' : 'translate-x-1'}`} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Stop on Profit ($)</label>
                  <input
                    type="number"
                    value={autoStopProfit}
                    onChange={(e) => setAutoStopProfit(parseFloat(e.target.value))}
                    className="input-field"
                    step="0.01"
                    min="0"
                  />
                  <div className="text-xs text-muted mt-1">Auto-stop when profit target reached</div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">Stop on Loss ($)</label>
                  <input
                    type="number"
                    value={autoStopLoss}
                    onChange={(e) => setAutoStopLoss(parseFloat(e.target.value))}
                    className="input-field"
                    step="0.01"
                    min="0"
                  />
                  <div className="text-xs text-muted mt-1">Auto-stop when loss limit reached</div>
                </div>
              </div>
            </div>
          </div>

          {/* Display Settings */}
          <div className="border border-border rounded-xl p-5">
            <h3 className="font-bold text-sm uppercase tracking-wider text-muted mb-4">👁️ Display & Interface</h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 bg-surface border border-border rounded-lg">
                <div>
                  <div className="font-medium">Enable Sound Effects</div>
                  <div className="text-xs text-muted">Play sounds for wins, losses, and alerts</div>
                </div>
                <button
                  type="button"
                  aria-label="Enable Sound Effects"
                  onClick={() => setEnableSound(!enableSound)}
                  className={`w-12 h-6 rounded-full relative shrink-0 ${enableSound ? 'bg-accent' : 'bg-border'}`}
                >
                  <div className={`absolute w-4 h-4 rounded-full bg-white transition-transform ${enableSound ? 'translate-x-7' : 'translate-x-1'}`} />
                </button>
              </div>

              <div className="flex items-center justify-between p-3 bg-surface border border-border rounded-lg">
                <div>
                  <div className="font-medium">Enable Notifications</div>
                  <div className="text-xs text-muted">Show desktop notifications for important events</div>
                </div>
                <button
                  type="button"
                  aria-label="Enable Notifications"
                  onClick={() => setEnableNotifications(!enableNotifications)}
                  className={`w-12 h-6 rounded-full relative shrink-0 ${enableNotifications ? 'bg-accent' : 'bg-border'}`}
                >
                  <div className={`absolute w-4 h-4 rounded-full bg-white transition-transform ${enableNotifications ? 'translate-x-7' : 'translate-x-1'}`} />
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">UI Refresh Rate (ms)</label>
                <div className="flex items-center gap-4">
                  <input
                    type="range"
                    min="100"
                    max="1000"
                    step="100"
                    value={refreshRate}
                    onChange={(e) => setRefreshRate(parseInt(e.target.value))}
                    className="flex-1"
                    style={{
                      background: `linear-gradient(90deg, var(--color-accent) ${(refreshRate - 100) / 9}%, #2a3350 ${(refreshRate - 100) / 9}%)`
                    }}
                  />
                  <span className="font-mono text-sm min-w-[4rem]">{refreshRate}ms</span>
                </div>
                <div className="text-xs text-muted mt-1">Lower values = smoother updates, higher CPU usage</div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Theme</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => setTheme('dark')}
                    className={`p-3 border rounded-lg ${theme === 'dark' ? 'border-accent bg-accent/15' : 'border-border hover:border-accent/50'}`}
                  >
                    <div className="font-medium">🌙 Dark</div>
                    <div className="text-xs text-muted">Default</div>
                  </button>
                  <button
                    onClick={() => setTheme('light')}
                    className={`p-3 border rounded-lg ${theme === 'light' ? 'border-accent bg-accent/15' : 'border-border hover:border-accent/50'}`}
                  >
                    <div className="font-medium">☀️ Light</div>
                    <div className="text-xs text-muted">High contrast</div>
                  </button>
                  <button
                    onClick={() => setTheme('auto')}
                    className={`p-3 border rounded-lg ${theme === 'auto' ? 'border-accent bg-accent/15' : 'border-border hover:border-accent/50'}`}
                  >
                    <div className="font-medium">🤖 Auto</div>
                    <div className="text-xs text-muted">Follow system</div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Keyboard Shortcuts */}
          <div className="border border-border rounded-xl p-5">
            <h3 className="font-bold text-sm uppercase tracking-wider text-muted mb-4">⌨️ Keyboard Shortcuts</h3>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3 bg-surface border border-border rounded-lg">
                <div className="font-mono text-sm mb-1 bg-card px-2 py-1 rounded inline-block">Space</div>
                <div className="text-sm">Pause / Resume</div>
              </div>
              <div className="p-3 bg-surface border border-border rounded-lg">
                <div className="font-mono text-sm mb-1 bg-card px-2 py-1 rounded inline-block">S</div>
                <div className="text-sm">Start Simulation</div>
              </div>
              <div className="p-3 bg-surface border border-border rounded-lg">
                <div className="font-mono text-sm mb-1 bg-card px-2 py-1 rounded inline-block">X</div>
                <div className="text-sm">Stop Simulation</div>
              </div>
              <div className="p-3 bg-surface border border-border rounded-lg">
                <div className="font-mono text-sm mb-1 bg-card px-2 py-1 rounded inline-block">H</div>
                <div className="text-sm">Stop on Hit</div>
              </div>
              <div className="p-3 bg-surface border border-border rounded-lg">
                <div className="font-mono text-sm mb-1 bg-card px-2 py-1 rounded inline-block">F</div>
                <div className="text-sm">Fullscreen Toggle</div>
              </div>
              <div className="p-3 bg-surface border border-border rounded-lg">
                <div className="font-mono text-sm mb-1 bg-card px-2 py-1 rounded inline-block">?</div>
                <div className="text-sm">Show Help</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sidebar - Quick Actions */}
      <div className="card">
        <h2 className="text-lg font-bold mb-6">⚡ Quick Actions</h2>
        
        <div className="space-y-4">
          <button className="btn btn-primary w-full justify-center py-3">
            💾 Save Profile
          </button>
          <button className="btn w-full justify-center py-3">
            📥 Load Profile
          </button>
          <button className="btn w-full justify-center py-3">
            🔄 Reset to Defaults
          </button>
          <button className="btn w-full justify-center py-3">
            🧹 Clear History
          </button>
          <button className="btn w-full justify-center py-3">
            📊 Export Data
          </button>
        </div>

        <div className="border-t border-border pt-6 mt-6">
          <h3 className="font-bold mb-4">⚠️ Danger Zone</h3>
          <div className="space-y-3">
            <button className="btn btn-danger w-full justify-center py-3">
              🗑️ Delete All Data
            </button>
            <button className="btn btn-danger w-full justify-center py-3">
              🔒 Reset API Keys
            </button>
            <button className="btn btn-danger w-full justify-center py-3">
              🚨 Emergency Stop
            </button>
          </div>
        </div>

        <div className="border-t border-border pt-6 mt-6">
          <h3 className="font-bold mb-4">📊 System Info</h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted">Version</span>
              <span className="font-mono">1.0.0</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Last Updated</span>
              <span className="font-mono">2026-12-01</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Session Count</span>
              <span className="font-mono">42</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Total Runtime</span>
              <span className="font-mono">12h 34m</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
  )
}

export default SettingsPanel