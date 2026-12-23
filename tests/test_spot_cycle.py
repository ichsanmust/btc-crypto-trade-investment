"""Cycle position on the Spot page: only what was known at that moment."""
import time

from bti.cycle.dayinfo import day_at
from bti.cycle.service import CycleService
from bti.cycle.signals import Replay
from bti.cycle.store import upsert
from bti.market.types import Candle
from tests.test_cycle_api import FakeClient, _client, _daily, _login
from tests.test_spot_api import post
from tests.test_web import sf  # noqa: F401  (fixture)

D = 86400
DAILY = [Candle(i * D, 1.0, 1.0, 1.0, 1.0, 1.0) for i in range(120)]


def test_day_uses_the_dcl_known_then():
    # DCL at day 10 (confirmed on day 15); a new low at day 70 is confirmed only on day 78
    active = [None] * 15 + [(10, 15)] * 63 + [(70, 78)] * 42
    rep = Replay([(10, 15), (70, 78)], [(10, 15), (70, 78)], active)
    assert day_at(DAILY, rep, 15 * D + 5) is None                     # day 15 has not closed yet
    assert day_at(DAILY, rep, 16 * D) == {"day": 6, "dcl_ts": 10 * D, "zone": False}
    assert day_at(DAILY, rep, 49 * D + 100)["zone"] is False          # day 39
    assert day_at(DAILY, rep, 50 * D + 9) == {"day": 40, "dcl_ts": 10 * D, "zone": False}   # day 40 still running
    assert day_at(DAILY, rep, 51 * D)["zone"] is True                 # its candle has closed, as on the Cycle page
    assert day_at(DAILY, rep, 75 * D) == {"day": 65, "dcl_ts": 10 * D, "zone": True}   # the new low is not known
    assert day_at(DAILY, rep, 79 * D) == {"day": 9, "dcl_ts": 70 * D, "zone": False}
    assert day_at(DAILY, rep, 500) is None


def test_api_not_ready_and_ready(sf):  # noqa: F811
    c = _client(sf, None)
    assert c.get("/api/spot/cycle").status_code == 401
    _login(c)
    assert c.get("/api/spot/cycle").json() == {"ready": False}
    c = _client(sf, CycleService(sf, FakeClient()))
    _login(c)
    assert c.get("/api/spot/cycle").json() == {"ready": False}
    n = 300
    start = int(time.time()) // D * D - n * D
    with sf() as s:
        upsert(s, "1d", _daily(n, start))
    b = post(c, quantity=0.01, executed_at="2020-01-01T00:00:00Z").json()
    d = c.get("/api/spot/cycle").json()
    assert d["ready"] and d["tx"] == {str(b["id"]): None} and isinstance(d["zone"], list)
    assert c.get("/api/spot/cycle?at=-1").status_code == 422
    assert c.get("/api/spot/cycle?at=99999999999").status_code == 422
