"""DCA plan: money left, filled levels and their Telegram alerts."""
import pytest

from bti.settings_store import save_settings
from bti.spot import plan, store
from bti.spot.alerts import SpotAlerts
from tests.test_spot_api import ORIGIN, T0, c, client, post  # noqa: F401  (fixtures)
from tests.test_spot_lots import Market, Tg, run
from tests.test_web import sf  # noqa: F401  (fixture)


def send(c, method, path, **body):  # noqa: F811
    return c.request(method, f"/api/spot/plan{path}", json=body, headers=ORIGIN)


def test_money_left_counts_from_the_start_date_in_wib(c):  # noqa: F811
    post(c, quantity=0.01, fee_idr=20_000, executed_at="2025-12-31T16:59:59Z")          # one second before 1 Jan WIB
    post(c, quantity=0.01, fee_idr=20_000, executed_at="2025-12-31T17:00:00Z")
    post(c, side="SELL", quantity=0.005, fee_idr=10_000, executed_at="2026-01-02T00:00:00Z")
    d = send(c, "PUT", "", total_idr=50_000_000, start_date="2026-01-01").json()
    assert d["plan"]["start_ts"] == T0 - 7 * 3600
    assert d["spent_idr"] == 10_020_000 and d["received_idr"] == 4_990_000 and d["left_idr"] == 44_970_000


def test_levels_filled_by_a_buy_and_shortfall(c):  # noqa: F811
    send(c, "PUT", "", total_idr=20_000_000, start_date="2026-01-01")
    send(c, "POST", "/levels", price_idr=1e9, amount_idr=10_000_000)
    d = send(c, "POST", "/levels", price_idr=1.5e9, amount_idr=15_000_000).json()
    hi, lo = d["levels"]
    assert hi["price_idr"] == 1.5e9 and d["open_need_idr"] == 25_000_000 and d["short_idr"] == 5_000_000
    b = post(c, quantity=0.01, executed_at="2026-01-02T00:00:00Z", plan_level_id=lo["id"]).json()
    assert b["plan_level_id"] == lo["id"]
    d = c.get("/api/spot/plan").json()
    assert d["levels"][1]["buys"] == [b["id"]] and d["levels"][1]["filled_idr"] == 10_000_000
    assert d["left_idr"] == 10_000_000 and d["open_need_idr"] == 15_000_000 and d["short_idr"] == 5_000_000
    url = f"/api/spot/transactions/{b['id']}"
    put = lambda **kw: c.put(url, json=kw, headers=ORIGIN).json()  # noqa: E731
    assert put(notes="x")["plan_level_id"] == lo["id"] and put(plan_level_id=0)["plan_level_id"] is None
    assert put(plan_level_id=lo["id"])["plan_level_id"] == lo["id"]
    assert put(plan_level_id=999)["detail"] == "Level rencana tidak ditemukan."
    d = send(c, "DELETE", f"/levels/{lo['id']}").json()
    assert len(d["levels"]) == 1 and c.get("/api/spot/transactions").json()[0]["plan_level_id"] is None


def test_validation_and_auth(c, client):  # noqa: F811
    assert send(c, "PUT", "", total_idr=0, start_date="2026-01-01").status_code == 422
    assert send(c, "PUT", "", total_idr=1, start_date="besok").status_code == 422
    assert send(c, "POST", "/levels", price_idr=-1, amount_idr=1).status_code == 422
    assert send(c, "PUT", "/levels/9", price_idr=1, amount_idr=1).status_code == 404
    assert send(c, "DELETE", "/levels/9").status_code == 404
    assert c.post("/api/spot/plan/levels", json={"price_idr": 1, "amount_idr": 1}).status_code == 403
    for _ in range(plan.MAX_LEVELS):
        send(c, "POST", "/levels", price_idr=1, amount_idr=1)
    assert send(c, "POST", "/levels", price_idr=1, amount_idr=1).status_code == 422


def test_plan_needs_login(client):  # noqa: F811
    assert client.get("/api/spot/plan").status_code == 401


def test_level_alert_once_and_not_when_filled(sf):  # noqa: F811
    with sf() as s:
        save_settings(s, {"spot_alert_telegram": True})
        lv = plan.save_level(s, 1e9, 5_000_000).id
    a = SpotAlerts(sf, Market(1.01e9), Tg())
    assert run(a) == 0
    a.market.price = 1e9
    assert run(a) == 1 and run(a) == 0 and "1,000,000,000" in a.notifier.sent[0]
    with sf() as s:
        assert plan.save_level(s, 1e9, 6_000_000, lv).hit_ts == 99      # same price: stays sent
        assert plan.save_level(s, 1.1e9, 6_000_000, lv).hit_ts is None  # new price: armed again
        store.create(s, side="BUY", executed_ts=1, price_idr=1e9, quantity=0.01, plan_level_id=lv)
    assert run(a) == 0


def test_no_plan_yet():
    v = plan.plan_view(None, [], [], None)
    assert v["left_idr"] is None and v["short_idr"] is None and v["levels"] == []


def test_negative_left_is_shown():
    v = plan.plan_view({"total_idr": 5.0, "start_ts": 0}, [], [], None)
    assert v["left_idr"] == 5.0
    from tests.test_spot_calc import buy
    assert plan.plan_view({"total_idr": 5.0, "start_ts": 0}, [], [buy(1, 1, 9.0)], None)["left_idr"] == pytest.approx(-4)


def test_partly_filled_level_still_needs_the_rest(c):  # noqa: F811
    send(c, "PUT", "", total_idr=20_000_000, start_date="2026-01-01")
    lv = send(c, "POST", "/levels", price_idr=1e9, amount_idr=10_000_000).json()["levels"][0]["id"]
    post(c, quantity=0.001, executed_at="2026-01-02T00:00:00Z", plan_level_id=lv)
    x = c.get("/api/spot/plan").json()
    assert x["levels"][0]["filled"] is False and x["levels"][0]["rest_idr"] == 9_000_000 == x["open_need_idr"]
    post(c, quantity=0.0089, executed_at="2026-01-03T00:00:00Z", plan_level_id=lv)      # 99% together: rounding
    x = c.get("/api/spot/plan").json()
    assert x["levels"][0]["filled"] is True and x["open_need_idr"] == 0


def test_partly_filled_level_still_alerts(sf):  # noqa: F811
    with sf() as s:
        save_settings(s, {"spot_alert_telegram": True})
        lv = plan.save_level(s, 1e9, 5_000_000).id
        store.create(s, side="BUY", executed_ts=1, price_idr=1e9, quantity=0.001, plan_level_id=lv)
    a = SpotAlerts(sf, Market(1e9), Tg())
    assert run(a) == 1 and "Rp 4,000,000 (sisa dari Rp 5,000,000)" in a.notifier.sent[0] and run(a) == 0
