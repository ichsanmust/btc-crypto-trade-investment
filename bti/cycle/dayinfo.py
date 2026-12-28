"""Where a moment sits in the daily cycle, using only what was known then (pure, no I/O). For the Spot page."""
from __future__ import annotations

from bisect import bisect_right

from bti.cycle.replay import DCL_MIN_DAYS, Replay
from bti.market.types import Candle

DAY = 86400


def day_at(daily: list[Candle], rep: Replay, ts: int) -> dict | None:
    """Day number since the DCL in force at `ts`, seen from the last daily candle closed by then.
    None before the data or before the first confirmed DCL. A DCL found later does not rewrite the past.
    `zone` starts once the candle of day 40 has closed, like signals.warning_zones on the Cycle page."""
    i = bisect_right(daily, ts - DAY, key=lambda c: c.time) - 1
    if i < 0 or rep.active[i] is None:
        return None
    m = rep.active[i][0]
    day = (ts - daily[m].time) // DAY
    return {"day": day, "dcl_ts": daily[m].time, "zone": i - m >= DCL_MIN_DAYS}
