import { useEffect, useState } from 'react'

const Header = () => {
  const [connection, setConnection] = useState<'connecting' | 'connected'>('connecting')

  useEffect(() => {
    const timer = setTimeout(() => setConnection('connected'), 600)
    return () => clearTimeout(timer)
  }, [])

  return (
    <header className="flex items-center gap-3 py-3 flex-shrink-0">
      <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-accent to-accent2 flex items-center justify-center text-2xl shadow-lg shadow-accent/45 shrink-0">
        🎲
      </div>

      <div className="min-w-0">
        <h1 className="text-lg font-extrabold tracking-tight leading-tight">
          Dice <span className="bg-gradient-to-r from-accent to-accent2 bg-clip-text text-transparent">Lab</span>
        </h1>
        <p className="text-[11px] text-muted font-mono truncate">
          Monte-Carlo dice simulator
        </p>
      </div>

      <div className="flex-1" />

      <div className="flex items-center gap-2 text-[11px] font-mono text-muted bg-surface border border-border rounded-full px-3 py-1.5 whitespace-nowrap">
        <span className={`w-2 h-2 rounded-full ${connection === 'connected' ? 'bg-success animate-pulse' : 'bg-warning'}`} />
        <span>{connection === 'connected' ? 'local' : 'connecting…'}</span>
      </div>
    </header>
  )
}

export default Header
