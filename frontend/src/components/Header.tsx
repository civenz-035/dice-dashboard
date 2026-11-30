import { useEffect, useState } from 'react'

const Header = () => {
  const [connection, setConnection] = useState<'connecting' | 'connected'>('connecting')

  useEffect(() => {
    const timer = setTimeout(() => setConnection('connected'), 600)
    return () => clearTimeout(timer)
  }, [])

  return (
    <header className="flex items-center justify-between py-2 flex-shrink-0">
      {/* Logo only */}
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-lg bg-white text-gray-900 flex items-center justify-center text-lg font-bold">
          🎲
        </div>
      </div>

      {/* Status indicator */}
      <div className="flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full ${connection === 'connected' ? 'bg-green-400' : 'bg-yellow-400'}`} />
        <span className="text-[10px] text-gray-500">
          {connection === 'connected' ? 'ready' : 'init'}
        </span>
      </div>
    </header>
  )
}

export default Header
