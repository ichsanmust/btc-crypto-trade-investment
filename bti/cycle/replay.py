"""Day-by-day replay of the DCL detection, shared by detect.py and signals.py (pure, no I/O).

replay_dcl walks the daily candles one day at a time, exactly as the live page would have seen them:
a DCL confirmation that later moves (daily close under its low before day 40) is kept in `confirms`."""
from __future__ import annotations

from dataclasses import dataclass

from bti.market.types import Candle

DCL_MIN_DAYS = 40      # search for the next low starts this many days after the previous DCL
SMA_LEN = 10
FIRST_DCL_DAYS = 75    # first DCL = lowest low in the first 75 days of data


def sma(closes: list[float]) -> list[float | None]:
    out: list[float | None] = [None] * len(closes)
    run = 0.0
    for i, c in enumerate(closes):
        run += c
        if i >= SMA_LEN:
            run -= closes[i - SMA_LEN]
        if i >= SMA_LEN - 1:
            out[i] = run / SMA_LEN
    return out


def argmin(lows: list[float], a: int, b: int) -> int:
    """First index of the lowest low in [a, b]."""
    best = a
    for k in range(a + 1, b + 1):
        if lows[k] < lows[best]:
            best = k
    return best


def argmax(highs: list[float], a: int, b: int) -> int:
    best = a
    for k in range(a + 1, b + 1):
        if highs[k] > highs[best]:
            best = k
    return best


def cross_up(closes, sma, i) -> bool:
    return (i >= 1 and sma[i] is not None and sma[i - 1] is not None
            and closes[i] > sma[i] and closes[i - 1] <= sma[i - 1])


@dataclass
class Replay:
    pts: list[tuple[int, int | None]]            # final DCLs (low idx, confirm idx)
    confirms: list[tuple[int, int]]              # every confirmation, also ones that moved later
    active: list[tuple[int, int] | None]         # confirmed DCL in force on day i, known on day i


def replay_dcl(daily: list[Candle]) -> Replay:
    n = len(daily)
    if n < FIRST_DCL_DAYS:
        return Replay([], [], [None] * n)
    lows = [c.low for c in daily]
    closes = [c.close for c in daily]
    avg = sma(closes)
    first = argmin(lows, 0, FIRST_DCL_DAYS - 1)
    first_conf = next((i for i in range(first + 1, n) if cross_up(closes, avg, i)), None)
    if first_conf is None:
        return Replay([(first, None)], [], [None] * n)
    pts: list[tuple[int, int | None]] = [(first, first_conf)]
    confirms: list[tuple[int, int]] = [(first, first_conf)]
    active: list[tuple[int, int] | None] = [None] * n
    starts = [0]                     # candidate-window start each DCL was found from
    ws = first + DCL_MIN_DAYS        # candidate window for the next DCL starts here
    i = first + 1                    # scan only moves forward; the window may start before i
    while i < n:
        m0, c0 = pts[-1] if pts else (None, None)
        if m0 is not None and c0 < i < m0 + DCL_MIN_DAYS and closes[i] < lows[m0]:
            # a daily close under the last DCL low within 40 days of it: that low was not the cycle
            # low. The DCL moves: drop it and search again from where it was found.
            pts.pop()
            ws = starts.pop()
        if i >= ws:
            m = argmin(lows, ws, i)     # lowest low since ws, known at day i
            if m < i and cross_up(closes, avg, i):
                pts.append((m, i))
                confirms.append((m, i))
                starts.append(ws)
                ws = m + DCL_MIN_DAYS
        if pts and pts[-1][1] is not None and pts[-1][1] <= i:
            active[i] = pts[-1]          # type: ignore[assignment]
        i += 1
    return Replay(pts, confirms, active)
