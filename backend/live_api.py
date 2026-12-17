#!/usr/bin/env python3
"""
FastAPI backend for Dice Dashboard Live Mode.
Proxies requests to lib/stake_api.py for real Stake betting using the Fusion engine.

Endpoints:
  GET  /api/fusion/config                - Read FusionConfig from config/fusion.env
  POST /api/fusion/config                - Write non-secret FusionConfig into config/fusion.env
  GET  /api/fusion/strategies            - List named strategy snapshots
  POST /api/fusion/strategies            - Create/overwrite a named strategy
  DELETE /api/fusion/strategies/{name}   - Delete a named strategy
  POST /api/fusion/live/status           - Check API connection + get balance
  POST /api/fusion/live/run              - Run live fusion bot (blocking, returns on finish)
  POST /api/fusion/live/start            - Start live fusion bot in background (returns jobId)
  GET  /api/fusion/live/job/{job_id}     - Poll live job progress & new rolls
  POST /api/fusion/live/stop/{job_id}    - Request running live job to stop
  POST /api/fusion/live/stop-on-hit/{id} - Toggle stopOnHit on a running live job
"""

from __future__ import annotations

import json
import math
import os
import random
import re
import sys
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Optional

# Add repo root to path for lib.stake_api import (standalone or under ~/dice-lab)
_THIS_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = _THIS_ROOT if (_THIS_ROOT / "lib" / "stake_api.py").exists() else _THIS_ROOT.parent
sys.path.insert(0, str(REPO_ROOT))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from lib.stake_api import StakeClient, StakeAPIError, StakeAuthError, StakeBetError

# Import bet history functionality (supports both direct script execution and package import)
_BACKEND_DIR = str(Path(__file__).resolve().parent)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)
from bet_history import add_bet_record, get_bet_history, clear_bet_history, get_bet_history_by_mode, get_bet_history_by_id, delete_bet_record, update_bet_record
from automation_engine import clamp_bet_for_automation, create_automation_state, evaluate_automation

# ══════════════════════════════════════════════════════════════════
# FastAPI App Setup
# ══════════════════════════════════════════════════════════════════

