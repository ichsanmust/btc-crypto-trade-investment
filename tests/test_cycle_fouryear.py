"""4-year lows entered on the Setting page: validation, phase, reminder."""
import asyncio
import pytest

from bti.cycle.alerts import alert_events
from bti.cycle.detect import FOUR_YEAR_LOWS, add_months, utc_ts, phase_at
from bti.cycle.fouryear import LowerLow, candidate, day_str, merged, new_low
from bti.cycle.service import SENT_KEY, CycleService
from bti.cycle.store import upsert
from bti.market.types import Candle
from bti.settings_store import save_settings, set_state
from tests.test_cycle_alerts import FakeNotifier
from tests.test_cycle_api import FakeClient, _client, _login
from tests.test_web import ORIGIN, sf  # noqa: F401  (sf is a fixture)

D = 86400
START, LAST = utc_ts("2026-06-01"), utc_ts("2026-12-22")
LOW = utc_ts("2026-12-05")
DAILY = [Candle(t, 100.0, 101.0, 40.0 if t == LOW else 90.0, 100.0, 1.0) for t in range(START, LAST + D, D)]


def test_new_low_takes_the_price_from_the_candle_and_validates():
    assert new_low(DAILY, None, "2026-12-05") == [["2026-12-05", 40.0]]
    with pytest.raises(ValueError, match="2026-08-21"):
        new_low(DAILY, None, "2026-08-20")
    with pytest.raises(LowerLow, match="40 pada 2026-12-05"):
        new_low(DAILY, None, "2026-08-21")                            # not the lowest day: needs a confirmation
    assert new_low(DAILY, None, "2026-08-21", confirmed=True) == [["2026-08-21", 90.0]]
    with pytest.raises(ValueError, match="belum ada candle"):
        new_low(DAILY, None, "2026-12-23")
    with pytest.raises(ValueError, match="2030-09-05"):
        new_low(DAILY, [["2026-12-05", 40.0]], "2026-12-10")      # a second low in the same window


def test_phase_with_the_new_low():
    known = merged([["2026-12-05", 40.0]])
    assert phase_at(LOW - 1, known) == "bear" and phase_at(LOW, known) == "bull"
    assert phase_at(utc_ts("2027-03-01"), known) == "bull" and phase_at(utc_ts("2027-03-01")) is None
    assert merged(None) == FOUR_YEAR_LOWS


def test_months_from_a_low_on_the_31st():
    assert day_str(add_months(utc_ts("2026-12-31"), 45)) == "2030-09-30"
    assert day_str(add_months(utc_ts("2027-01-31"), 49)) == "2031-02-28"


def test_candidate():
    assert candidate(DAILY, utc_ts("2026-08-21")) == {"date": "2026-12-05", "ts": LOW, "low": 40.0}
    assert candidate(DAILY, LAST + D) is None


def test_reminder_30_and_7_days_before_the_end():
    end = utc_ts("2027-02-21")
    st = {"windows": {"four_year": {"start": 0, "end": end}}, "four_year_candidate": candidate(DAILY, START)}
    keys = lambda now: [k for k, _, _ in alert_events(st, now)]  # noqa: E731
    assert keys(end - 31 * D) == [] and keys(end - 30 * D) == [f"four_year:{end}:30"]
    assert keys(end - 7 * D) == [f"four_year:{end}:7"] and keys(end) == []
    _, text, ts = alert_events(st, end - 20 * D)[0]
    assert "tinggal 20 hari" in text and "Setting" in text and ts == end - 20 * D


def test_reminder_is_sent_once(sf):  # noqa: F811
    end = utc_ts("2027-02-21")
    svc = CycleService(sf, client=None, notifier=FakeNotifier())
    svc.state = lambda now: {"ready": True, "windows": {"four_year": {"start": 0, "end": end}}}
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
        set_state(s, SENT_KEY, [])
    assert [asyncio.run(svc.check_alerts(end - d * D)) for d in (31, 25, 24, 6, 5)] == [0, 1, 0, 1, 0]


def test_api_add_and_remove(sf):  # noqa: F811
    with sf() as s:
        upsert(s, "1d", DAILY)
    c = _client(sf, CycleService(sf, FakeClient()))
    assert c.get("/api/cycle/four-year").status_code == 401
    _login(c)
    d = c.get("/api/cycle/four-year").json()
    assert len(d["lows"]) == 3 and not any(x["custom"] for x in d["lows"]) and d["candidate"]["date"] == "2026-12-05"
    url = "/api/cycle/four-year"
    assert c.post(url, json={"date": "2026-12-05"}).status_code == 403
    assert c.post(url, json={"date": "x"}, headers=ORIGIN).status_code == 422
    r = c.post(url, json={"date": "2026-01-05"}, headers=ORIGIN)
    assert r.status_code == 422 and "awal jendela" in r.json()["detail"]
    r = c.post(url, json={"date": "2026-12-06"}, headers=ORIGIN)
    assert r.status_code == 409 and "lebih rendah" in r.json()["detail"] and len(c.get(url).json()["lows"]) == 3
    d = c.post(url, json={"date": "2026-12-05"}, headers=ORIGIN).json()
    assert d["lows"][-1]["custom"] and d["lows"][-1]["low"] == 40.0
    assert c.get("/api/cycle/state").json()["four_year"][-1]["date"] == "2026-12-05"     # cached state follows
    assert c.delete(url + "/2022-11-21", headers=ORIGIN).status_code == 404               # built in
    assert len(c.delete(url + "/2026-12-05", headers=ORIGIN).json()["lows"]) == 3


def test_failed_reminder_is_tried_again(sf):  # noqa: F811
    end = utc_ts("2027-02-21")

    svc = CycleService(sf, client=None, notifier=FakeNotifier())
    svc.notifier.ok = False
    svc.state = lambda now: {"ready": True, "windows": {"four_year": {"start": 0, "end": end}}}
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True})
        set_state(s, SENT_KEY, [])
    check = lambda: asyncio.run(svc.check_alerts(end - 7 * D))  # noqa: E731
    assert check() == 0 and check() == 0
    svc.notifier.ok = True
    assert check() == 1 and check() == 0 and len(svc.notifier.sent) == 3
