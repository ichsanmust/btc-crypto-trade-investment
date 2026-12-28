"""Swing signals from the DCL cycle (spec 2026-12-19-cycle-sinyal). Info only, never traded.

A DCL confirmation that later moves (see replay.replay_dcl) still counts as a signal that was shown, and
here it ends at its stop.

Long:  entry = close of the DCL confirmation day; stop = DCL low (hit when a daily low <= stop);
       exit = close of day 40 after the DCL low, or the stop.
Short: only in the bear phase of the 4-year cycle (phase_at). Entry = first daily close under the
       low of the DCL in force the day before, on any day (before day 40 the DCL then moves, from
       day 40 it failed); once per DCL. Stop = DCL low x 1.05 (hit when a daily high >= stop);
       exit = close of the next DCL confirmation, or the stop. Backtest 2017-2026: in bear 33
       shorts PF 3.52, in bull 31 shorts PF 0.29, hence the phase filter.
A stop and an exit on the same candle count as the stop.
"""
from __future__ import annotations

from collections.abc import Callable

from bti.cycle.replay import DCL_MIN_DAYS, Replay
from bti.market.types import Candle

SHORT_STOP = 1.05   # short stop = DCL low x 1.05
FEE_PCT = 0.1       # round trip, % of the entry; only in the summary


def _signal(daily, side, m, i, sl, stop_hit, exit_at, exit_reason) -> dict:
    """Walk from the day after entry: stop first, then the planned exit; open when neither came."""
    e = daily[i].close
    risk = abs(e - sl)
    best = e
    for j in range(i + 1, len(daily)):
        c = daily[j]
        best = max(best, c.high) if side == "long" else min(best, c.low)
        if stop_hit(c):
            return _out(daily, side, m, i, sl, best, j, sl, "stop", -1.0)
        if exit_at(j):
            r = (c.close - e) / risk if side == "long" else (e - c.close) / risk
            return _out(daily, side, m, i, sl, best, j, c.close, exit_reason, r)
    last = daily[-1].close
    r = (last - e) / risk if side == "long" else (e - last) / risk
    return _out(daily, side, m, i, sl, best, None, None, "berjalan", r)


def _out(daily, side, m, i, sl, best, j, exit_px, reason, r) -> dict:
    return {"side": side, "dcl_ts": daily[m].time, "entry_ts": daily[i].time, "entry": daily[i].close,
            "sl": sl, "exit_ts": daily[j].time if j is not None else None, "exit": exit_px,
            "best": best, "r": r, "reason": reason, "open": j is None}


def swing_signals(daily: list[Candle], rep: Replay, phase_of: Callable[[int], str | None]) -> list[dict]:
    """phase_of(ts) -> "bull" | "bear" | None; shorts only where it says "bear". Longs ignore it."""
    out = []
    conf_days = sorted(c for _, c in rep.confirms)
    for m, c in rep.confirms:
        sl = daily[m].low
        if daily[c].close <= sl:
            continue
        out.append(_signal(daily, "long", m, c, sl, lambda k, sl=sl: k.low <= sl,
                           lambda j, m=m: j - m >= DCL_MIN_DAYS, "hari ke-40"))
    seen = set()
    for i in range(1, len(daily)):
        a = rep.active[i - 1]            # the DCL in force yesterday: today's close may also move it
        if a is None or a[0] in seen:
            continue
        m = a[0]
        if daily[i].close < daily[m].low:
            seen.add(m)                  # only the first breakdown of a DCL counts, in any phase
            if phase_of(daily[i].time) != "bear":
                continue
            sl = daily[m].low * SHORT_STOP
            nxt = next((x for x in conf_days if x > i), None)
            out.append(_signal(daily, "short", m, i, sl, lambda k, sl=sl: k.high >= sl,
                               lambda j, nxt=nxt: nxt is not None and j >= nxt, "DCL berikutnya"))
    out.sort(key=lambda s: s["entry_ts"])
    return out


def warning_zones(daily: list[Candle], rep: Replay, wcl_window: dict | None) -> list[dict]:
    """Day 40 after the active DCL low until the next confirmation; and the WCL window once started."""
    out = []
    pts = [p for p in rep.pts if p[1] is not None]
    for k, (m, c) in enumerate(pts):
        start = max(m + DCL_MIN_DAYS, c)
        nxt = pts[k + 1][1] if k + 1 < len(pts) else None
        if start >= len(daily) or (nxt is not None and nxt <= start):
            continue
        out.append({"kind": "hari ke-40", "start": daily[start].time,
                    "end": daily[nxt].time if nxt is not None else None})
    if wcl_window and daily and wcl_window["start"] <= daily[-1].time:
        out.append({"kind": "jendela WCL", "start": wcl_window["start"], "end": wcl_window["end"]})
    return out


def signal_stats(signals: list[dict]) -> dict:
    out = {}
    for side in ("long", "short"):
        rs = [s["r"] - FEE_PCT / 100 * s["entry"] / abs(s["entry"] - s["sl"])
              for s in signals if s["side"] == side and not s["open"]]
        win = sum(r for r in rs if r > 0)
        loss = -sum(r for r in rs if r <= 0)
        out[side] = {"n": len(rs), "win_pct": (sum(r > 0 for r in rs) * 100 // len(rs)) if rs else 0,
                     "avg_r": sum(rs) / len(rs) if rs else 0.0,
                     "pf": (win / loss) if loss else None}
    return out
