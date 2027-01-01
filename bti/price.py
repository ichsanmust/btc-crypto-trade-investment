"""Light BTC price feed for the topbar: polls Binance public klines (symbol, interval, startTime only;
no key, no user data) and pushes `tick` and `status` events to the browser."""
from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable

import httpx

from bti.cycle.source import BASE, SYMBOL

log = logging.getLogger(__name__)

EVERY = 10        # seconds between polls
STALE = 60        # no success for this long = feed down
DAY = 86400


class PriceFeed:
    def __init__(self, hub, base: Callable[[], str] = lambda: BASE, http: httpx.AsyncClient | None = None, every: int = EVERY):
        self.hub = hub
        self._base = base
        self._http = http
        self.every = every
        self.price: float | None = None
        self.base24: float | None = None   # close of the hourly candle 24 h ago
        self.last_ok: float | None = None
        self._task: asyncio.Task | None = None

    def health(self) -> dict:
        age = None if self.last_ok is None else round(time.time() - self.last_ok, 1)
        connected = age is not None and age < STALE
        return {"status": "ok" if connected else "degraded", "feed_connected": connected, "last_tick_age_s": age}

    def snapshot(self) -> dict:
        return {"price": self.price, "base24": self.base24, **self.health()}

    async def poll_once(self, now: int) -> None:
        params = {"symbol": SYMBOL, "interval": "1h", "startTime": (now - DAY - 3600) * 1000}
        if self._http is None:
            self._http = httpx.AsyncClient(timeout=10)   # kept: one connection for all polls
        r = await self._http.get(self._base() + "/api/v3/klines", params=params)
        r.raise_for_status()
        rows = r.json()
        if not isinstance(rows, list) or not rows:
            raise ValueError("unexpected body")
        self.price = float(rows[-1][4])
        self.base24 = float(rows[-25][4]) if len(rows) >= 25 else float(rows[0][4])
        self.last_ok = time.time()

    async def _loop(self) -> None:
        was = None
        while True:
            try:
                await self.poll_once(int(time.time()))
                self.hub.publish("tick", {"price": self.price, "base24": self.base24})
            except Exception as e:
                log.warning("price feed failed: %s", type(e).__name__)
            h = self.health()
            if h["feed_connected"] != was:
                self.hub.publish("status", h)
                was = h["feed_connected"]
            await asyncio.sleep(self.every)

    async def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="price-feed")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None
        if self._http is not None:
            await self._http.aclose()
            self._http = None
