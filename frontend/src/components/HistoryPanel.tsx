import { useState, useEffect } from 'react';

interface BetRecord {
  id: string;
  timestamp: string;
  mode: 'SIM' | 'LIVE';
  balance: number;
  bet: number;
  chance: number;
  multiplier: number;
  round: number;
  won: boolean;
  pnl: number;
  vault?: number;
  profit?: number;
  notes?: string;
}

const HistoryPanel = () => {
  const [betHistory, setBetHistory] = useState<BetRecord[]>([]);
  
  useEffect(() => {
    // Load bet history from file
    const loadHistory = async () => {
      try {
        const response = await fetch('/api/fusion/history');
        if (response.ok) {
          const data = await response.json();
          setBetHistory(data);
        }
      } catch (error) {
        console.error('Failed to load bet history:', error);
      }
    };
    
    loadHistory();
  }, []);
  
  const formatTimestamp = (timestamp: string) => {
    return new Date(timestamp).toLocaleString();
  };
  
  const resetSession = async () => {
    if (window.confirm('Are you sure you want to reset your session? This will clear all bet history and reset to default settings.')) {
      try {
        const response = await fetch('/api/fusion/reset', { method: 'POST' });
        if (response.ok) {
          setBetHistory([]);
          alert('Session reset successfully!');
        }
      } catch (error) {
        console.error('Failed to reset session:', error);
        alert('Failed to reset session. Please try again.');
      }
    }
  };
  
  return (
    <div className="flex flex-col h-full">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-bold">Bet History</h2>
        <button 
          onClick={resetSession}
          className="px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
        >
          Reset Session
        </button>
      </div>
      
      {betHistory.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-gray-500">
          No bet history available
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b">
                <th className="text-left p-2">Time</th>
                <th className="text-left p-2">Mode</th>
                <th className="text-left p-2">Balance</th>
                <th className="text-left p-2">Bet</th>
                <th className="text-left p-2">Chance</th>
                <th className="text-left p-2">Multiplier</th>
                <th className="text-left p-2">Round</th>
                <th className="text-left p-2">Result</th>
                <th className="text-left p-2">P&L</th>
                {betHistory.some(record => record.vault !== undefined) && <th className="text-left p-2">Vault</th>}
              </tr>
            </thead>
            <tbody>
              {betHistory.map((record, index) => (
                <tr key={record.id} className="border-b hover:bg-gray-800/50">
                  <td className="p-2">{formatTimestamp(record.timestamp)}</td>
                  <td className="p-2">{record.mode}</td>
                  <td className="p-2">${record.balance.toFixed(2)}</td>
                  <td className="p-2">${record.bet.toFixed(2)}</td>
                  <td className="p-2">{record.chance.toFixed(1)}%</td>
                  <td className="p-2">{record.multiplier.toFixed(2)}x</td>
                  <td className="p-2">{record.round}</td>
                  <td className="p-2">{record.won ? '✅ Win' : '❌ Loss'}</td>
                  <td className={`p-2 ${record.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    ${record.pnl.toFixed(2)}
                  </td>
                  {record.vault !== undefined && <td className="p-2">${record.vault.toFixed(2)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default HistoryPanel;