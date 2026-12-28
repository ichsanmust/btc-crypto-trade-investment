"""Background sync of Binance candles + cached cycle state for the Cycle page.

A failure here only affects the Cycle page and its alerts.
"""
from __future__ import annotations

import asyncio
import logging
import threading
import time
from dataclasses import asdict

from bti.cycle.alerts import alert_events
from bti.cycle.dayinfo import day_at
from bti.cycle.detect import cycle_state, phase_at
from bti.cycle.fouryear import KEY as LOWS_KEY, candidate, merged, new_low
from bti.cycle.replay import replay_dcl
from bti.cycle.sizing import with_stop
from bti.cycle.source import STEP
from bti.cycle.store import last_time, load, sync_interval
from bti.market.types import Candle
from bti.settings_store import get_state, load_settings, set_state

log = logging.getLogger(__name__)

ORDER = ("1d", "1w", "4h", "1h")  # daily first: it drives the detection
DAILY_ALL = 100_000
LIVE_TTL = 5      # seconds: the page polls about every 10 s, many tabs share one Binance call
LIVE_LIMIT = 3   # running candle + the closed ones the 5-minute sync may not have stored yet
SENT_KEY = "cycle_alerts_sent"
RECENT = 3 * 86400   # a new key for an older event (rule change, downtime) is marked, not sent


