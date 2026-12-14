import json
import os
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

# Add repo root to path for lib.stake_api import (standalone or under ~/dice-lab)
_THIS_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = _THIS_ROOT if (_THIS_ROOT / "lib" / "stake_api.py").exists() else _THIS_ROOT.parent

# Path to bet history file
BET_HISTORY_PATH = REPO_ROOT / "config" / "bet_history.json"

# Thread lock for concurrent access
_BET_HISTORY_LOCK = threading.Lock()


def _read_bet_history() -> List[Dict[str, Any]]:
    """Read bet history from file, tolerating a missing or corrupt file (returns [])."""
    try:
        if not BET_HISTORY_PATH.exists():
            return []
        
        data = json.loads(BET_HISTORY_PATH.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return data
        return []
    except (OSError, ValueError):
        return []


def _write_bet_history(history: List[Dict[str, Any]]) -> bool:
    """Atomically rewrite bet history file so a crash cannot truncate it."""
    try:
        BET_HISTORY_PATH.parent.mkdir(parents=True, exist_ok=True)
        
        # Create a temporary file to write to first
        directory = os.path.dirname(os.path.abspath(BET_HISTORY_PATH)) or "."
        fd, tmp_path = tempfile.mkstemp(prefix=".bet_history_", suffix=".tmp", dir=directory)
        
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
                json.dump(history, f, ensure_ascii=False, indent=2)
            
            # Replace the original file with the temporary file
            os.replace(tmp_path, BET_HISTORY_PATH)
            
        finally:
            # Clean up temporary file if it still exists
            if os.path.exists(tmp_path):
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass
                    
        return True
    except Exception:
        return False


def add_bet_record(record: Dict[str, Any]) -> bool:
    """Add a new bet record to history."""
    with _BET_HISTORY_LOCK:
        history = _read_bet_history()
        
        # Add timestamp if not provided
        if "timestamp" not in record:
            record["timestamp"] = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        
        # Add ID if not provided
        if "id" not in record:
            record["id"] = str(uuid.uuid4())
        
        # Add to beginning of list (most recent first)
        history.insert(0, record)
        
        # Limit history to 1000 records to prevent file bloat
        if len(history) > 1000:
            history = history[:1000]
        
        return _write_bet_history(history)


def get_bet_history() -> List[Dict[str, Any]]:
    """Get all bet records from history."""
    with _BET_HISTORY_LOCK:
        return _read_bet_history()


def clear_bet_history() -> bool:
    """Clear all bet history."""
    with _BET_HISTORY_LOCK:
        return _write_bet_history([])


def get_bet_history_by_mode(mode: str) -> List[Dict[str, Any]]:
    """Get bet history filtered by mode (SIM or LIVE)."""
    with _BET_HISTORY_LOCK:
        history = _read_bet_history()
        return [record for record in history if record.get("mode") == mode]


def get_bet_history_by_id(record_id: str) -> Dict[str, Any]:
    """Get a specific bet record by ID."""
    with _BET_HISTORY_LOCK:
        history = _read_bet_history()
        for record in history:
            if record.get("id") == record_id:
                return record
        return {}


def delete_bet_record(record_id: str) -> bool:
    """Delete a specific bet record by ID."""
    with _BET_HISTORY_LOCK:
        history = _read_bet_history()
        new_history = [record for record in history if record.get("id") != record_id]
        return _write_bet_history(new_history)


def update_bet_record(record_id: str, updates: Dict[str, Any]) -> bool:
    """Update a specific bet record by ID."""
    with _BET_HISTORY_LOCK:
        history = _read_bet_history()
        updated = False
        
        for i, record in enumerate(history):
            if record.get("id") == record_id:
                # Update the record with provided values
                for key, value in updates.items():
                    record[key] = value
                updated = True
                break
        
        if updated:
            return _write_bet_history(history)
        
        return False