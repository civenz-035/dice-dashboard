"""Parity tests for backend/automation_engine.py (mirrors tests/test-automation.mjs)."""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from automation_engine import (  # noqa: E402
    clamp_bet_for_automation,
    create_automation_state,
    evaluate_automation,
)


def cfg_with(mutate):
    config = {
        "version": 2,
        "enabled": True,
        "reset": {"general": {}, "onLoss": {}, "onWin": {}},
        "advanced": {
            "autoWithdraw": {
                "enabled": False,
                "upperLimit": {"when": "profit", "isMoreThan": 0, "then": "stop"},
                "lowerLimit": {"when": "profit", "isLessThan": 0, "then": "stop"},
            },
            "minMaxBet": {
                "minBet": {"enabled": False, "value": 0},
                "maxBet": {"enabled": False, "value": 0},
            },
            "resetSeed": {},
        },
    }
    mutate(config)
    return config


class AutomationEngineTest(unittest.TestCase):
    def test_stop_wins_over_reset(self):
        cfg = cfg_with(
            lambda c: c["reset"]["general"].update(
                {
                    "stopAfterBets": {"enabled": True, "value": 2},
                    "resetAfterBets": {"enabled": True, "value": 2},
                }
            )
        )
        state = create_automation_state(100)
        self.assertEqual(evaluate_automation(state, cfg, False, 1, -1)["type"], "none")
        self.assertEqual(evaluate_automation(state, cfg, False, 1, -1)["type"], "stop")

    def test_reset_clears_streak(self):
        cfg = cfg_with(
            lambda c: c["reset"]["onLoss"].update(
                {"resetAfterLossesInRow": {"enabled": True, "value": 2}}
            )
        )
        state = create_automation_state(100)
        self.assertEqual(evaluate_automation(state, cfg, False, 1, -1)["type"], "none")
        self.assertEqual(evaluate_automation(state, cfg, False, 1, -1)["type"], "reset")
        self.assertEqual(evaluate_automation(state, cfg, False, 1, -1)["type"], "none")
        self.assertEqual(evaluate_automation(state, cfg, False, 1, -1)["type"], "reset")

    def test_win_breaks_loss_streak(self):
        cfg = cfg_with(
            lambda c: c["reset"]["onLoss"].update(
                {"stopAfterLossesInRow": {"enabled": True, "value": 2}}
            )
        )
        state = create_automation_state(100)
        evaluate_automation(state, cfg, False, 1, -1)
        evaluate_automation(state, cfg, True, 1, 1)
        self.assertEqual(evaluate_automation(state, cfg, False, 1, -1)["type"], "none")

    def test_min_max_clamp(self):
        cfg = cfg_with(
            lambda c: c["advanced"]["minMaxBet"].update(
                {
                    "minBet": {"enabled": True, "value": 2},
                    "maxBet": {"enabled": True, "value": 10},
                }
            )
        )
        self.assertEqual(clamp_bet_for_automation(0.5, cfg), 2)
        self.assertEqual(clamp_bet_for_automation(25, cfg), 10)
        self.assertEqual(clamp_bet_for_automation(5, cfg), 5)
        cfg["enabled"] = False
        self.assertEqual(clamp_bet_for_automation(25, cfg), 25)

    def test_upper_limit_withdraw(self):
        cfg = cfg_with(
            lambda c: c["advanced"]["autoWithdraw"].update(
                {
                    "enabled": True,
                    "upperLimit": {"when": "profit", "isMoreThan": 5, "then": "withdraw"},
                    "lowerLimit": {"when": "profit", "isLessThan": -50, "then": "stop"},
                }
            )
        )
        state = create_automation_state(100)
        self.assertEqual(evaluate_automation(state, cfg, True, 1, 6)["type"], "withdraw")

    def test_lower_limit_stops(self):
        cfg = cfg_with(
            lambda c: c["advanced"]["autoWithdraw"].update(
                {
                    "enabled": True,
                    "lowerLimit": {"when": "balance", "isLessThan": 95, "then": "stop"},
                }
            )
        )
        state = create_automation_state(100)
        self.assertEqual(evaluate_automation(state, cfg, False, 6, -6)["type"], "stop")

    def test_total_bet_stop_survives_reset(self):
        cfg = cfg_with(
            lambda c: c["reset"]["general"].update(
                {
                    "stopAfterBets": {"enabled": True, "value": 4},
                    "resetAfterBets": {"enabled": True, "value": 2},
                }
            )
        )
        state = create_automation_state(100)
        evaluate_automation(state, cfg, True, 1, 1)
        self.assertEqual(evaluate_automation(state, cfg, True, 1, 1)["type"], "reset")
        evaluate_automation(state, cfg, True, 1, 1)
        self.assertEqual(evaluate_automation(state, cfg, True, 1, 1)["type"], "stop")


if __name__ == "__main__":
    unittest.main(verbosity=2)
