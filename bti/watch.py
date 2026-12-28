"""Telegram warning when market data stops coming in: Binance (Cycle) or Indodax (Spot). One message when a source
has been silent for STALE seconds, one when it is back. Each source follows the alert switch of its page.
It runs inside the app, so it cannot tell when the app itself is down."""
from __future__ import annotations

import asyncio
import logging
import time

from bti.settings_store import get_state, load_settings, set_state
from bti.telegram_text import clock, message

log = logging.getLogger(__name__)

KEY = "data_watch"     # bot_state: {"binance": last data ts, ...} of the sources already reported as silent
STALE = 3 * 3600
NAMES = {"binance": ("Data Binance", "Sinyal dan alert Cycle memakai data terakhir sampai data masuk lagi."),
         "indodax": ("Harga Indodax", "Alert target jual dan level DCA berhenti sampai harga masuk lagi.")}


class DataWatch:
    def __init__(self, sf, cycle, market, notifier, every: int = 300, started: int | None = None):
        self.sf, self.cycle, self.market, self.notifier, self.every = sf, cycle, market, notifier, every
        self.started = int(time.time()) if started is None else started   # counts as the last data until there is any
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="data-watch")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    async def _loop(self) -> None:
        while True:
            await asyncio.sleep(self.every)
            try:
                await self.check(int(time.time()))
            except Exception:
                log.exception("data watch failed")

    def _load(self):
        with self.sf() as s:
            st = load_settings(s)
            return {"binance": st.cycle_alert_telegram, "indodax": st.spot_alert_telegram}, get_state(s, KEY) or {}

    def _save(self, told: dict) -> None:
        with self.sf() as s:
            set_state(s, KEY, told)

    async def check(self, now: int) -> int:
        """Returns how many messages went out. A failed one is tried again at the next check."""
        on, told = await asyncio.to_thread(self._load)
        if on["indodax"]:
            await self.market.prices()   # the page may be closed: ask now, so an old time means a real outage
        last = {"binance": self.cycle.last_ok, "indodax": self.market.last_ok}
        count = 0
        for src, (name, effect) in NAMES.items():
            seen = last[src] or self.started
            silent = now - seen >= STALE
            if not on[src]:
                if told.pop(src, None) is not None:
                    await asyncio.to_thread(self._save, told)
                continue
            if silent and src not in told:
                text = message(f"{name} tidak masuk sejak {clock(seen)}", [effect, "Dicoba lagi otomatis."])
            elif not silent and src in told and last[src]:
                text = message(f"{name} masuk lagi", [f"Terputus sejak {clock(told[src])}."])
            else:
                continue
            if await self.notifier.send(text):
                count += 1
                if silent:
                    told[src] = seen
                else:
                    del told[src]
                await asyncio.to_thread(self._save, told)
        return count
