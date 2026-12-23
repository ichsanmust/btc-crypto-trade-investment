"""Open BUYs, sell targets and their Telegram alerts."""
import asyncio

import pytest

from bti.settings_store import save_settings
from bti.spot import store
from bti.spot.alerts import SpotAlerts
from bti.spot.lots import DEFAULT_SELL_FEE, open_buys, sell_fee_rate
from tests.test_spot_api import ORIGIN, c, client, post  # noqa: F401  (fixtures)
from tests.test_spot_calc import buy, sell
from tests.test_web import sf  # noqa: F401  (fixture)

A = buy(1, 0.01, 10_000_000, 20_000, id=1)
B = buy(2, 0.02, 18_000_000, 0, id=2)
for t in (A, B):
    t.price_idr = 1e9


def test_fee_rate_from_last_sell_or_default():
    assert sell_fee_rate([A]) == DEFAULT_SELL_FEE
    assert sell_fee_rate([A, sell(3, 0.001, 990_000, 10_000), sell(4, 0.001, 980_000, 20_000)]) == 0.02


def test_open_buys_breakeven_and_net_profit():
    rows = [A, B, sell(3, 0.015, 14_700_000, 300_000, id=3, pair="2")]     # fee 2%, 0.005 of BUY 2 left
    d = open_buys(rows, 1_000_000_000)
    assert [x["id"] for x in d["lots"]] == [2, 1] and d["sell_fee_pct"] == 2.0 and d["unpaired_sells"] == 0
    lot = d["lots"][0]
    assert lot["left"] == 0.005 and lot["cost_idr"] == 4_500_000
    assert lot["pnl_idr"] == 400_000 and lot["pnl_pct"] == 8.89                # 5,000,000 x 0.98 - 4,500,000
    be = lot["breakeven_idr"]
    assert 0.005 * be * 0.98 == pytest.approx(4_500_000)
    assert open_buys(rows, None)["lots"][0]["pnl_idr"] is None                 # no live price: still listed


def test_sold_out_buys_disappear_and_unpaired_sells_are_counted():
    d = open_buys([A, B, sell(3, 0.01, 9_000_000, 1, id=3, pair="1"), sell(4, 0.001, 900_000, 1, id=4)], None)
    assert [x["id"] for x in d["lots"]] == [2] and d["unpaired_sells"] == 1


def test_a_sell_larger_than_its_pair_is_counted_as_not_fully_paired():
    d = open_buys([A, B, sell(3, 0.025, 22_500_000, 1, id=3, pair="2")], None)      # 0.005 more than BUY 2
    assert [x["id"] for x in d["lots"]] == [1] and d["unpaired_sells"] == 1
    d = open_buys([A, B, sell(3, 0.0201, 18_000_000, 1, id=3, pair="2")], None)       # 0.5%: rounding dust
    assert d["unpaired_sells"] == 0


class Tg:
    def __init__(self, ok=True):
        self.ok, self.sent, self.hook = ok, [], None

    async def send(self, text):
        self.sent.append(text)
        if self.hook:
            self.hook()
        return self.ok


class Market:
    def __init__(self, price):
        self.price = price

    async def ticker(self, max_age=None):
        return self.price, 16000.0


def rig(sf, price, on=True):  # noqa: F811
    with sf() as s:
        save_settings(s, {"spot_alert_telegram": on})
        row = store.create(s, side="BUY", executed_ts=1, price_idr=1e9, quantity=0.01)
        store.set_target(s, row.id, 1.1e9)
    return SpotAlerts(sf, Market(price), Tg()), row.id


def run(a):
    return asyncio.run(a.check(99))


def test_alert_once_when_target_reached_and_again_for_a_new_target(sf):  # noqa: F811
    a, i = rig(sf, 1.09e9)
    assert run(a) == 0
    a.market.price = 1.1e9
    assert run(a) == 1 and run(a) == 0
    assert f"BUY #{i}" in a.notifier.sent[0] and "bukan saran" in a.notifier.sent[0]
    with sf() as s:
        assert store.get(s, i).target_hit_ts == 99
        store.set_target(s, i, 1.05e9)
        assert store.get(s, i).target_hit_ts is None
    assert run(a) == 1


def test_failed_send_is_retried(sf):  # noqa: F811
    a, _ = rig(sf, 1.2e9)
    a.notifier.ok = False
    assert run(a) == 0
    a.notifier.ok = True
    assert run(a) == 1 and len(a.notifier.sent) == 2


def test_target_changed_while_sending_stays_armed(sf):  # noqa: F811
    a, i = rig(sf, 1.2e9)

    def change():
        with sf() as s:
            store.set_target(s, i, 1.3e9)
    a.notifier.hook = change
    run(a)
    with sf() as s:
        assert store.get(s, i).target_hit_ts is None


def test_no_alert_when_off_without_price_or_sold(sf):  # noqa: F811
    a, i = rig(sf, 1.2e9, on=False)
    assert run(a) == 0
    with sf() as s:
        save_settings(s, {"spot_alert_telegram": True})
    a.market.price = None
    assert run(a) == 0
    a.market.price = 1.2e9
    with sf() as s:
        store.create(s, side="SELL", executed_ts=2, price_idr=1.2e9, quantity=0.01, pair_buy_ids=[i])
    assert run(a) == 0 and a.notifier.sent == []


def test_target_api(c):  # noqa: F811
    b = post(c, quantity=0.01).json()
    url = f"/api/spot/transactions/{b['id']}/target"
    put = lambda **kw: c.put(url, json=kw, headers=ORIGIN)  # noqa: E731
    assert put(target_idr=2e9).json()["target_idr"] == 2e9
    r = put(target_pct=10).json()["target_idr"]
    lot = c.get("/api/spot/lots").json()["lots"][0]
    assert lot["target_idr"] == r and lot["target_pnl_pct"] == 10.0
    assert put().json()["target_idr"] is None
    assert put(target_idr=-1).status_code == 422 and put(target_pct=0).status_code == 422
    assert c.put("/api/spot/transactions/99/target", json={}, headers=ORIGIN).status_code == 404
    assert c.put(url, json={}).status_code == 403
    s = post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", quantity=0.01, pair_buy_ids=[b["id"]]).json()
    assert put(target_pct=5).status_code == 422
    assert c.put(f"/api/spot/transactions/{s['id']}/target", json={"target_idr": 1}, headers=ORIGIN).status_code == 422
    assert c.get("/api/spot/lots").json()["lots"] == []


def test_lots_needs_login(client):  # noqa: F811
    assert client.get("/api/spot/lots").status_code == 401
