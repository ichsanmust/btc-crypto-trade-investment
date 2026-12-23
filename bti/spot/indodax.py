"""Indodax public market data for the Spot page (BTC only): last prices from /api/summaries and
OHLCV from the TradingView history endpoint. No keys, no user data; failures fall back to the cache."""
from __future__ import annotations

import logging
import time

import httpx

log = logging.getLogger(__name__)

BASE = "https://indodax.com"
TFS = {"1", "15", "30", "60", "240", "1D", "3D", "1W"}
LOOKBACK_DAYS = {"1": 2, "15": 14, "30": 30, "60": 60, "240": 180, "1D": 730, "3D": 1460, "1W": 2190}
MIN_FROM = 1388534400
TICKER_TTL = 5.0    # the Spot page polls every 10 s, like Cycle; tabs share one Indodax call
CANDLES_TTL = 5.0


class Indodax:
    def __init__(self, base: str = BASE, http: httpx.AsyncClient | None = None, clock=time.monotonic):
        self._base = base.rstrip("/")
        self._http = http
        self._clock = clock
        self._ticker: tuple[float, tuple[float | None, float | None]] | None = None
        self._candles: dict[tuple[str, str, int], tuple[float, list[dict]]] = {}

    async def _get(self, path: str, params: dict | None = None):
        http = self._http or httpx.AsyncClient(timeout=10)
        try:
            r = await http.get(self._base + path, params=params)
            r.raise_for_status()
            return r.json()
        finally:
            if self._http is None:
                await http.aclose()

    async def ticker(self, max_age: float | None = None) -> tuple[float | None, float | None]:
        """(btc_idr, usdt_idr) last prices. When Indodax fails: the previous ones, unless older than `max_age` s."""
        now = self._clock()
        if self._ticker and now - self._ticker[0] < TICKER_TTL:
            return self._ticker[1]
        try:
            tk = (await self._get("/api/summaries"))["tickers"]
            vals = (_pos(tk["btc_idr"]["last"]), _pos(tk["usdt_idr"]["last"]))
        except Exception as e:
            log.warning("indodax ticker failed: %s", type(e).__name__)
            old = self._ticker
            return old[1] if old and (max_age is None or now - old[0] <= max_age) else (None, None)
        if vals[0] is not None or vals[1] is not None:
            self._ticker = (now, vals)
        return vals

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

    async def _fetch(self, symbol: str, tf: str, lookback: int) -> list[dict]:
        key = (symbol, tf, lookback)
        now = self._clock()
        hit = self._candles.get(key)
        if hit and now - hit[0] < CANDLES_TTL:
            return hit[1]
        to = int(time.time())
        params = {"symbol": symbol, "tf": tf, "from": max(MIN_FROM, to - lookback * 86400), "to": to}
        try:
            data = await self._get("/tradingview/history_v2", params)
            if not isinstance(data, list):
                raise ValueError("unexpected body")
        except Exception as e:
            log.warning("indodax candles failed: %s", type(e).__name__)
            return hit[1] if hit else []
        by_time: dict[int, dict] = {}
        for row in data:
            c = _row(row)
            if c:
                by_time[c["time"]] = c
        out = [by_time[t] for t in sorted(by_time)]
        if out:
            self._candles[key] = (now, out)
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
