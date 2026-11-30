# 🔴 Fusion Live API Integration

## Overview
Added real-money betting capability to the Fusion Bot dashboard via Stake API.

## Changes

### Backend (Lambda)
**File:** `backend/lambda_functions/dice_simulator.py`

#### New Endpoints
| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/fusion/live/status` | POST | Check API connection & balance |
| `/api/fusion/live/run` | POST | Run live betting |

#### New Components
- **`StakeClient`** class - Minimal Stake API client
  - `test_connection()` - Verify API key & connectivity
  - `get_currency_balance()` - Get available balance
  - `place_dice_bet()` - Place real dice bet

#### Safety Features
- API key validation
- Balance check before betting
- Maximum 5 rounds for demo safety
- Error handling for all API calls

### Frontend (React)
**File:** `frontend/src/components/FusionPanel.tsx`

#### Live API Section
- 🔴 **API Key Input** - Secure password field
- 🔌 **Currency Selector** - TRX, USDT, BTC, ETH, LTC, DOGE
- ✅ **Check Connection Button** - Verify API & balance
- 🚀 **Run Live Button** - Execute real bets

#### UI Features
- Connection status display
- Real-time balance & latency
- Live run results summary
- Warning confirmation dialog

## Usage

### 1. Check Connection
```typescript
POST /api/fusion/live/status
{
  "apiKey": "your-api-key",
  "currency": "trx"
}
```

Response:
```json
{
  "ok": true,
  "connected": true,
  "balance": 123.45678900,
  "currency": "TRX",
  "latency": 250
}
```

### 2. Run Live Bets
```typescript
POST /api/fusion/live/run
{
  "apiKey": "your-api-key",
  "currency": "trx",
  "mode": 1,
  "rounds": 5
}
```

Response:
```json
{
  "ok": true,
  "live": true,
  "mode": 1,
  "rounds": 5,
  "start_balance": 123.45678900,
  "final_balance": 124.12345678,
  "net_pnl": 0.66666778,
  "wins": 3,
  "losses": 2,
  "total_wagered": 5.0,
  "currency": "TRX"
}
```

## Safety Warnings

⚠️ **LIVE MODE USES REAL MONEY** ⚠️

1. **Always test with small amounts first**
2. **Check balance before running**
3. **API key is masked in UI**
4. **Maximum 5 rounds for demo safety**
5. **Stop immediately if errors occur**

## Deployment

### Local Development
```bash
# Start frontend
cd dice-dashboard/frontend
npm run dev

# Test backend locally
cd dice-dashboard/backend/lambda_functions
python dice_simulator.py
```

### AWS Deployment
1. Deploy Lambda function
2. Configure API Gateway routes
3. Set environment variables (optional)
4. Update frontend API endpoints

## Next Steps

- [ ] Add WebSocket for real-time updates
- [ ] Implement full fusion strategy logic
- [ ] Add session persistence
- [ ] Create betting history logs
- [ ] Add profit/loss analytics

## Testing Checklist

- ✅ Backend syntax check passed
- ✅ Frontend build succeeded
- ✅ TypeScript compilation passed
- [ ] Manual browser testing
- [ ] API connection test
- [ ] Live run test with test account

---

**Created:** 2026-11-30
**Status:** ✅ Ready for testing
