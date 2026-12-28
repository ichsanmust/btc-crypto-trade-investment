"""Leverage and position size of a swing signal (pure, no I/O). One place for the Cycle page and Telegram.
Example numbers for the reader, never an order."""
from __future__ import annotations

from bti.cycle.replay import DCL_MIN_DAYS

MAINT = 0.005     # maintenance margin, rough: isolated liquidation ~ 1/L - MAINT from entry
MAX_LEV = 10
DEFAULT_SIZING = {"balance": 1000.0, "long": 2.0, "short": 1.0}   # USDT, and risk per signal in % of the balance


def stop_dist(entry: float, sl: float) -> float:
    return abs(entry - sl) / entry


def max_leverage(entry: float, sl: float) -> int:
    """Highest leverage whose isolated liquidation still lies beyond the stop (at least 1, at most 10)."""
    return max(1, min(MAX_LEV, int(1 / (stop_dist(entry, sl) + MAINT))))


def liquidation(side: str, entry: float, lev: int) -> float:
    room = 1 / lev - MAINT
    return entry * (1 - room if side == "long" else 1 + room)


def position_pct(entry: float, sl: float, risk_pct: float) -> float:
    """Position as % of the balance for a loss of `risk_pct`% at the stop, within the highest leverage."""
    return min(risk_pct / stop_dist(entry, sl), 100.0 * max_leverage(entry, sl))


def plan_of(s: dict) -> dict:
    """What the page needs besides the signal itself: leverage, liquidation and the planned exit of a long."""
    lev = max_leverage(s["entry"], s["sl"])
    return {"max_lev": lev, "liq": liquidation(s["side"], s["entry"], lev),
            "plan_exit_ts": s["dcl_ts"] + DCL_MIN_DAYS * 86400 if s["side"] == "long" else None}


def hit_stop(s: dict, candle) -> bool:
    """Whether `candle` (a daily one after the entry, still running or not) touched the stop of an open signal."""
    if not s["open"] or candle.time <= s["entry_ts"]:
        return False
    return candle.low <= s["sl"] if s["side"] == "long" else candle.high >= s["sl"]


def with_stop(s: dict, candle) -> dict:
    """The signal as it will be once `candle` closes, when that candle already touched the stop: a stop is final,
    whatever the close becomes. Otherwise unchanged."""
    if not hit_stop(s, candle):
        return s
    return {**s, "exit_ts": candle.time, "exit": s["sl"], "r": -1.0, "reason": "stop", "open": False}