class CycleService:
    def __init__(self, sf, client, every: int = 300, notifier=None):
        self.sf = sf
        self.client = client
        self.notifier = notifier
        self.every = every
        self.filling = True
        self.error: str | None = None
        self.last_ok: int | None = None      # last sync without an error
        self._state_lock = threading.Lock()  # state() runs in worker threads
        self._task: asyncio.Task | None = None
        self._state: dict | None = None
        self._state_key: tuple | None = None
        self._daily: tuple | None = None   # what _state was built from: daily candles, DCL replay, 4-year lows
        self._live: dict[str, tuple[int, dict]] = {}
        self._live_locks = {iv: asyncio.Lock() for iv in STEP}

    async def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="cycle-sync")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None
        aclose = getattr(self.client, "aclose", None)
        if aclose is not None:
            try:
                await aclose()
            except Exception:
                pass

    async def _loop(self) -> None:
        while True:
            try:
                await self.sync_once(int(time.time()))
            except Exception:
                log.exception("cycle sync failed")
            try:
                await self.check_alerts(int(time.time()))
            except Exception:
                log.exception("cycle alerts failed")
            self.filling = False
            await asyncio.sleep(self.every)

    async def sync_once(self, now: int) -> None:
        errors = []
        for iv in ORDER:
            try:
                n = await sync_interval(self.sf, self.client, iv, now)
                if n:
                    log.info("cycle: %d candle %s baru", n, iv)
            except Exception as e:
                errors.append(f"{iv}: {type(e).__name__}")
                log.warning("cycle sync %s failed: %s", iv, e)
        self.error = "; ".join(errors) or None
        if not errors:
            self.last_ok = now

    async def check_alerts(self, now: int) -> int:
        """Send the events not sent yet; returns how many were sent. Runs after every sync.

        First run (no stored keys) and switch off: mark the events as sent without sending, so a
        restart or switching the alerts on never replays old signals. Otherwise an event is marked only
        after Telegram accepted it: a failed one is tried again at the next check."""
        if self.notifier is None:
            return 0
        state = await asyncio.to_thread(self.state, now)
        if not state.get("ready"):
            return 0

        def load_sent():
            with self.sf() as s:
                st = load_settings(s)
                return get_state(s, SENT_KEY), st.cycle_alert_telegram, st.cycle_sizing
        sent, on, sizing = await asyncio.to_thread(load_sent)
        state = {**state, "signals": await self._with_live_stops(state, now)}   # when off too: marked, not sent later
        events = alert_events(state, now, sizing)
        known = set(sent or [])   # every key derives from history: bounded, never trimmed

        def save():
            with self.sf() as s:
                set_state(s, SENT_KEY, sorted(known))
        count, marked = 0, sent is None
        for key, text, ts in events:
            if key in known:
                continue
            if sent is not None and on and ts >= now - RECENT:
                if not await self.notifier.send(text):
                    continue
                count += 1
                known.add(key)
                await asyncio.to_thread(save)   # at once: a stop in the middle must not send it twice
                continue
            known.add(key)
            marked = True
        if marked:
            await asyncio.to_thread(save)
        return count

    async def _with_live_stops(self, state: dict, now: int) -> list[dict]:
        """Signals, with a running one closed when today's daily candle already touched its stop. Its exit alert
        then goes out now instead of after the candle closes, under the same key, so it is sent once."""
        signals = state.get("signals") or []
        if not any(s["open"] for s in signals):
            return signals
        day = await self._running_day(now)
        last = ((state.get("data") or {}).get("last") or {}).get("1d")
        if day is None or (last is not None and day["time"] != last + STEP["1d"]):
            return signals   # days in between are not stored yet: the next sync decides
        candle = Candle(*(day[k] for k in ("time", "open", "high", "low", "close", "volume")))
        return [with_stop(s, candle) for s in signals]

    async def _running_day(self, now: int) -> dict | None:
        rows = (await self.live("1d", now))["candles"]
        return rows[-1] if rows and rows[-1]["running"] else None

    async def live_page(self, interval: str, now: int) -> dict:
        """live(), plus today's daily candle: the stops of the signals look at its low and high on every timeframe."""
        out, day = await asyncio.gather(self.live(interval, now), self._running_day(now))
        return {**out, "day": day}

    def candles(self, interval: str, before: int | None, limit: int):
        with self.sf() as s:
            return load(s, interval, before, limit)

    def state(self, now: int) -> dict:
        with self.sf() as s:
            last = {iv: last_time(s, iv) for iv in STEP}
            extra = get_state(s, LOWS_KEY) or []
            key = (last["1d"], now // 86400, tuple(map(tuple, extra)))
            with self._state_lock:
                if self._state is None or self._state_key != key:
                    daily = load(s, "1d", None, DAILY_ALL)
                    known, rep = merged(extra), replay_dcl(daily)
                    st = cycle_state(daily, now, known, rep)
                    st["four_year_candidate"] = candidate(daily, st["windows"]["four_year"]["start"])
                    self._state, self._daily, self._state_key = st, (daily, rep, known), key
                state = self._state
        return {**state, "data": {"filling": self.filling, "last": last, "error": self.error}}

    def four_year(self, now: int) -> dict:
        """What the Setting page shows about the 4-year lows."""
        st = self.state(now)
        return {"lows": st["four_year"], "window": st["windows"]["four_year"], "phase": st["now"]["phase"],
                "candidate": st["four_year_candidate"]}

    def add_low(self, date: str, confirmed: bool = False) -> None:
        """ValueError when the date cannot be a new 4-year low, LowerLow when it needs a confirmation."""
        with self.sf() as s:
            extra = get_state(s, LOWS_KEY)
            set_state(s, LOWS_KEY, new_low(load(s, "1d", None, DAILY_ALL), extra, date, confirmed))

    def remove_low(self, date: str) -> bool:
        """Only lows entered on the Setting page can be removed."""
        with self.sf() as s:
            extra = get_state(s, LOWS_KEY) or []
            keep = [x for x in extra if x[0] != date]
            if len(keep) == len(extra):
                return False
            set_state(s, LOWS_KEY, keep)
            return True

    def moments(self, now: int, at: int, times: dict) -> dict:
        """Cycle position at `at`, and the day number of each {id: ts}, for the Spot page."""
        st = self.state(now)
        if not st["ready"]:
            return {"ready": False}
        daily, rep, known = self._daily
        cur = day_at(daily, rep, at)
        kinds = ["hari ke-40"] if cur and cur["zone"] else []
        kinds += [z["kind"] for z in st["zones"] if z["kind"] == "jendela WCL" and z["start"] <= at <= z["end"]]
        return {"ready": True, "at": at, "day": cur and cur["day"], "dcl_ts": cur and cur["dcl_ts"],
                "phase": phase_at(at, known), "zone": kinds, "zones": st["zones"],
                "tx": {k: day_at(daily, rep, ts) for k, ts in times.items()}}

    async def live(self, interval: str, now: int) -> dict:
        """Latest candles from Binance for the chart only (never stored, never used for detection)."""
        async with self._live_locks[interval]:   # callers at the same time share one Binance call
            hit = self._live.get(interval)
            if hit is not None and now - hit[0] < LIVE_TTL:
                return hit[1]
            step = STEP[interval]
            try:
                got = await self.client.fetch(interval, None, LIVE_LIMIT)
                out = {"candles": [{**asdict(c), "running": c.time + step > now} for c in got], "error": None}
            except Exception as e:
                out = {"candles": [], "error": type(e).__name__}
            self._live[interval] = (now, out)
            return out
