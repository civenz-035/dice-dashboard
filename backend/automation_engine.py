"""Auto-setting rule engine shared by the LIVE Fusion loop.

Mirrors frontend/src/lib/automationEngine.ts. Keep both sides in step:
tests/test-automation.mjs and tests/test_automation_engine.py run the same
cases against each implementation.
"""

from __future__ import annotations

from typing import Any, Optional


ACTION_NONE = {"type": "none", "reason": ""}

METRIC_LABEL = {
    "profit": "กำไร",
    "balance": "ยอดเงิน",
    "wagered": "ยอดเดิมพันสะสม",
    "bets": "จำนวนตา",
}


def create_automation_state(start_balance: float = 0.0) -> dict[str, Any]:
    return {
        "startBalance": float(start_balance),
        "bets": 0,
        "wins": 0,
        "losses": 0,
        "profit": 0.0,
        "wagered": 0.0,
        "winsInRow": 0,
        "lossesInRow": 0,
        "valueWonInRow": 0.0,
        "valueLostInRow": 0.0,
        "valueWon": 0.0,
        "valueLost": 0.0,
        "cycleBets": 0,
        "cycleWins": 0,
        "cycleLosses": 0,
        "cycleValueWon": 0.0,
        "cycleValueLost": 0.0,
        "cycleProfit": 0.0,
        "resets": 0,
    }


