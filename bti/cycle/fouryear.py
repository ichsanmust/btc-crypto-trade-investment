"""4-year lows entered by the owner on the Setting page, on top of the known ones in detect.FOUR_YEAR_LOWS.
The app only shows a candidate (lowest low since the window opened); it never enters one by itself."""
from __future__ import annotations

from datetime import datetime, timezone

from bti.cycle.detect import DAY, FOUR_YEAR_LOWS, FOUR_YEAR_MONTHS, FOUR_YEAR_SPREAD, add_months, utc_ts
from bti.market.types import Candle

KEY = "four_year_lows"    # bot_state: [["2026-12-05", 40832.87], ...]


def merged(extra: list | None) -> list[tuple[str, float]]:
    return sorted([*FOUR_YEAR_LOWS, *((d, float(low)) for d, low in extra or [])])


def day_str(ts: int) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d")


def candidate(daily: list[Candle], start: int) -> dict | None:
    """Lowest daily low from the start of the window on (closed candles only)."""
    span = [c for c in daily if c.time >= start]
    if not span:
        return None
    c = min(span, key=lambda x: x.low)
    return {"date": day_str(c.time), "ts": c.time, "low": c.low}


class LowerLow(ValueError):
    """The chosen day is not the lowest one of the window: ask before using it."""


def new_low(daily: list[Candle], extra: list | None, date: str, confirmed: bool = False) -> list:
    """`extra` with the low of `date` added, its price taken from the daily candle. ValueError with the reason;
    LowerLow when another day of the window is lower, unless `confirmed`."""
    lows = merged(extra)
    start = add_months(utc_ts(lows[-1][0]), FOUR_YEAR_MONTHS - FOUR_YEAR_SPREAD)
    ts = utc_ts(date)
    if ts < start:
        raise ValueError(f"tanggal harus {day_str(start)} atau sesudahnya (awal jendela, bulan ke-45 sejak low terakhir)")
    c = next((x for x in reversed(daily) if x.time == ts), None)
    if c is None:
        last = f", data terakhir {day_str(daily[-1].time)}" if daily else ""
        raise ValueError(f"belum ada candle harian yang sudah tutup untuk tanggal itu{last}")
    best = candidate(daily, start)
    if best["low"] < c.low and not confirmed:
        raise LowerLow(f"Low {date} adalah {c.low:,.0f}, padahal ada yang lebih rendah: "
                       f"{best['low']:,.0f} pada {best['date']}.")
    return [*(extra or []), [date, c.low]]


def days_left(end: int, now: int) -> int:
    return -(-(end - now) // DAY)