app = FastAPI(
    title="Dice Dashboard Live API",
    description="Backend for live Stake betting from web dashboard",
    version="1.2.0",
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


class StopOnHitRequest(BaseModel):
    stopOnHit: bool = False


class RunRequest(BaseModel):
    apiKey: str
    currency: str = "trx"
    baseUrl: str = "https://stake.bz"
    mode: int = 2  # 1 = Wager, 2 = Profit
    rounds: int = 10

    # Full FusionConfig fields (optional; defaults mirror DEFAULT_FUSION)
    houseEdge: float = 1.0
    enableVault: bool = False

    autoCalBaseBet: Optional[bool] = None
    manualBaseBet: Optional[float] = None

    autoCalLossMul: Optional[bool] = None
    manualLossMul: Optional[float] = None

    autoCalAllowedLoss: bool = False
    riskAlpha: float = 0.01
    allowedLosses: int = 700
    minBet: Optional[float] = None

    wagerChance: float = 98.0
    wagerBetPct: float = 2.5
    wagerTarget: float = 100.0
    enableWagerTarget: bool = True

    lossCutPct: float = 4.0
    recoverProfitPct: float = 1.0

    autoChance: bool = False
    chanceMin: float = 0.5
    chanceMax: float = 0.88
    chanceFixed: Optional[float] = None
    randomOnWin: bool = False
    randomOnLose: bool = False
    riskBonusPct: float = 10.0

    stopProfit: float = 0.5
    stopLoss: float = 0.0
    stopLossStreak: int = 0
    stopOnHit: bool = False
    automation: Optional[dict[str, Any]] = None

    # Legacy optional overrides (kept for backward compatibility)
    startBalance: Optional[float] = None
    baseBet: Optional[float] = None
    chance: Optional[float] = None
    lossMul: Optional[float] = None


# ══════════════════════════════════════════════════════════════════
# Fusion Engine Math Helpers (mirrors fusion.ts / fusion_native.py)
# ══════════════════════════════════════════════════════════════════

def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def payout_for(chance_pct: float, house_edge: float) -> float:
    cd = _clamp(chance_pct / 100.0, 0.0001, 0.9999)
    payout = (1.0 - house_edge / 100.0) / cd if house_edge > 0 else 0.99 / cd
    if payout <= 1.0:
        payout = 1.0001
    return payout


def multiplier_for(
    chance_pct: float,
    bonus_pct: float,
    use_house_edge: bool,
    house_edge: float,
) -> float:
    payout = payout_for(chance_pct, house_edge if use_house_edge else 0.0)
    return 1.0 + (1.0 + bonus_pct / 100.0) / (payout - 1.0)


def divisor_by_mul(mul: float, losses: int) -> float:
    if mul <= 1.0:
        return float(max(1, losses))
    total = 0.0
    term = 1.0
    for _ in range(losses):
        total += term
        term *= mul
        if not math.isfinite(total):
            return float("inf")
    return total


def allowed_losses_for(chance_pct: float, alpha: float) -> int:
    p = _clamp(chance_pct / 100.0, 0.0001, 0.9999)
    q = 1.0 - p
    if q >= 1.0:
        return 999
    safe_alpha = max(1e-12, min(0.9999, alpha))
    return max(3, math.ceil(math.log(safe_alpha) / math.log(q)))


def affordable_losses(bet: float, mul: float, capital: float, cap: int = 999) -> int:
    """
    Consecutive losses the capital survives at `bet`.

    Used when the bet floor (min bet) is higher than the money-based base bet:
    the ladder then costs more than the capital, so the theoretical
    allowed-losses count is unreachable and must be capped.
    """
    limit = max(1, min(int(cap), 999))
    if bet <= 0 or capital <= 0:
        return 1
    step = mul if mul > 1 else 1.0
    total = 0.0
    term = bet
    n = 0
    ceiling = capital * (1 + 1e-9)
    while n < limit:
        total += term
        if total > ceiling:
            break
        n += 1
        term *= step
    return max(1, n)


def random_chance(chance_min: float, chance_max: float) -> float:
    lo = min(chance_min, chance_max)
    hi = max(chance_min, chance_max)
    return _clamp(random.uniform(lo, hi), 0.01, 98.0)


# ══════════════════════════════════════════════════════════════════
# Helper: Create StakeClient
# ══════════════════════════════════════════════════════════════════

def create_client(api_key: str, base_url: str) -> StakeClient:
    """Create StakeClient with provided credentials."""
    return StakeClient(api_key=api_key, base_url=base_url)


# ══════════════════════════════════════════════════════════════════
# Fusion config SSOT — read config/fusion.env (never returns secrets)
# ══════════════════════════════════════════════════════════════════

_ENV_REF_RE = re.compile(r"\$\{(\w+)(?::-)?\}|\$(\w+)")

# field name in the dashboard payload -> fusion.env key -> coercion
_FUSION_ENV_MAP: tuple[tuple[str, str, str], ...] = (
    ("startBalance", "START_BALANCE", "float"),
    ("houseEdge", "HE", "float"),
    ("maxRounds", "GLOBAL_MAX_ROUNDS", "int"),
    ("roundDelay", "GLOBAL_ROUND_DELAY", "float"),
    ("mainMode", "FUSION_MAIN_MODE", "int"),
    ("enableVault", "FUSION_ENABLE_VAULT", "bool"),
    ("autoCalBaseBet", "AUTO_CAL_BASE_BET", "bool"),
    ("manualBaseBet", "FUSION_MANUAL_BASE_BET", "float"),
    ("autoCalLossMul", "AUTO_CAL_LOSS_MUL", "bool"),
    ("manualLossMul", "FUSION_MANUAL_LOSS_MUL", "float"),
    ("autoCalAllowedLoss", "AUTO_CAL_ALLOWED_LOSS", "bool"),
    ("riskAlpha", "FUSION_RISK_ALPHA", "float"),
    ("allowedLosses", "FUSION_ALLOWED_LOSSES", "int"),
    ("minBet", "FUSION_MIN_BET", "float"),
    ("wagerChance", "FUSION_WAGER_CHANCE", "float"),
    ("wagerBetPct", "FUSION_WAGER_BET_PCT", "float"),
    ("wagerTarget", "FUSION_WAGER_TARGET", "float"),
    ("enableWagerTarget", "FUSION_ENABLE_WAGER_TARGET", "bool"),
    ("lossCutPct", "FUSION_LOSS_CUT_PCT", "float"),
    ("recoverProfitPct", "FUSION_RECOVER_PROFIT_PCT", "float"),
    ("autoChance", "FUSION_AUTO_CHANCE", "bool"),
    ("chanceMin", "FUSION_CHANCE_MIN", "float"),
    ("chanceMax", "FUSION_CHANCE_MAX", "float"),
    ("chanceFixed", "FUSION_CHANCE_FIXED", "float"),
    ("randomOnWin", "FUSION_RANDOM_ON_WIN", "bool"),
    ("randomOnLose", "FUSION_RANDOM_ON_LOSE", "bool"),
    ("riskBonusPct", "FUSION_RISK_BONUS_PCT", "float"),
    ("stopProfit", "FUSION_STOP_PROFIT", "float"),
    ("stopLoss", "FUSION_STOP_LOSS", "float"),
    ("stopLossStreak", "FUSION_STOP_LOSS_STREAK", "int"),
    # Non-secret live settings (the API key is deliberately never exposed).
    ("currency", "STAKE_CURRENCY", "str"),
    ("currencyPresets", "STAKE_CURRENCY_PRESETS", "str"),
    ("baseUrl", "STAKE_BASE_URL", "str"),
)


def fusion_env_path() -> Path:
    """config/fusion.env, or the FUSION_CONFIG / DICE_CONFIG override."""
    override = os.environ.get("FUSION_CONFIG") or os.environ.get("DICE_CONFIG")
    return Path(override).expanduser() if override else REPO_ROOT / "config" / "fusion.env"


def read_env_file(path: Path) -> dict[str, str]:
    """Parse KEY=VALUE lines with comment stripping and ${VAR} expansion.

    strip() runs before the comment test on purpose: fusion.env wraps notes
    onto indented continuation lines ("    # 0 = ...") that would otherwise
    parse as phantom keys. Empty values are kept so callers can tell an
    unset key from a zero.
    """
    env: dict[str, str] = {}
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return env

    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key.startswith("export "):
            key = key[len("export "):].strip()
        if not key:
            continue
        env[key] = value.split("#", 1)[0].strip().strip("\"'")

    for _ in range(5):
        changed = False
        for k, v in list(env.items()):
            new_v = _ENV_REF_RE.sub(lambda m: env.get(m.group(1) or m.group(2), ""), v)
            if new_v != v:
                env[k] = new_v
                changed = True
        if not changed:
            break
    return env


def _env_raw(env: dict[str, str], key: str) -> Optional[str]:
    v = env.get(key, "").strip()
    return v or None


def fusion_config_from_env(env: dict[str, str]) -> dict[str, Any]:
    """Map fusion.env keys onto the dashboard's FusionConfig fields.

    Missing or unparsable values are omitted so the frontend keeps its
    DEFAULT_FUSION fallback instead of receiving a bogus zero.
    """
    out: dict[str, Any] = {}
    for field, key, kind in _FUSION_ENV_MAP:
        raw = _env_raw(env, key)
        if raw is None:
            continue
        if kind == "str":
            out[field] = raw
            continue
        if kind == "bool":
            out[field] = raw.lower() in ("1", "true", "yes", "on")
            continue
        try:
            out[field] = int(float(raw)) if kind == "int" else float(raw)
        except ValueError:
            continue
    return out


# ── write side: dashboard → config/fusion.env (SSOT) ───────────────
# The dashboard used to persist edits only in localStorage, so reloading
# the page (and the live monitor) snapped back to the old file values.
# These helpers write the whitelisted keys back into the real file while
# preserving comments, ordering, the API key, and every unrelated line.

_ENV_KEYS_BY_FIELD: dict[str, str] = {field: key for field, key, _ in _FUSION_ENV_MAP}
_ENV_KINDS_BY_FIELD: dict[str, str] = {field: kind for field, _, kind in _FUSION_ENV_MAP}
_ENV_KINDS_BY_KEY: dict[str, str] = {key: kind for _, key, kind in _FUSION_ENV_MAP}
_SECRET_KEY_RE = re.compile(
    r"(API_?KEY|TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE_?KEY|CREDENTIAL)",
    re.IGNORECASE,
)


def _is_secret_key(key: str) -> bool:
    return bool(_SECRET_KEY_RE.search(str(key or "")))


def _same_env_value(kind: str, old: str, new: str) -> bool:
    """True when the on-disk text already means the requested value."""
    if kind == "str":
        return old.strip() == new.strip()
    if kind == "bool":
        return (old.strip().lower() in ("1", "true", "yes", "on")) == (new == "1")
    try:
        return float(old) == float(new)
    except ValueError:
        return False


def _format_env_value(field: str, value: Any) -> Optional[str]:
    """Coerce one dashboard value into the text stored in fusion.env."""
    kind = _ENV_KINDS_BY_FIELD.get(field)
    if kind is None:
        return None
    if kind == "bool":
        if isinstance(value, str):
            return "1" if value.strip().lower() in ("1", "true", "yes", "on") else "0"
        return "1" if bool(value) else "0"
    if kind == "str":
        text = str(value).replace("\r", " ").replace("\n", " ").strip()
        return text or None
    if kind == "int":
        try:
            return str(int(float(value)))
        except (TypeError, ValueError):
            return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    # repr() keeps the shortest round-trip form (70.88530943 stays exact).
    return repr(number)


def write_fusion_env(updates: dict[str, Any]) -> dict[str, Any]:
    """Write whitelisted dashboard fields into config/fusion.env.

    Returns {"written": n, "valid": m, "path": Path}. Secret keys and unknown
    fields are ignored, so a browser can never overwrite STAKE_API_KEY.
    Keys whose value is already on disk are skipped to keep the file stable
    (no needless "0" → "0.0" churn when the UI saves the whole config).
    """
    path = fusion_env_path()
    accepted: dict[str, str] = {}
    for field, value in (updates or {}).items():
        key = _ENV_KEYS_BY_FIELD.get(str(field))
        if not key or _is_secret_key(key):
            continue
        formatted = _format_env_value(str(field), value)
        if formatted is not None:
            accepted[key] = formatted

    if not accepted:
        return {"written": 0, "valid": 0, "path": path}

    if path.exists():
        current = read_env_file(path)
        clean = {
            key: value
            for key, value in accepted.items()
            if not (
                key in current
                and _same_env_value(_ENV_KINDS_BY_KEY[key], current[key], value)
            )
        }
    else:
        clean = dict(accepted)

    if not clean:
        return {"written": 0, "valid": len(accepted), "path": path}

    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        lines_out = [f"{key}={value}" for key, value in clean.items()]
        path.write_text("\n".join(lines_out) + "\n", encoding="utf-8")
        return {"written": len(clean), "valid": len(accepted), "path": path}

    text = path.read_text(encoding="utf-8", errors="replace")
    raw_lines = text.splitlines()

    # Recover inline comments first: values are parsed from the file, but
    # comments must survive the rewrite.
    trailing_comments: dict[str, str] = {}
    for raw in raw_lines:
        stripped = raw.strip()
        if not stripped or stripped.startswith("#") or "=" not in raw:
            continue
        key, _, rest = raw.partition("=")
        _, sep, comment = rest.partition("#")
        if sep:
            trailing_comments[key.strip()] = comment.strip()

    lines_out: list[str] = []
    updated_keys: set[str] = set()
    for raw in raw_lines:
        stripped = raw.strip()
        if not stripped or stripped.startswith("#") or "=" not in raw:
            lines_out.append(raw)
            continue
        key, _, _rest = raw.partition("=")
        key = key.strip()
        if key.startswith("export "):
            key = key[len("export "):].strip()
        if key in clean and not _is_secret_key(key):
            new_line = f"{key}={clean[key]}"
            comment = trailing_comments.get(key)
            if comment:
                new_line += f"  #{comment}"
            lines_out.append(new_line)
            updated_keys.add(key)
        else:
            lines_out.append(raw)

    new_keys = set(clean) - updated_keys
    if new_keys:
        lines_out.append("")
        lines_out.append("# [New keys added by dice-dashboard]")
        for key in sorted(new_keys):
            lines_out.append(f"{key}={clean[key]}")

    # Atomic replace so a crash cannot truncate the SSOT file.
    directory = os.path.dirname(os.path.abspath(path)) or "."
    fd, tmp_path = tempfile.mkstemp(prefix=".fusion_env_", suffix=".tmp", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(lines_out) + "\n")
        try:
            os.chmod(tmp_path, os.stat(path).st_mode & 0o777)
        except OSError:
            pass
        os.replace(tmp_path, path)
    finally:
        if os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    return {"written": len(clean), "valid": len(accepted), "path": path}



# ══════════════════════════════════════════════════════════════════
# Named strategies — config/strategies.json next to fusion.env
# ══════════════════════════════════════════════════════════════════
# A "strategy" is a full, named FusionConfig snapshot. It lives beside
# fusion.env so it follows the same backups and is shared by every device
# that talks to this API. Loading one still writes fusion.env, which stays
# the engine's SSOT.

_STRATEGIES_LOCK = threading.Lock()
_STRATEGY_NAME_MAX = 60
_STRATEGY_NAME_BAD = ("/", "\\")


def strategies_path() -> Path:
    """Named-strategy store beside fusion.env (same directory, same backup)."""
    return fusion_env_path().parent / "strategies.json"


def _clean_strategy_name(name: Any) -> Optional[str]:
    text = str(name or "").strip()
    if not text or len(text) > _STRATEGY_NAME_MAX:
        return None
    if any(ord(ch) < 32 for ch in text) or any(bad in text for bad in _STRATEGY_NAME_BAD):
        return None
    return text


def sanitize_strategy_config(raw: Any) -> dict[str, Any]:
    """Keep only whitelisted, non-secret fusion fields with valid values."""
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    for field, key, kind in _FUSION_ENV_MAP:
        if field not in raw or _is_secret_key(key):
            continue
        formatted = _format_env_value(field, raw[field])
        if formatted is None:
            continue
        if kind == "bool":
            out[field] = formatted == "1"
        elif kind == "int":
            out[field] = int(formatted)
        elif kind == "float":
            out[field] = float(formatted)
        else:
            out[field] = formatted
    return out


def _read_strategies() -> list[dict[str, Any]]:
    """Read the store, tolerating a missing or corrupt file (returns [])."""
    path = strategies_path()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    items = data.get("strategies") if isinstance(data, dict) else data
    if not isinstance(items, list):
        return []
    out: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        name = _clean_strategy_name(item.get("name"))
        config = sanitize_strategy_config(item.get("config"))
        if not name or not config:
            continue
        out.append(
            {
                "name": name,
                "createdAt": str(item.get("createdAt") or ""),
                "updatedAt": str(item.get("updatedAt") or ""),
                "config": config,
            }
        )
    return out


def _write_strategies(items: list[dict[str, Any]]) -> Path:
    """Atomically rewrite the store so a crash cannot truncate it."""
    path = strategies_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(
        {"version": 1, "strategies": items}, ensure_ascii=False, indent=2
    )
    directory = os.path.dirname(os.path.abspath(path)) or "."
    fd, tmp_path = tempfile.mkstemp(prefix=".strategies_", suffix=".tmp", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(payload + "\n")
        os.replace(tmp_path, path)
    finally:
        if os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    return path


def _strategies_display_path(path: Path) -> str:
    try:
        return path.resolve().relative_to(REPO_ROOT).as_posix()
    except (ValueError, OSError):
        return str(path)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# ══════════════════════════════════════════════════════════════════
# Live Job Store (for real-time polling)
# ══════════════════════════════════════════════════════════════════

_JOBS_LOCK = threading.Lock()
_LIVE_JOBS: dict[str, dict[str, Any]] = {}
_MAX_JOBS = 10


def _prune_old_jobs() -> None:
    if len(_LIVE_JOBS) <= _MAX_JOBS:
        return
    removable = [jid for jid, j in _LIVE_JOBS.items() if not j["running"]]
    for jid in removable[: len(_LIVE_JOBS) - _MAX_JOBS]:
        _LIVE_JOBS.pop(jid, None)


# ══════════════════════════════════════════════════════════════════
# Shared Fusion Live Engine
# ══════════════════════════════════════════════════════════════════

def _execute_live_fusion(
    req: RunRequest,
    job: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """
    Execute the Fusion live betting loop (Mode 1 = WAGER, Mode 2 = PROFIT).
    When `job` is provided, updates `job` after every single bet for real-time polling
    and respects `job["stop_requested"]` / `job["stop_on_hit"]`.
    """
    max_rounds = min(max(1, req.rounds), 20000)

    try:
        client = create_client(req.apiKey, req.baseUrl)

        ok, msg, _ = client.test_connection()
        if not ok:
            return {"ok": False, "error": f"Connection failed: {msg}"}

        api_balance = client.get_currency_balance(req.currency)
        if api_balance <= 0:
            return {"ok": False, "error": "No balance available"}

        stake_min_bet = StakeClient.get_currency_min_bet(req.currency)
        min_bet = max(stake_min_bet, req.minBet if req.minBet is not None else stake_min_bet)
        if api_balance < min_bet:
            return {"ok": False, "error": f"Balance ({api_balance}) below minimum bet ({min_bet})"}

        main_mode = 1 if req.mode == 1 else 2
        house_edge = max(0.0, req.houseEdge)
        enable_vault = bool(req.enableVault)

        if req.autoCalBaseBet is not None:
            auto_cal_base_bet = req.autoCalBaseBet
        else:
            auto_cal_base_bet = False

        manual_base_bet = (
            req.manualBaseBet
            if req.manualBaseBet is not None
            else (req.baseBet if req.baseBet is not None else max(min_bet, api_balance * 0.001))
        )

        if req.autoCalLossMul is not None:
            auto_cal_loss_mul = req.autoCalLossMul
        else:
            auto_cal_loss_mul = False

        manual_loss_mul = (
            req.manualLossMul
            if req.manualLossMul is not None
            else (req.lossMul if req.lossMul is not None else 1.006)
        )

        chance_fixed = _clamp(
            req.chanceFixed
            if req.chanceFixed is not None
            else (req.chance if req.chance is not None else 0.5),
            0.01,
            98.0,
        )
        chance_min = _clamp(req.chanceMin, 0.01, 98.0)
        chance_max = _clamp(req.chanceMax, 0.01, 98.0)
        wager_chance = _clamp(req.wagerChance, 0.01, 98.0)

        start_balance = api_balance
        balance = api_balance
        vault = 0.0
        session_start = start_balance
        original_cycle_balance = start_balance
        cycle_start_balance = start_balance
        profit_cycle_start = start_balance

        current_mode = "WAGER" if main_mode == 1 else "PROFIT"
        chance = wager_chance if current_mode == "WAGER" else (
            random_chance(chance_min, chance_max) if req.autoChance else chance_fixed
        )
        base_bet = min_bet
        divisor = 1.0
        loss_mul = manual_loss_mul
        allowed_losses = max(1, req.allowedLosses)

        consecutive_losses = 0
        loss_streak = 0
        max_loss_streak = 0
        wins = 0
        losses = 0

        wagered = 0.0
        wager_cycle_start = start_balance
        wager_base_bet = min_bet
        wager_loss_amount = 0.0

        def update_base(active_chance: Optional[float] = None) -> None:
            nonlocal allowed_losses, loss_mul, divisor, base_bet
            ref = active_chance if active_chance is not None else (
                chance_min if req.autoChance else chance_fixed
            )
            allowed_losses = (
                allowed_losses_for(ref, req.riskAlpha)
                if req.autoCalAllowedLoss
                else max(1, req.allowedLosses)
            )
            use_he = main_mode == 2
            eff_mul = (
                multiplier_for(ref, req.riskBonusPct, use_he, house_edge)
                if req.autoCalLossMul
                else manual_loss_mul
            )
            loss_mul = eff_mul
            if auto_cal_base_bet:
                d = divisor_by_mul(eff_mul, allowed_losses)
                divisor = d
                capital_base = original_cycle_balance if enable_vault else cycle_start_balance
                sized = (capital_base / d) if (math.isfinite(d) and d > 0) else min_bet
                base_bet = sized if sized >= min_bet else min_bet
            else:
                base_bet = max(manual_base_bet, min_bet)
                divisor = 1.0
            if base_bet < min_bet:
                base_bet = min_bet

            # Bet floor (or a manual base bet) can be larger than money-based
            # sizing: the ladder then costs more than the capital, so the
            # theoretical allowed-losses count is unreachable — cap it.
            survival_capital = balance if enable_vault else cycle_start_balance
            affordable = affordable_losses(base_bet, eff_mul, survival_capital, allowed_losses)
            if affordable < allowed_losses:
                allowed_losses = affordable

        def separate_profit_reset() -> None:
            nonlocal vault, balance, original_cycle_balance, cycle_start_balance
            cp = balance - original_cycle_balance
            if cp > 0:
                if enable_vault:
                    vault += cp
                    balance = original_cycle_balance
                    cycle_start_balance = original_cycle_balance
                else:
                    original_cycle_balance = balance
                    cycle_start_balance = balance

        def switch_to_wager() -> None:
            nonlocal current_mode, loss_streak, consecutive_losses
            nonlocal wager_cycle_start, wager_base_bet, wager_loss_amount, chance, next_bet
            current_mode = "WAGER"
            loss_streak = 0
            consecutive_losses = 0
            wager_cycle_start = balance
            wager_base_bet = (
                max(wager_cycle_start * (req.wagerBetPct / 100.0), min_bet)
                if auto_cal_base_bet
                else max(manual_base_bet, min_bet)
            )
            wager_loss_amount = 0.0
            chance = wager_chance
            next_bet = max(wager_base_bet, min_bet)

        def switch_to_profit() -> None:
            nonlocal current_mode, loss_streak, consecutive_losses
            nonlocal profit_cycle_start, cycle_start_balance, chance, next_bet
            current_mode = "PROFIT"
            loss_streak = 0
            consecutive_losses = 0
            profit_cycle_start = balance
            cycle_start_balance = balance
            chance = random_chance(chance_min, chance_max) if req.autoChance else chance_fixed
            update_base(chance)
            next_bet = max(base_bet, min_bet)

        def reset_progression() -> None:
            nonlocal consecutive_losses, loss_streak, next_bet, chance
            consecutive_losses = 0
            loss_streak = 0
            if current_mode == "WAGER":
                next_bet = max(wager_base_bet, min_bet)
                chance = wager_chance
            else:
                update_base(chance)
                next_bet = max(base_bet, min_bet)

        if current_mode == "WAGER":
            wager_base_bet = (
                max(balance * (req.wagerBetPct / 100.0), min_bet)
                if auto_cal_base_bet
                else max(manual_base_bet, min_bet)
            )
            next_bet = wager_base_bet
        else:
            update_base(chance)
            next_bet = max(base_bet, min_bet)

        if job is not None:
            with _JOBS_LOCK:
                job["start_balance"] = start_balance
                job["balance"] = balance
                job["api_balance"] = api_balance
                job["next_bet"] = next_bet
                job["chance"] = chance
                job["loss_mul"] = loss_mul
                job["allowed_losses"] = allowed_losses
                job["consecutive_losses"] = consecutive_losses
                job["current_mode"] = current_mode
                job["max_rounds"] = max_rounds

        rolls: list[dict[str, Any]] = []
        reason: Optional[str] = None
        auto_cfg = req.automation if isinstance(req.automation, dict) else None
        auto_state = create_automation_state(session_start)

        for rnd in range(1, max_rounds + 1):
            if job is not None:
                with _JOBS_LOCK:
                    if job["stop_requested"]:
                        reason = "stopped by user"
                        break

            requested_bet = clamp_bet_for_automation(next_bet, auto_cfg)
            actual_bet = min(requested_bet, balance)
            if actual_bet < min_bet:
                reason = "balance below minimum bet"
                break

            bet_chance = _clamp(chance, 0.01, 98.0)

            result = client.place_dice_bet(
                amount=actual_bet,
                chance=bet_chance,
                high=True,
                currency=req.currency,
            )

            pnl = float(result["round_pnl"])
            api_balance = float(result["balance"])
            balance = api_balance - vault if enable_vault else api_balance
            wagered += actual_bet
            won = bool(result["won"])

            # Create bet record for history
            bet_record = {
                "id": str(uuid.uuid4()),
                "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
                "mode": "LIVE",
                "balance": balance,
                "bet": actual_bet,
                "chance": bet_chance,
                "multiplier": payout_for(bet_chance, house_edge),
                "round": rnd,
                "won": won,
                "pnl": pnl,
                "vault": vault,
                "betId": str(result.get("bet_id") or ""),
                "nonce": int(result.get("nonce") or 0),
                "currency": req.currency,
                "baseUrl": req.baseUrl,
                "note": f"Round {rnd} in {current_mode} mode"
            }
            
            # Add to history
            add_bet_record(bet_record)
            
            # Consecutive loss count for this roll:
            # - on win: how many consecutive losses preceded this win (0 = won on 1st bet)
            # - on loss: consecutive losses including this roll
            roll_con_loss = consecutive_losses if won else (consecutive_losses + 1)

            # Create roll entry for the UI
            roll_entry = {
                "round": rnd,
                "bet": actual_bet,
                "chance": bet_chance,
                "roll": float(result["roll_val"]),
                "won": won,
                "pnl": pnl,
                "balance": balance,
                "vault": vault,
                "mode": current_mode,
                "conLoss": roll_con_loss,
                "betId": str(result.get("bet_id") or ""),
                "nonce": int(result.get("nonce") or 0),
            }
            rolls.append(roll_entry)

            if won:
                wins += 1
                loss_streak = 0
                consecutive_losses = 0

                if current_mode == "WAGER":
                    next_bet = max(wager_base_bet, min_bet)
                    chance = wager_chance
                    if main_mode == 1 and req.enableWagerTarget and wagered >= req.wagerTarget:
                        separate_profit_reset()
                        reason = "wager target reached"
                else:
                    if req.autoChance:
                        if req.randomOnWin:
                            chance = random_chance(chance_min, chance_max)
                    else:
                        chance = chance_fixed

                    update_base(chance)
                    next_bet = max(base_bet, min_bet)

                    if main_mode == 1:
                        need = wager_loss_amount + (original_cycle_balance * req.recoverProfitPct) / 100.0
                        gain = balance - profit_cycle_start
                        if gain >= need:
                            separate_profit_reset()
                            switch_to_wager()
                    else:
                        cp = balance - original_cycle_balance
                        if cp > 0:
                            separate_profit_reset()
                            if req.autoChance and not req.randomOnWin:
                                chance = random_chance(chance_min, chance_max)
                            update_base(chance)
                            next_bet = max(base_bet, min_bet)
            else:
                losses += 1
                loss_streak += 1
                consecutive_losses += 1
                max_loss_streak = max(max_loss_streak, loss_streak)

                if current_mode == "WAGER":
                    cycle_loss = wager_cycle_start - balance
                    loss_pct = (cycle_loss / wager_cycle_start) * 100.0 if wager_cycle_start > 0 else 0.0
                    if main_mode == 1 and loss_pct >= req.lossCutPct:
                        wager_loss_amount = cycle_loss
                        switch_to_profit()
                    else:
                        next_bet = max(wager_base_bet, min_bet)
                        chance = wager_chance
                else:
                    if req.autoChance and req.randomOnLose:
                        chance = random_chance(chance_min, chance_max)

                    use_he = main_mode == 2
                    mul = (
                        multiplier_for(chance, req.riskBonusPct, use_he, house_edge)
                        if req.autoCalLossMul
                        else manual_loss_mul
                    )
                    loss_mul = mul

                    new_bet = actual_bet * mul
                    if new_bet > balance:
                        new_bet = balance * 0.9
                    next_bet = max(new_bet, min_bet)

                    if consecutive_losses >= allowed_losses:
                        update_base(chance)
                        consecutive_losses = 0
                        next_bet = max(base_bet, min_bet)

                    if main_mode == 1:
                        need = wager_loss_amount + (original_cycle_balance * req.recoverProfitPct) / 100.0
                        gain = balance - profit_cycle_start
                        if gain >= need:
                            separate_profit_reset()
                            switch_to_wager()

            if next_bet < min_bet:
                next_bet = min_bet

            # Update roll entry vault in case separate_profit_reset() moved profit to vault
            roll_entry["vault"] = vault
            roll_entry["balance"] = balance

            total_pnl = (vault + (balance - original_cycle_balance)) if enable_vault else (balance - session_start)
            ratio = total_pnl / session_start if session_start > 0 else 0.0

            stop_on_hit = job["stop_on_hit"] if job is not None else req.stopOnHit

            if reason is None:
                if stop_on_hit and won:
                    reason = "stop on hit"
                elif req.stopProfit > 0 and ratio >= req.stopProfit:
                    reason = "profit target hit"
                elif req.stopLoss > 0 and ratio <= -req.stopLoss:
                    reason = "loss limit hit"
                elif req.stopLossStreak > 0 and loss_streak >= req.stopLossStreak:
                    reason = "loss streak limit"
                elif balance < min_bet:
                    reason = "balance below minimum bet"

            if reason is None and auto_cfg is not None:
                action = evaluate_automation(auto_state, auto_cfg, won, actual_bet, pnl)
                if action["type"] == "reset":
                    reset_progression()
                    if job is not None:
                        with _JOBS_LOCK:
                            job["last_auto_action"] = action["reason"]
                elif action["type"] == "stop":
                    reason = f"Auto: {action['reason']}"
                elif action["type"] in ("withdraw", "tip"):
                    verb = "ถอน" if action["type"] == "withdraw" else "ทิป"
                    reason = f"Auto: {action['reason']} (LIVE หยุดให้อัตโนมัติ ยังไม่รองรับการ{verb}อัตโนมัติ)"

            if job is not None:
                with _JOBS_LOCK:
                    job["rolls"].append(roll_entry)
                    job["rounds"] = len(rolls)
                    job["wins"] = wins
                    job["losses"] = losses
                    job["balance"] = balance
                    job["api_balance"] = api_balance
                    job["vault"] = vault
                    job["next_bet"] = next_bet
                    job["base_bet"] = base_bet
                    job["chance"] = chance
                    job["loss_mul"] = loss_mul
                    job["allowed_losses"] = allowed_losses
                    job["consecutive_losses"] = consecutive_losses
                    job["current_mode"] = current_mode
                    job["total_wagered"] = wagered
                    job["max_loss_streak"] = max_loss_streak
                    job["net_pnl"] = api_balance - start_balance
                    if reason is not None:
                        job["reason"] = reason

            if reason is not None:
                break

        final_balance = api_balance
        net_pnl = final_balance - start_balance

        return {
            "ok": True,
            "currency": req.currency,
            "mode": main_mode,
            "final_mode": current_mode,
            "rounds": len(rolls),
            "wins": wins,
            "losses": losses,
            "net_pnl": net_pnl,
            "start_balance": start_balance,
            "base_bet": base_bet,
            "final_balance": final_balance,
            "vault": vault,
            "total_wagered": wagered,
            "max_loss_streak": max_loss_streak,
            "reason": reason,
            "rolls": rolls[:200],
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
# Endpoints
# ══════════════════════════════════════════════════════════════════

@app.post("/api/fusion/live/status")
async def check_status(req: StatusRequest) -> dict[str, Any]:
    """Check Stake API connection and return balance."""
    try:
        client = create_client(req.apiKey, req.baseUrl)

        t0 = time.time()
        ok, msg, _ = client.test_connection()
        latency_ms = int((time.time() - t0) * 1000)

        if not ok:
            return {"ok": False, "error": msg}

        balances = client.get_balances()
        balance = balances.get(req.currency.lower(), 0.0)

        return {
            "ok": True,
            "balance": balance,
            "balances": balances,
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


@app.post("/api/fusion/live/run")
async def run_live(req: RunRequest) -> dict[str, Any]:
    """Run live fusion bot synchronously (returns when finished)."""
    return _execute_live_fusion(req)


@app.post("/api/fusion/live/start")
async def start_live_job(req: RunRequest) -> dict[str, Any]:
    """Start live fusion bot in a background thread for real-time monitor polling."""
    job_id = uuid.uuid4().hex[:12]
    max_rounds = min(max(1, req.rounds), 20000)

    job: dict[str, Any] = {
        "job_id": job_id,
        "running": True,
        "stop_requested": False,
        "stop_on_hit": bool(req.stopOnHit),
        "currency": req.currency,
        "mode": 1 if req.mode == 1 else 2,
        "current_mode": "WAGER" if req.mode == 1 else "PROFIT",
        "rounds": 0,
        "max_rounds": max_rounds,
        "wins": 0,
        "losses": 0,
        "start_balance": 0.0,
        "balance": 0.0,
        "api_balance": 0.0,
        "vault": 0.0,
        "next_bet": 0.0,
        "base_bet": float(req.minBet if req.minBet is not None else 0.0),
        "chance": 0.0,
        "loss_mul": float(req.manualLossMul or 1.006),
        "allowed_losses": max(1, req.allowedLosses),
        "consecutive_losses": 0,
        "net_pnl": 0.0,
        "last_auto_action": None,
        "total_wagered": 0.0,
        "max_loss_streak": 0,
        "reason": None,
        "error": None,
        "rolls": [],
    }

    with _JOBS_LOCK:
        _prune_old_jobs()
        _LIVE_JOBS[job_id] = job

    def _runner() -> None:
        res = _execute_live_fusion(req, job=job)
        with _JOBS_LOCK:
            job["running"] = False
            if not res.get("ok"):
                job["error"] = res.get("error") or "Live run failed"
            else:
                job["reason"] = res.get("reason")

    thread = threading.Thread(target=_runner, daemon=True)
    thread.start()

    return {"ok": True, "jobId": job_id}


@app.get("/api/fusion/live/job/{job_id}")
async def get_live_job(job_id: str, after: int = 0) -> dict[str, Any]:
    """Poll live job progress and rolls with round > after."""
    with _JOBS_LOCK:
        job = _LIVE_JOBS.get(job_id)
        if job is None:
            return {"ok": False, "error": f"Unknown job: {job_id}"}

        new_rolls = [r for r in job["rolls"] if r["round"] > after]
        return {
            "ok": True,
            "jobId": job_id,
            "running": job["running"],
            "stopRequested": job["stop_requested"],
            "currency": job["currency"],
            "mode": job["mode"],
            "currentMode": job["current_mode"],
            "rounds": job["rounds"],
            "maxRounds": job["max_rounds"],
            "wins": job["wins"],
            "losses": job["losses"],
            "startBalance": job["start_balance"],
            "balance": job["balance"],
            "apiBalance": job["api_balance"],
            "vault": job["vault"],
            "nextBet": job["next_bet"],
            "baseBet": job["base_bet"],
            "chance": job["chance"],
            "lossMul": job["loss_mul"],
            "allowedLosses": job["allowed_losses"],
            "consecutiveLosses": job["consecutive_losses"],
            "netPnl": job["net_pnl"],
            "totalWagered": job["total_wagered"],
            "maxLossStreak": job["max_loss_streak"],
            "reason": job["reason"],
            "error": job["error"],
            "newRolls": new_rolls,
        }


@app.post("/api/fusion/live/stop/{job_id}")
async def stop_live_job(job_id: str) -> dict[str, Any]:
    """Request a running live job to stop after the current bet."""
    with _JOBS_LOCK:
        job = _LIVE_JOBS.get(job_id)
        if job is None:
            return {"ok": False, "error": f"Unknown job: {job_id}"}
        job["stop_requested"] = True
        return {"ok": True, "jobId": job_id}


@app.post("/api/fusion/live/stop-on-hit/{job_id}")
async def update_live_stop_on_hit(job_id: str, req: StopOnHitRequest) -> dict[str, Any]:
    """Toggle stopOnHit on a running live job."""
    with _JOBS_LOCK:
        job = _LIVE_JOBS.get(job_id)
        if job is None:
            return {"ok": False, "error": f"Unknown job: {job_id}"}
        job["stop_on_hit"] = bool(req.stopOnHit)
        return {"ok": True, "jobId": job_id, "stopOnHit": job["stop_on_hit"]}


# ══════════════════════════════════════════════════════════════════
# Fusion config endpoint
# ══════════════════════════════════════════════════════════════════

@app.get("/api/fusion/config")
async def get_fusion_config() -> dict[str, Any]:
    """Return the FusionConfig currently held in config/fusion.env.

    Read-only: the file stays the SSOT for both engines and the monitor.
    Only whitelisted, non-secret keys are exposed (STAKE_API_KEY never is).
    """
    path = fusion_env_path()
    env = read_env_file(path)
    if not env:
        return {
            "ok": False,
            "error": f"Config not found or empty: {path}",
            "path": str(path),
        }

    try:
        mtime = path.stat().st_mtime
    except OSError:
        mtime = None

    try:
        display = path.resolve().relative_to(REPO_ROOT).as_posix()
    except (ValueError, OSError):
        display = str(path)

    return {
        "ok": True,
        "path": display,
        "mtime": mtime,
        "keys": len(env),
        "config": fusion_config_from_env(env),
    }


# ══════════════════════════════════════════════════════════════════
# Write-back: dashboard → config/fusion.env
# ══════════════════════════════════════════════════════════════════

@app.post("/api/fusion/config")
async def update_fusion_config(payload: dict[str, Any]) -> dict[str, Any]:
    """Persist dashboard edits into config/fusion.env.

    The file is the SSOT for both engines, so this is the only place the UI
    writes settings. Secrets (STAKE_API_KEY) and unknown keys are ignored.
    """
    updates = payload.get("config") if isinstance(payload, dict) else None
    if not isinstance(updates, dict):
        updates = {k: v for k, v in (payload or {}).items() if k != "config"}

    result = write_fusion_env(updates)
    written = int(result["written"])
    valid = int(result.get("valid", 0))
    path: Path = result["path"]

    if valid == 0:
        return {
            "ok": False,
            "error": "No writable fusion config keys supplied",
            "path": str(path),
        }

    env = read_env_file(path)
    try:
        mtime = path.stat().st_mtime
    except OSError:
        mtime = None
    try:
        display = path.resolve().relative_to(REPO_ROOT).as_posix()
    except (ValueError, OSError):
        display = str(path)

    return {
        "ok": True,
        "path": display,
        "mtime": mtime,
        "written": written,
        "config": fusion_config_from_env(env),
    }


# ══════════════════════════════════════════════════════════════════
# Named strategies — config/strategies.json
# ══════════════════════════════════════════════════════════════════

@app.get("/api/fusion/strategies")
async def list_fusion_strategies() -> dict[str, Any]:
    """List saved strategy snapshots (full, non-secret FusionConfig)."""
    with _STRATEGIES_LOCK:
        items = _read_strategies()
    return {
        "ok": True,
        "path": _strategies_display_path(strategies_path()),
        "strategies": items,
    }


@app.post("/api/fusion/strategies")
async def save_fusion_strategy(payload: dict[str, Any]) -> dict[str, Any]:
    """Create or overwrite one named strategy.

    Name is the key, so saving with an existing name is an update. Values
    are filtered through the same whitelist as fusion.env, so secrets can
    never end up in the store.
    """
    body = payload if isinstance(payload, dict) else {}
    name = _clean_strategy_name(body.get("name"))
    config = sanitize_strategy_config(body.get("config"))
    if not name:
        return {
            "ok": False,
            "error": "Strategy name is required (1-60 chars, no slashes)",
        }
    if not config:
        return {"ok": False, "error": "No writable fusion config values supplied"}

    now = _now_iso()
    with _STRATEGIES_LOCK:
        items = _read_strategies()
        existing = next((item for item in items if item["name"] == name), None)
        if existing is not None:
            existing["config"] = config
            existing["updatedAt"] = now
            existing["createdAt"] = existing.get("createdAt") or now
        else:
            items.insert(
                0,
                {"name": name, "createdAt": now, "updatedAt": now, "config": config},
            )
        path = _write_strategies(items)
        saved = next(item for item in items if item["name"] == name)

    return {
        "ok": True,
        "path": _strategies_display_path(path),
        "strategy": saved,
        "strategies": items,
    }


@app.delete("/api/fusion/strategies/{name}")
async def delete_fusion_strategy(name: str) -> dict[str, Any]:
    """Delete one strategy by name. Missing names are reported, not fatal."""
    clean = _clean_strategy_name(name)
    if not clean:
        return {"ok": False, "error": "Invalid strategy name"}

    with _STRATEGIES_LOCK:
        items = _read_strategies()
        remaining = [item for item in items if item["name"] != clean]
        if len(remaining) == len(items):
            return {
                "ok": False,
                "error": f"Strategy not found: {clean}",
                "strategies": items,
            }
        path = _write_strategies(remaining)

    return {
        "ok": True,
        "path": _strategies_display_path(path),
        "strategies": remaining,
    }


# ══════════════════════════════════════════════════════════════════
# Health Check
# ══════════════════════════════════════════════════════════════════

@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "dice-dashboard-live-api"}


# ══════════════════════════════════════════════════════════════════
# Bet History Endpoints
# ══════════════════════════════════════════════════════════════════

@app.get("/api/fusion/history")
async def get_bet_history_endpoint() -> dict[str, Any]:
    """Get all bet history records."""
    history = get_bet_history()
    return {
        "ok": True,
        "history": history,
        "count": len(history)
    }


@app.get("/api/fusion/history/mode/{mode}")
async def get_bet_history_by_mode_endpoint(mode: str) -> dict[str, Any]:
    """Get bet history filtered by mode (SIM or LIVE)."""
    history = get_bet_history_by_mode(mode)
    return {
        "ok": True,
        "mode": mode,
        "history": history,
        "count": len(history)
    }


@app.get("/api/fusion/history/{record_id}")
async def get_bet_history_by_id_endpoint(record_id: str) -> dict[str, Any]:
    """Get a specific bet record by ID."""
    record = get_bet_history_by_id(record_id)
    if not record:
        return {
            "ok": False,
            "error": f"Record not found: {record_id}"
        }
    return {
        "ok": True,
        "record": record
    }


@app.delete("/api/fusion/history/{record_id}")
async def delete_bet_record_endpoint(record_id: str) -> dict[str, Any]:
    """Delete a specific bet record by ID."""
    if delete_bet_record(record_id):
        return {
            "ok": True,
            "message": "Record deleted successfully"
        }
    return {
        "ok": False,
        "error": f"Failed to delete record: {record_id}"
    }


@app.post("/api/fusion/history/clear")
async def clear_bet_history_endpoint() -> dict[str, Any]:
    """Clear all bet history."""
    if clear_bet_history():
        return {
            "ok": True,
            "message": "Bet history cleared successfully"
        }
    return {
        "ok": False,
        "error": "Failed to clear bet history"
    }


@app.post("/api/fusion/history")
async def add_bet_record_endpoint(record: dict) -> dict[str, Any]:
    """Add a new bet record to history."""
    if add_bet_record(record):
        return {
            "ok": True,
            "message": "Bet record added successfully"
        }
    return {
        "ok": False,
        "error": "Failed to add bet record"
    }


# ══════════════════════════════════════════════════════════════════
# Main Entry (for running directly)
# ══════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    import uvicorn
    if sys.stdout.encoding != "utf-8":
        sys.stdout.reconfigure(encoding="utf-8")
    if sys.stderr.encoding != "utf-8":
        sys.stderr.reconfigure(encoding="utf-8")

    port = int(os.environ.get("DASHBOARD_API_PORT", 7374))
    # Default stays loopback; set DASHBOARD_API_HOST=100.x.y.z (Tailscale) so the
    # Lightsail box's Caddy can reverse-proxy /api to this machine.
    host = os.environ.get("DASHBOARD_API_HOST", "127.0.0.1")
    uvicorn.run(app, host=host, port=port)
