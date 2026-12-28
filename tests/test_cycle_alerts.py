import asyncio

import pytest
from sqlalchemy.pool import StaticPool

from bti.cycle.alerts import alert_events
from bti.cycle.service import CycleService
from bti.cycle.sizing import hit_stop
from bti.db import init_db, make_engine, make_session_factory
from bti.market.types import Candle
from bti.settings_store import get_state, save_settings, set_state
from tests.conftest import NOW

D = 86400
T = 1_780_000_000


@pytest.fixture
def sf():
    engine = make_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    init_db(engine, NOW)
    return make_session_factory(engine)


class FakeNotifier:
    def __init__(self):
        self.sent, self.ok = [], True

    async def send(self, text):
        self.sent.append(text)
        return self.ok


def _long(entry_ts=T, open_=False):
    return {"side": "long", "dcl_ts": entry_ts - 3 * D, "entry_ts": entry_ts, "entry": 50000.0, "sl": 46000.0,
            "exit_ts": None if open_ else entry_ts + 37 * D, "exit": None if open_ else 58000.0,
            "best": 60000.0, "r": 0.5 if open_ else 2.0, "reason": "berjalan" if open_ else "hari ke-40", "open": open_}


def _texts(events):
    return {k: text for k, text, _ in events}


def _state(signals=(), zones=()):
    return {"ready": True, "signals": list(signals), "zones": list(zones)}


def _service(sf, state):
    svc = CycleService(sf, client=None, notifier=FakeNotifier())
    svc.state = lambda now: state
    return svc


def test_alert_texts():
    ev = _texts(alert_events(_state([_long(open_=True)])))
    text = ev[f"long:{T}"]
    assert "LONG" in text and "50,000" in text and "46,000" in text and "8.0%" in text
    assert "bukan saran investasi" in text


def test_alert_exit_only_when_closed():
    assert not any(k.startswith("exit:") for k, _, _ in alert_events(_state([_long(open_=True)])))
    ev = _texts(alert_events(_state([_long()])))
    assert f"exit:long:{T}" in ev and "+2.00R" in ev[f"exit:long:{T}"]


def test_zone_alert():
    ev = _texts(alert_events(_state(zones=[{"kind": "hari ke-40", "start": T, "end": None}])))
    assert any(k == f"zone:hari ke-40:{T}" for k in ev) and "zona waspada" in ev[f"zone:hari ke-40:{T}"]


async def test_alerts_first_run_marks_without_sending(sf):
    svc = _service(sf, _state([_long()]))
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    assert await svc.check_alerts(T) == 0
    assert svc.notifier.sent == []
    with sf() as s:
        assert set(get_state(s, "cycle_alerts_sent")) == {f"long:{T}", f"exit:long:{T}"}


async def test_alerts_off_marks_without_sending(sf):
    svc = _service(sf, _state([_long()]))
    await svc.check_alerts(T)                       # first run: baseline
    svc.state = lambda now: _state([_long(), _long(T + 50 * D, open_=True)])
    assert await svc.check_alerts(T) == 0           # switch is off (default)
    assert svc.notifier.sent == []
    with sf() as s:
        assert f"long:{T + 50 * D}" in get_state(s, "cycle_alerts_sent")


async def test_alerts_send_new_once(sf):
    svc = _service(sf, _state([_long()]))
    await svc.check_alerts(T)
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    svc.state = lambda now: _state([_long(), _long(T + 50 * D, open_=True)])
    assert await svc.check_alerts(T) == 1
    assert len(svc.notifier.sent) == 1 and "LONG" in svc.notifier.sent[0]
    assert await svc.check_alerts(T) == 0


async def test_alerts_skip_when_not_ready_or_no_notifier(sf):
    svc = _service(sf, {"ready": False, "signals": [], "zones": []})
    assert await svc.check_alerts(T) == 0
    bare = CycleService(sf, client=None)
    bare.state = lambda now: _state([_long()])
    assert await bare.check_alerts(T) == 0


async def test_many_events_never_resent(sf):
    many = [_long(T + k * 60 * D) for k in range(400)]   # 800 events, more than any storage cap
    svc = _service(sf, _state(many))
    await svc.check_alerts(T)
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    assert await svc.check_alerts(T) == 0


async def test_failed_sends_are_retried_and_only_those(sf):
    """L1: one Telegram outage used to lose entry, exit and zone alerts for good."""
    svc = _service(sf, _state([_long()]))
    await svc.check_alerts(T)
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    new = _long(T + 50 * D, open_=True)
    svc.state = lambda now: _state([_long(), new], [{"kind": "hari ke-40", "start": T + 50 * D, "end": None}])
    svc.notifier.ok = False
    assert await svc.check_alerts(T + 50 * D) == 0 and len(svc.notifier.sent) == 2
    with sf() as s:
        assert f"long:{T + 50 * D}" not in get_state(s, "cycle_alerts_sent")
    svc.notifier.ok = True
    assert await svc.check_alerts(T + 50 * D) == 2
    assert await svc.check_alerts(T + 50 * D) == 0 and len(svc.notifier.sent) == 4


async def test_one_failure_does_not_resend_the_others(sf):
    svc = _service(sf, _state([]))
    await svc.check_alerts(T)
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    svc.state = lambda now: _state([_long(open_=True)], [{"kind": "hari ke-40", "start": T, "end": None}])
    real = svc.notifier.send

    async def only_signals(text):
        await real(text)
        return "zona" not in text
    svc.notifier.send = only_signals
    assert await svc.check_alerts(T) == 1
    svc.notifier.send = real
    assert await svc.check_alerts(T) == 1 and "zona" in svc.notifier.sent[-1]


