"""Telegram alerts of the Spot page: a sell target of an open BUY was reached, or the price came down to an
unfilled level of the DCA plan. Info only, no orders.

One loop for the whole app. An alert is marked as sent only after Telegram accepted it, so a failed send is
tried again on the next round; a target changed meanwhile stays armed."""
from __future__ import annotations

import asyncio
import logging
import time

from sqlalchemy import update

from bti.models import SpotPlanLevel, SpotTransaction
from bti.settings_store import load_settings
from bti.spot import plan, store
from bti.spot.lots import open_buys
from bti.telegram_text import bold, message, rupiah as _rp, signed

log = logging.getLogger(__name__)


def target_text(lot: dict, live: float) -> str:
    plus = "" if lot["pnl_idr"] < 0 else "+"
    pnl = f"{plus}{_rp(lot['pnl_idr'])} ({signed(lot['pnl_pct'], '.2f')}%)"
    return message(f"Target jual BUY #{lot['id']} tersentuh",
                   [f"Harga sekarang: {bold(_rp(live))}", f"Target: {_rp(lot['target_idr'])}",
                    f"Harga beli: {_rp(lot['price_idr'])}", f"Sisa: {lot['left']:.8f} BTC"],
                   [f"Kalau dijual sekarang: {bold(pnl)} setelah fee"])


def level_text(lv: dict, view: dict) -> str:
    left = _rp(view["left_idr"]) if view["left_idr"] is not None else "total dana belum diisi"
    part = f" (sisa dari {_rp(lv['amount_idr'])})" if lv.get("buys") else ""
    return message(f"Harga masuk level DCA {_rp(lv['price_idr'])}",
                   [f"Harga sekarang: {bold(_rp(view['live_idr']))}", f"Rencana beli: {_rp(lv.get('rest_idr', lv['amount_idr']))}{part}",
                    f"Sisa dana rencana: {left}"])


MAX_PRICE_AGE = 120   # seconds; during an Indodax outage no alert is better than one on an old price


class SpotAlerts:
    def __init__(self, sf, market, notifier, every: int = 30):
        self.sf, self.market, self.notifier, self.every = sf, market, notifier, every
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="spot-alerts")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    async def _loop(self) -> None:
        while True:
            try:
                await self.check(int(time.time()))
            except Exception:
                log.exception("spot alerts failed")
            await asyncio.sleep(self.every)

    async def check(self, now: int) -> int:
        """Send what is due at the current price; returns how many messages went out."""
        if not await asyncio.to_thread(self._armed):
            return 0
        live, _ = await self.market.ticker(max_age=MAX_PRICE_AGE)
        if not live:
            return 0
        count = 0
        for text, mark in await asyncio.to_thread(self._due, live):
            if await self.notifier.send(text):
                await asyncio.to_thread(mark, now)
                count += 1
        return count

    def _armed(self) -> bool:
        with self.sf() as s:
            return load_settings(s).spot_alert_telegram

    def _due(self, live: float) -> list:
        with self.sf() as s:
            rows = store.all_rows(s)
            view = plan.plan_view(plan.load_plan(s), plan.levels(s), rows, live)
        lots = open_buys(rows, live)["lots"]
        out = [(target_text(x, live), self._mark_target(x)) for x in lots
                if x["target_reached"] and x["target_hit_ts"] is None]
        return out + [(level_text(x, view), self._mark_level(x)) for x in view["levels"]
                      if x["reached"] and not x["filled"] and x["hit_ts"] is None]

    def _mark_level(self, lv: dict):
        def mark(now: int) -> None:
            t = SpotPlanLevel
            with self.sf() as s:
                s.execute(update(t).where(t.id == lv["id"], t.price_idr == lv["price_idr"]).values(hit_ts=now))
                s.commit()
        return mark

    def _mark_target(self, lot: dict):
        def mark(now: int) -> None:
            t = SpotTransaction
            with self.sf() as s:   # only if it is still the target that was announced
                s.execute(update(t).where(t.id == lot["id"], t.target_idr == lot["target_idr"])
                          .values(target_hit_ts=now))
                s.commit()
        return mark
