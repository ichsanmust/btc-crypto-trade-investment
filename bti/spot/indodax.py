"""Indodax public market data for the Spot page (BTC only): last prices from /api/summaries and
OHLCV from the TradingView history endpoint. No keys, no user data; failures fall back to the cache."""
from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx

log = logging.getLogger(__name__)

BASE = "https://indodax.com"
TFS = {"1", "15", "30", "60", "240", "1D", "3D", "1W"}
LOOKBACK_DAYS = {"1": 2, "15": 14, "30": 30, "60": 60, "240": 180, "1D": 730, "3D": 1460, "1W": 2190}
MIN_FROM = 1388534400
TICKER_TTL = 5.0    # the Spot page polls every 10 s, like Cycle; tabs share one Indodax call
CANDLES_TTL = 5.0
TAIL = 3
TAIL_DAYS = {"1": 1, "15": 1, "30": 1, "60": 1, "240": 2, "1D": 5, "3D": 14, "1W": 30}


RETRY_AFTER = 5.0   # after a failure, answer from the cache this long before asking Indodax again


@dataclass(frozen=True)
class Prices:
    btc_idr: float | None = None
    usdt_idr: float | None = None
    at: int | None = None      # unix s when Indodax gave these prices; None without any


class Indodax:
    def __init__(self, base: Callable[[], str] = lambda: BASE, http: httpx.AsyncClient | None = None, clock=time.monotonic):
        self._base = base
        self._http = http
        self._clock = clock
        self._prices: tuple[float, Prices] | None = None
        self._failed: dict[object, float] = {}   # what failed -> when
        self._candles: dict[tuple[str, str, int], tuple[float, list[dict]]] = {}
        self._locks: dict[object, asyncio.Lock] = {}   # one call at a time per thing asked

    @property
    def last_ok(self) -> int | None:
        return self._prices[1].at if self._prices else None

    async def aclose(self) -> None:
        if self._http is not None:
            await self._http.aclose()

    async def _get(self, path: str, params: dict | None = None):
        if self._http is None:
            self._http = httpx.AsyncClient(timeout=10)   # kept: one connection for all calls
        r = await self._http.get(self._base() + path, params=params)
        r.raise_for_status()
        return r.json()

    def _resting(self, key) -> bool:
        at = self._failed.get(key)
        return at is not None and self._clock() - at < RETRY_AFTER

    async def prices(self, max_age: float | None = None) -> Prices:
        """Last prices and when they were fetched. When Indodax fails: the previous ones, unless older than
        `max_age` s."""
        async with self._locks.setdefault("ticker", asyncio.Lock()):
            hit = self._prices
            if hit and self._clock() - hit[0] < TICKER_TTL:
                return hit[1]
            if not self._resting("ticker"):
                try:
                    tk = (await self._get("/api/summaries"))["tickers"]
                    new = Prices(_pos(tk["btc_idr"]["last"]), _pos(tk["usdt_idr"]["last"]), int(time.time()))
                    if new.btc_idr is None:
                        raise ValueError("no BTC price")
                    self._prices = (self._clock(), new)
                    return new
                except Exception as e:
                    log.warning("indodax ticker failed: %s", type(e).__name__)
                    self._failed["ticker"] = self._clock()
            return hit[1] if hit and (max_age is None or self._clock() - hit[0] <= max_age) else Prices()

    async def ticker(self, max_age: float | None = None) -> tuple[float | None, float | None]:
        """(btc_idr, usdt_idr) of prices()."""
        p = await self.prices(max_age)
        return p.btc_idr, p.usdt_idr

    async def candles(self, tf: str = "1D", quote: str = "IDR", days: int | None = None) -> list[dict]:
        tf = tf if tf in TFS else "1D"
        lookback = days if days and days > 0 else LOOKBACK_DAYS[tf]
        symbol = "BTCUSDT" if quote.upper() == "USDT" else "BTCIDR"
        rows = await self._fetch(symbol, tf, lookback)
        if rows or symbol == "BTCIDR":
            return rows
        idr = await self._fetch("BTCIDR", tf, lookback)
        _, rate = await self.ticker()
        if not idr or not rate:
            return []
        return [
            {**c, **{k: round(c[k] / rate, 8) for k in ("open", "high", "low", "close")}} for c in idr
        ]

    async def tail(self, tf: str, quote: str) -> list[dict]:
        """The last few candles only, for the periodic refresh of a chart that is already drawn."""
        return (await self.candles(tf, quote, TAIL_DAYS.get(tf, 5)))[-TAIL:]

    async def _fetch(self, symbol: str, tf: str, lookback: int) -> list[dict]:
        key = (symbol, tf, lookback)
        async with self._locks.setdefault(key, asyncio.Lock()):
            hit = self._candles.get(key)
            if (hit and self._clock() - hit[0] < CANDLES_TTL) or self._resting(key):
                return hit[1] if hit else []
            to = int(time.time())
            params = {"symbol": symbol, "tf": tf, "from": max(MIN_FROM, to - lookback * 86400), "to": to}
            try:
                data = await self._get("/tradingview/history_v2", params)
                if not isinstance(data, list):
                    raise ValueError("unexpected body")
            except Exception as e:
                log.warning("indodax candles failed: %s", type(e).__name__)
                self._failed[key] = self._clock()
                return hit[1] if hit else []
            by_time: dict[int, dict] = {}
            for row in data:
                c = _row(row)
                if c:
                    by_time[c["time"]] = c
            out = [by_time[t] for t in sorted(by_time)]
            if out:
                self._candles[key] = (self._clock(), out)
            return out


def _pos(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def _pick(row: dict, name: str):
    v = row.get(name.capitalize())
    return v if v is not None else row.get(name)


def _row(row) -> dict | None:
    if not isinstance(row, dict):
        return None
    try:
        t = int(float(_pick(row, "time")))
        o, h, l, c = (float(_pick(row, k)) for k in ("open", "high", "low", "close"))
        v = float(_pick(row, "volume") or 0)
    except (TypeError, ValueError):
        return None
    if min(t, o, h, l, c) <= 0:
        return None
    return {"time": t, "open": o, "high": h, "low": l, "close": c, "volume": max(0.0, v)}