class DayClient:
    """Binance answering with one running daily candle."""
    def __init__(self, time, low, high):
        self.candle = Candle(time, 50000.0, high, low, 51000.0, 1.0)

    async def fetch(self, interval, start=None, limit=1000):
        return [self.candle]


@pytest.mark.parametrize("low, sent", [(45900.0, 1), (46100.0, 0)])
async def test_stop_touched_today_is_sent_now_and_once(sf, low, sent):
    svc = _service(sf, {**_state([_long(open_=True)]), "data": {"last": {"1d": T + D}}})
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    svc.client = DayClient(T + 2 * D, low, 51000.0)
    now = T + 2 * D + 3600
    await svc.check_alerts(now)                       # first run: marks what is there
    with sf() as s:
        set_state(s, "cycle_alerts_sent", [f"long:{T}"])
    assert await svc.check_alerts(now) == sent
    if not sent:
        return
    text = svc.notifier.sent[-1]
    assert "LONG selesai: \u22121.00R" in text and "kena stop" in text and "46,000" in text
    closed = {**_long(open_=True), "open": False, "exit_ts": T + 2 * D, "exit": 46000.0, "r": -1.0, "reason": "stop"}
    svc.state = lambda n: _state([closed])            # the candle closed: the same exit, already sent
    assert await svc.check_alerts(T + 3 * D + 60) == 0


async def test_stop_touched_while_the_switch_was_off_is_not_sent_later(sf):
    svc = _service(sf, {**_state([_long(open_=True)]), "data": {"last": {"1d": T + D}}})
    svc.client = DayClient(T + 2 * D, 45000.0, 51000.0)
    now = T + 2 * D + 3600
    await svc.check_alerts(now)
    assert await svc.check_alerts(now + 300) == 0          # still off
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    assert await svc.check_alerts(now + 600) == 0 and svc.notifier.sent == []


async def test_one_binance_call_for_callers_at_the_same_time(sf):
    svc = _service(sf, None)
    svc.client = DayClient(T, 1.0, 2.0)
    real, calls = svc.client.fetch, []

    async def slow(*a, **k):
        calls.append(a)
        await asyncio.sleep(0.01)
        return await real(*a, **k)
    svc.client.fetch = slow
    out = await svc.live_page("1d", T + 60)
    assert len(calls) == 1 and out["day"]["time"] == T


async def test_live_stop_waits_for_missing_days_and_skips_the_entry_day(sf):
    sig = _long(open_=True)
    svc = _service(sf, None)
    svc.client = DayClient(T + 5 * D, 1.0, 51000.0)
    state = {**_state([sig]), "data": {"last": {"1d": T + D}}}
    assert (await svc._with_live_stops(state, T + 5 * D + 60))[0]["open"]      # days 2-4 not stored yet
    assert not hit_stop(sig, Candle(T, 1.0, 1.0, 1.0, 1.0, 1.0))               # the entry candle itself
    short = {**sig, "side": "short", "sl": 52000.0}
    assert hit_stop(short, Candle(T + D, 1.0, 52000.0, 1.0, 1.0, 1.0)) and not hit_stop(short, Candle(T + D, 1.0, 51999.0, 1.0, 1.0, 1.0))


def test_event_time_is_when_it_happened():
    ev = {k: ts for k, _, ts in alert_events(_state([_long()], [{"kind": "hari ke-40", "start": T, "end": None}]))}
    assert ev[f"long:{T}"] == T and ev[f"exit:long:{T}"] == T + 37 * D and ev[f"zone:hari ke-40:{T}"] == T


async def test_old_new_events_marked_not_sent(sf):
    svc = _service(sf, _state([_long()]))
    await svc.check_alerts(T)                                  # baseline
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
    now = T + 200 * D
    old = dict(_long(T - 300 * D), side="short")              # appears only after a rule change
    svc.state = lambda now: _state([_long(), old, _long(now - D, open_=True)])
    assert await svc.check_alerts(now) == 1                   # only the recent long is sent
    with sf() as s:
        sent = get_state(s, "cycle_alerts_sent")
    assert f"short:{T - 300 * D}" in sent and f"exit:short:{T - 300 * D}" in sent


def test_alert_max_leverage_and_size():
    from bti.cycle.sizing import liquidation, max_leverage, position_pct
    assert max_leverage(50000, 46000) == 10          # stop 8%: 1/(0.08+0.005) = 11.7, capped at 10
    assert max_leverage(47625, 40833) == 6           # stop 14.3%: 1/0.148 = 6.7
    assert max_leverage(100, 104) == 10 and max_leverage(100, 130) == 3   # short side too: 1/0.305
    wide = dict(_long(), sl=40833.0, entry=47625.0)
    text = _texts(alert_events(_state([wide])))[f"long:{T}"]
    assert "Leverage maks: 6x" in text and "Ukuran posisi: 14% saldo (rugi 2% saldo" in text   # same default as the page
    own = _texts(alert_events(_state([wide]), sizing={"long": 1.0}))[f"long:{T}"]
    assert "Ukuran posisi: 7% saldo (rugi 1% saldo" in own
    assert position_pct(50000, 46000, 100) == 1000      # never more than the highest leverage (10x)
    assert liquidation("long", 100, 10) == pytest.approx(90.5) and liquidation("short", 100, 10) == pytest.approx(109.5)
