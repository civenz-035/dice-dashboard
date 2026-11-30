import { useState } from 'react'
import DiceMonitor from './DiceMonitor'
import FusionMonitor from './FusionMonitor'

type Engine = 'dice' | 'fusion'

const LiveMonitor = () => {
  const [engine, setEngine] = useState<Engine>('dice')

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-1 mb-2 shrink-0">
        <button
          onClick={() => setEngine('dice')}
          className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
            engine === 'dice'
              ? 'border-accent bg-accent/15 text-accent'
              : 'border-border text-muted hover:text-text'
          }`}
        >
          🎲 Dice Engine
        </button>
        <button
          onClick={() => setEngine('fusion')}
          className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
            engine === 'fusion'
              ? 'border-accent2 bg-accent2/15 text-accent2'
              : 'border-border text-muted hover:text-text'
          }`}
        >
          💎 Fusion Bot
        </button>
      </div>

      <div className="flex-1 min-h-0">
        {engine === 'dice' ? <DiceMonitor /> : <FusionMonitor />}
      </div>
    </div>
  )
}

export default LiveMonitor
