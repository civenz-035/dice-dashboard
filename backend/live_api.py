#!/usr/bin/env python3
"""
FastAPI backend for Dice Dashboard Live Mode.
Proxies requests to lib/stake_api.py for real Stake betting.

Endpoints:
  POST /api/fusion/live/status - Check API connection + get balance
  POST /api/fusion/live/run    - Run live fusion bot (controlled rounds)
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Optional

# Add repo root to path for lib.stake_api import
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT))

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from lib.stake_api import StakeClient, StakeAPIError, StakeAuthError, StakeBetError

# ══════════════════════════════════════════════════════════════════
# FastAPI App Setup
# ══════════════════════════════════════════════════════════════════

app = FastAPI(
    title="Dice Dashboard Live API",
    description="Backend for live Stake betting from web dashboard",
    version="1.0.0",
)

# CORS for local development (Vite runs on :3000, backend on :7374)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ══════════════════════════════════════════════════════════════════
# Request Models
# ══════════════════════════════════════════════════════════════════

class StatusRequest(BaseModel):
    apiKey: str
    currency: str = "trx"
    baseUrl: str = "https://stake.bz"


class RunRequest(BaseModel):
    apiKey: str
    currency: str = "trx"
    baseUrl: str = "https://stake.bz"
    mode: int = 2  # 1 = Wager, 2 = Profit
    rounds: int = 10  # Safety limit for manual testing
    # Config overrides (optional)
    startBalance: Optional[float] = None
    baseBet: Optional[float] = None
    chance: Optional[float] = None  # Fixed chance for mode 2
    lossMul: Optional[float] = None
    stopProfit: Optional[float] = None
    stopLoss: Optional[float] = None
    stopOnHit: bool = False  # stop after the first winning round


# ══════════════════════════════════════════════════════════════════
# Helper: Create StakeClient
# ══════════════════════════════════════════════════════════════════

def create_client(api_key: str, base_url: str) -> StakeClient:
    """Create StakeClient with provided credentials."""
    return StakeClient(api_key=api_key, base_url=base_url)


# ══════════════════════════════════════════════════════════════════
# Endpoint: Check Connection Status
# ══════════════════════════════════════════════════════════════════

@app.post("/api/fusion/live/status")
async def check_status(req: StatusRequest) -> dict[str, Any]:
    """
    Check Stake API connection and return balance.
    
    Returns:
        { ok: true, balance: float, latency: int } or { ok: false, error: str }
    """
    try:
        client = create_client(req.apiKey, req.baseUrl)
        
        t0 = time.time()
        ok, msg, lat = client.test_connection()
        latency_ms = int((time.time() - t0) * 1000)
        
        if not ok:
            return {"ok": False, "error": msg}
        
        balance = client.get_currency_balance(req.currency)
        
        return {
            "ok": True,
            "balance": balance,
            "latency": latency_ms,
            "currency": req.currency,
            "message": f"Connected to {req.baseUrl}",
        }
        
    except StakeAuthError as e:
        return {"ok": False, "error": f"Auth error: {e}"}
    except StakeAPIError as e:
        return {"ok": False, "error": f"API error: {e}"}
    except Exception as e:
        return {"ok": False, "error": f"Unexpected error: {e}"}


# ══════════════════════════════════════════════════════════════════
# Endpoint: Run Live Fusion Bot
# ══════════════════════════════════════════════════════════════════

@app.post("/api/fusion/live/run")
async def run_live(req: RunRequest) -> dict[str, Any]:
    """
    Run live fusion bot for a limited number of rounds.
    
    **DANGER: This places REAL bets with REAL money.**
    
    Safety limits:
        - rounds is capped at 50 for manual testing
        - Each bet is clamped to Stake minimum for currency
        
    Returns:
        { ok: true, rounds, wins, losses, net_pnl, ... } 
    """
    # Safety: Cap rounds at 50 for manual testing
    max_rounds = min(max(1, req.rounds), 50)
    
    try:
        client = create_client(req.apiKey, req.baseUrl)
        
        # Verify connection first
        ok, msg, _ = client.test_connection()
        if not ok:
            return {"ok": False, "error": f"Connection failed: {msg}"}
        
        # Get starting balance
        start_balance = client.get_currency_balance(req.currency)
        if start_balance <= 0:
            return {"ok": False, "error": "No balance available"}
        
        # ── Fusion Engine Config ──
        # Use provided config or defaults
        base_bet = req.baseBet or max(
            StakeClient.get_currency_min_bet(req.currency),
            start_balance * 0.001  # 0.1% of balance
        )
        chance = req.chance or 50.0
        loss_mul = req.lossMul or 1.05
        stop_profit = req.stopProfit or 0.5  # +50%
        stop_loss = req.stopLoss or 0.0  # disabled
        
        # Validate chance
        chance = max(0.01, min(98.0, chance))
        
        # Validate base bet against minimum
        min_bet = StakeClient.get_currency_min_bet(req.currency)
        base_bet = max(base_bet, min_bet)
        
        # ── Run Loop ──
        balance = start_balance
        bet = base_bet
        wins = 0
        losses = 0
        total_wagered = 0.0
        max_loss_streak = 0
        current_streak = 0
        rolls = []
        reason: Optional[str] = None
        
        for rnd in range(1, max_rounds + 1):
            # Clamp bet to available balance
            actual_bet = min(bet, balance)
            if actual_bet < min_bet:
                # Stop: can't meet minimum bet
                reason = "balance below minimum bet"
                break
            
            # Place real bet
            result = client.place_dice_bet(
                amount=actual_bet,
                chance=chance,
                high=True,  # Roll Over (Stake default)
                currency=req.currency,
            )
            
            pnl = result["round_pnl"]
            balance = result["balance"]
            total_wagered += actual_bet
            
            if result["won"]:
                wins += 1
                current_streak = 0
                bet = base_bet  # Reset to base after win
            else:
                losses += 1
                current_streak += 1
                max_loss_streak = max(max_loss_streak, current_streak)
                # Martingale: multiply bet
                bet = actual_bet * loss_mul
            
            rolls.append({
                "round": rnd,
                "bet": actual_bet,
                "chance": chance,
                "roll": result["roll_val"],
                "won": result["won"],
                "pnl": pnl,
                "balance": balance,
            })
            
            # Check stop conditions
            net_pnl = balance - start_balance
            if req.stopOnHit and result["won"]:
                reason = "stop on hit"
                break
            if stop_profit > 0 and net_pnl / start_balance >= stop_profit:
                reason = "profit target hit"
                break
            if stop_loss > 0 and net_pnl / start_balance <= -stop_loss:
                reason = "loss limit hit"
                break
            if balance < min_bet:
                reason = "balance below minimum bet"
                break
        
        final_balance = balance
        net_pnl = final_balance - start_balance
        
        return {
            "ok": True,
            "currency": req.currency,
            "rounds": len(rolls),
            "wins": wins,
            "losses": losses,
            "net_pnl": net_pnl,
            "start_balance": start_balance,
            "final_balance": final_balance,
            "total_wagered": total_wagered,
            "max_loss_streak": max_loss_streak,
            "reason": reason,
            "rolls": rolls[:20],  # Only first 20 in response
        }
        
    except StakeBetError as e:
        return {"ok": False, "error": f"Bet error: {e}", "error_type": e.error_type}
    except StakeAuthError as e:
        return {"ok": False, "error": f"Auth error: {e}"}
    except StakeAPIError as e:
        return {"ok": False, "error": f"API error: {e}"}
    except Exception as e:
        return {"ok": False, "error": f"Unexpected error: {e}"}


# ══════════════════════════════════════════════════════════════════
# Health Check
# ══════════════════════════════════════════════════════════════════

@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "dice-dashboard-live-api"}


# ══════════════════════════════════════════════════════════════════
# Main Entry (for running directly)
# ══════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    import uvicorn
    # Force UTF-8 for Windows console
    import sys
    if sys.stdout.encoding != 'utf-8':
        sys.stdout.reconfigure(encoding='utf-8')
    if sys.stderr.encoding != 'utf-8':
        sys.stderr.reconfigure(encoding='utf-8')
    
    port = int(os.environ.get("DASHBOARD_API_PORT", "7374"))
    print(f"Dice Dashboard Live API running on http://localhost:{port}")
    print("WARNING: LIVE MODE - Real money betting enabled!")
    uvicorn.run(app, host="127.0.0.1", port=port)