def _valid(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0 and value == value


def _num(value: Any, default: float = 0.0) -> float:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and value == value:
        return float(value)
    return default


def _label(value: float) -> str:
    return str(round(value * 100000000) / 100000000)


def _rule(container: Any, key: str) -> tuple[bool, float]:
    if not isinstance(container, dict):
        return False, 0.0
    rule = container.get(key)
    if not isinstance(rule, dict):
        return False, 0.0
    return bool(rule.get("enabled")), _num(rule.get("value"))


def _enabled(container: Any, key: str) -> bool:
    if not isinstance(container, dict):
        return False
    rule = container.get(key)
    return bool(rule.get("enabled")) if isinstance(rule, dict) else False


def _value(container: Any, key: str) -> float:
    return _num(container.get(key, {}).get("value")) if isinstance(container, dict) and isinstance(container.get(key), dict) else 0.0


def clamp_bet_for_automation(bet: float, config: Optional[dict[str, Any]]) -> float:
    if not isinstance(config, dict) or not config.get("enabled"):
        return bet
    advanced = config.get("advanced") or {}
    mm = advanced.get("minMaxBet") or {}
    min_on = _enabled(mm, "minBet")
    max_on = _enabled(mm, "maxBet")
    min_val = _value(mm, "minBet")
    max_val = _value(mm, "maxBet")
    nxt = float(bet)
    if min_on and _valid(min_val):
        nxt = max(nxt, min_val)
    if max_on and _valid(max_val):
        nxt = min(nxt, max_val)
    if nxt != nxt or nxt <= 0:
        return bet
    return nxt


def _metric(when: Any, state: dict[str, Any]) -> float:
    if when == "profit":
        return state["profit"]
    if when == "balance":
        return state["startBalance"] + state["profit"]
    if when == "wagered":
        return state["wagered"]
    return float(state["bets"])


def evaluate_automation(
    state: dict[str, Any],
    config: Optional[dict[str, Any]],
    won: bool,
    bet: float,
    pnl: float,
) -> dict[str, str]:
    bet = max(0.0, _num(bet))
    pnl = _num(pnl)

    state["bets"] += 1
    state["cycleBets"] += 1
    state["wagered"] += bet
    state["profit"] += pnl
    state["cycleProfit"] += pnl

    if won:
        gain = max(0.0, pnl)
        state["wins"] += 1
        state["cycleWins"] += 1
        state["winsInRow"] += 1
        state["lossesInRow"] = 0
        state["valueWonInRow"] += gain
        state["valueLostInRow"] = 0.0
        state["valueWon"] += gain
        state["cycleValueWon"] += gain
    else:
        lost = max(0.0, -pnl)
        state["losses"] += 1
        state["cycleLosses"] += 1
        state["lossesInRow"] += 1
        state["winsInRow"] = 0
        state["valueLostInRow"] += lost
        state["valueWonInRow"] = 0.0
        state["valueLost"] += lost
        state["cycleValueLost"] += lost

    if not isinstance(config, dict) or not config.get("enabled"):
        return dict(ACTION_NONE)

    reset_cfg = config.get("reset") or {}
    general = reset_cfg.get("general") or {}
    on_loss = reset_cfg.get("onLoss") or {}
    on_win = reset_cfg.get("onWin") or {}

    def stop(reason: str) -> dict[str, str]:
        return {"type": "stop", "reason": reason}

    def reset(reason: str) -> dict[str, str]:
        state["cycleBets"] = 0
        state["cycleWins"] = 0
        state["cycleLosses"] = 0
        state["cycleValueWon"] = 0.0
        state["cycleValueLost"] = 0.0
        state["cycleProfit"] = 0.0
        state["winsInRow"] = 0
        state["lossesInRow"] = 0
        state["valueWonInRow"] = 0.0
        state["valueLostInRow"] = 0.0
        state["resets"] += 1
        return {"type": "reset", "reason": reason}

    def hit(container: Any, key: str, current: float) -> bool:
        on, threshold = _rule(container, key)
        return on and _valid(threshold) and current >= threshold

    def threshold(container: Any, key: str) -> float:
        return _rule(container, key)[1]

    if hit(general, "stopAfterBets", state["bets"]):
        return stop(f"ครบ {_label(threshold(general, 'stopAfterBets'))} ตาแล้วหยุด")
    if hit(on_loss, "stopAfterLossesInRow", state["lossesInRow"]):
        return stop(f"แพ้ติดกัน {_label(threshold(on_loss, 'stopAfterLossesInRow'))} ตาแล้วหยุด")
    if hit(on_loss, "stopAfterLosses", state["losses"]):
        return stop(f"แพ้รวม {_label(threshold(on_loss, 'stopAfterLosses'))} ตาแล้วหยุด")
    if hit(on_loss, "stopAfterValueLostInRow", state["valueLostInRow"]):
        return stop(f"เสียติดกันครบ {_label(threshold(on_loss, 'stopAfterValueLostInRow'))} แล้วหยุด")
    if hit(on_loss, "stopAfterValueLost", state["valueLost"]):
        return stop(f"เสียสะสมครบ {_label(threshold(on_loss, 'stopAfterValueLost'))} แล้วหยุด")
    if hit(on_win, "stopAfterWinsInRow", state["winsInRow"]):
        return stop(f"ชนะติดกัน {_label(threshold(on_win, 'stopAfterWinsInRow'))} ตาแล้วหยุด")
    if hit(on_win, "stopAfterWins", state["wins"]):
        return stop(f"ชนะรวม {_label(threshold(on_win, 'stopAfterWins'))} ตาแล้วหยุด")
    if hit(on_win, "stopAfterValueWonInRow", state["valueWonInRow"]):
        return stop(f"ได้ติดกันครบ {_label(threshold(on_win, 'stopAfterValueWonInRow'))} แล้วหยุด")
    if hit(on_win, "stopAfterValueWon", state["valueWon"]):
        return stop(f"ได้สะสมครบ {_label(threshold(on_win, 'stopAfterValueWon'))} แล้วหยุด")

    advanced = config.get("advanced") or {}
    aw = advanced.get("autoWithdraw") or {}
    if aw.get("enabled"):
        lower = aw.get("lowerLimit") or {}
        upper = aw.get("upperLimit") or {}
        when_low = lower.get("when")
        if lower.get("then") == "stop" and _metric(when_low, state) < _num(lower.get("isLessThan")):
            return stop(f"{METRIC_LABEL.get(when_low, when_low)}ต่ำกว่า {_label(_num(lower.get('isLessThan')))} แล้วหยุด")
        when_high = upper.get("when")
        if _metric(when_high, state) > _num(upper.get("isMoreThan")):
            base = f"{METRIC_LABEL.get(when_high, when_high)}เกิน {_label(_num(upper.get('isMoreThan')))}"
            if upper.get("then") == "withdraw":
                return {"type": "withdraw", "reason": f"{base} — ถอนอัตโนมัติ"}
            if upper.get("then") == "tip":
                return {"type": "tip", "reason": f"{base} — ทิปอัตโนมัติ"}
            return stop(f"{base} แล้วหยุด")

    if hit(general, "resetAfterBets", state["cycleBets"]):
        return reset(f"รีเซ็ตทุก {_label(threshold(general, 'resetAfterBets'))} ตา")
    if hit(on_loss, "resetAfterLossesInRow", state["lossesInRow"]):
        return reset(f"รีเซ็ตเมื่อแพ้ติดกัน {_label(threshold(on_loss, 'resetAfterLossesInRow'))} ตา")
    if hit(on_loss, "resetAfterEveryLosses", state["cycleLosses"]):
        return reset(f"รีเซ็ตทุก {_label(threshold(on_loss, 'resetAfterEveryLosses'))} ครั้งที่แพ้")
    if hit(on_loss, "resetAfterValueLostInRow", state["valueLostInRow"]):
        return reset(f"รีเซ็ตเมื่อเสียติดกันครบ {_label(threshold(on_loss, 'resetAfterValueLostInRow'))}")
    if hit(on_loss, "resetAfterEveryValueLost", state["cycleValueLost"]):
        return reset(f"รีเซ็ตทุกยอดเสียสะสม {_label(threshold(on_loss, 'resetAfterEveryValueLost'))}")
    if hit(on_win, "resetAfterWinsInRow", state["winsInRow"]):
        return reset(f"รีเซ็ตเมื่อชนะติดกัน {_label(threshold(on_win, 'resetAfterWinsInRow'))} ตา")
    if hit(on_win, "resetAfterEveryWins", state["cycleWins"]):
        return reset(f"รีเซ็ตทุก {_label(threshold(on_win, 'resetAfterEveryWins'))} ครั้งที่ชนะ")
    if hit(on_win, "resetAfterValueWonInRow", state["valueWonInRow"]):
        return reset(f"รีเซ็ตเมื่อได้ติดกันครบ {_label(threshold(on_win, 'resetAfterValueWonInRow'))}")
    if hit(on_win, "resetAfterEveryValueWon", state["cycleValueWon"]):
        return reset(f"รีเซ็ตทุกยอดได้สะสม {_label(threshold(on_win, 'resetAfterEveryValueWon'))}")

    seed = advanced.get("resetSeed") or {}
    if hit(seed, "afterEveryBets", state["cycleBets"]):
        return reset(f"Seed: รีเซ็ตทุก {_label(threshold(seed, 'afterEveryBets'))} ตา")
    if hit(seed, "afterEveryWins", state["cycleWins"]):
        return reset(f"Seed: รีเซ็ตทุก {_label(threshold(seed, 'afterEveryWins'))} ครั้งที่ชนะ")
    if hit(seed, "afterEveryWinsInRow", state["winsInRow"]):
        return reset(f"Seed: รีเซ็ตเมื่อชนะติดกัน {_label(threshold(seed, 'afterEveryWinsInRow'))} ตา")
    if hit(seed, "afterEveryLosses", state["cycleLosses"]):
        return reset(f"Seed: รีเซ็ตทุก {_label(threshold(seed, 'afterEveryLosses'))} ครั้งที่แพ้")
    if hit(seed, "afterEveryLossesInRow", state["lossesInRow"]):
        return reset(f"Seed: รีเซ็ตเมื่อแพ้ติดกัน {_label(threshold(seed, 'afterEveryLossesInRow'))} ตา")
    if hit(seed, "afterEveryProfit", state["cycleProfit"]):
        return reset(f"Seed: รีเซ็ตเมื่อกำไรครบ {_label(threshold(seed, 'afterEveryProfit'))}")

    return dict(ACTION_NONE)
