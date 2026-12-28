import httpx
import pytest
from fastapi.testclient import TestClient

from bti.config import Env
from bti.events import EventHub
from bti.spot.indodax import Indodax
from bti.web.app import create_app
from tests.test_web import ORIGIN, SECRETS, login, sf  # noqa: F401  (sf is a fixture)

SUMMARIES = {"tickers": {"btc_idr": {"last": "1800000000"}, "usdt_idr": {"last": "18000"}}}
T0 = 1767225600  # 2026-01-01T00:00:00Z


def market_handler(req):
    if req.url.path == "/api/summaries":
        return httpx.Response(200, json=SUMMARIES)
    sym = req.url.params["symbol"]
    if sym == "BTCUSDT":
        return httpx.Response(200, json=[])
    return httpx.Response(200, json=[
        {"Time": T0, "Open": 1.0e9, "High": 1.9e9, "Low": 0.9e9, "Close": 1.8e9, "Volume": 2},
    ])


@pytest.fixture
def client(sf):  # noqa: F811
    http = httpx.AsyncClient(transport=httpx.MockTransport(market_handler))
    app = create_app(sf, EventHub(), Env(_env_file=None, **SECRETS), spot_market=Indodax(http=http))
    return TestClient(app, base_url="http://testserver", follow_redirects=False)


@pytest.fixture
def c(client):
    login(client)
    return client


def post(c, **kw):
    body = {"side": "BUY", "executed_at": "2026-01-01T00:00:00Z", "price_idr": 1_000_000_000}
    body.update(kw)
    return c.post("/api/spot/transactions", json=body, headers=ORIGIN)


def ledger(c):
    """BUY 0.01 @1e9, BUY 0.01 @2e9, SELL 0.01 @2e9 (fee 20000)."""
    a = post(c, total_idr=10_000_000).json()
    b = post(c, executed_at="2026-01-02T00:00:00Z", price_idr=2_000_000_000, quantity=0.01).json()
    s = post(c, side="SELL", executed_at="2026-01-03T00:00:00Z", price_idr=2_000_000_000, quantity=0.01,
             fee_idr=20_000).json()
    return a, b, s


GETS = ["/api/spot/transactions", "/api/spot/summary", "/api/spot/chart", "/api/spot/transactions/export.csv"]


def test_endpoints_need_login(client):
    for path in GETS:
        assert client.get(path).status_code == 401
    assert client.post("/api/spot/transactions", json={}, headers=ORIGIN).status_code == 401
    assert client.put("/api/spot/transactions/1", json={}, headers=ORIGIN).status_code == 401
    assert client.delete("/api/spot/transactions/1", headers=ORIGIN).status_code == 401


def test_mutations_need_origin(c):
    body = {"executed_at": "2026-01-01T00:00:00Z", "price_idr": 1, "quantity": 1}
    bad = {"Origin": "http://evil.example"}
    for h in ({}, bad):
        assert c.post("/api/spot/transactions", json=body, headers=h).status_code == 403
        assert c.put("/api/spot/transactions/1", json={}, headers=h).status_code == 403
        assert c.delete("/api/spot/transactions/1", headers=h).status_code == 403


def test_create_derives_quantity_or_total(c):
    r = post(c, total_idr=10_000_000)
    assert r.status_code == 201
    tx = r.json()
    assert tx["quantity"] == 0.01 and tx["total_idr"] == 10_000_000 and tx["executed_ts"] == T0
    assert tx["exchange"] == "INDODAX" and tx["fee_idr"] == 0 and tx["created_ts"] == tx["updated_ts"]
    tx = post(c, quantity=0.5, price_idr=1_000_000, exchange=" indodax ", notes="  hi ").json()
    assert tx["total_idr"] == 500_000 and tx["notes"] == "hi" and tx["exchange"] == "INDODAX"


def test_amounts_follow_the_indodax_receipt(c):
    """Example numbers in the shape of an Indodax receipt (fix 2026-12-23): the BUY fee comes out of the BTC,
    the SELL fee out of the rupiah."""
    b = post(c, price_idr=800_000_000, total_idr=998_000, fee_idr=2_000).json()    # order filled 1,000,000
    assert b["quantity"] == 0.0012475
    b2 = post(c, price_idr=800_000_000, quantity=0.0012475, fee_idr=2_000, allow_duplicate=True).json()
    assert b2["total_idr"] == 998_000
    s = post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", price_idr=900_000_000, quantity=0.0012,
             fee_idr=4_000).json()
    assert s["total_idr"] == 1_076_000
    d = c.get("/api/spot/summary").json()
    assert d["invested_idr"] == 2_000_000 and d["total_sold_idr"] == 1_076_000


def test_edit_keeps_quantity_and_follows_side_rule(c):
    b = post(c, quantity=0.02, fee_idr=20_000).json()
    assert b["total_idr"] == 20_000_000
    s = post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", quantity=0.01, fee_idr=30_000).json()
    assert s["total_idr"] == 9_970_000
    assert c.get("/api/spot/summary").json()["realized_pnl_idr"] == -40_000   # half the BUY fee + the SELL fee, once
    put = lambda tx, **kw: c.put(f"/api/spot/transactions/{tx['id']}", json=kw, headers=ORIGIN).json()  # noqa: E731
    r = put(b, fee_idr=50_000)
    assert r["total_idr"] == 20_000_000 and r["quantity"] == 0.02     # BUY fee is not in the nominal
    r = put(s, fee_idr=50_000)
    assert r["total_idr"] == 9_950_000 and r["quantity"] == 0.01
    r = put(s, price_idr=1_000_000_000, fee_idr=50_000, notes="x")
    assert r["total_idr"] == 9_950_000 and r["quantity"] == 0.01      # saving the form again changes nothing
    r = put(s, total_idr=4_950_000)
    assert r["quantity"] == 0.005
    r = put(s, side="BUY")
    assert r["quantity"] == 0.005 and r["total_idr"] == 5_000_000
    r = post(c, side="SELL", executed_at="2026-01-03T00:00:00Z", quantity=0.00001, fee_idr=20_000)
    assert r.status_code == 422 and "fee" in r.json()["detail"]


def test_naive_datetime_is_utc(c):
    assert post(c, quantity=1, executed_at="2026-01-01T00:00:00").json()["executed_ts"] == T0
    assert post(c, quantity=1, executed_at="2026-01-01T07:00:00+07:00", allow_duplicate=True).json()["executed_ts"] == T0


def test_create_needs_quantity_or_total(c):
    r = post(c)
    assert r.status_code == 422 and "Isi salah satu" in r.json()["detail"]


def test_sell_over_balance_rejected_on_create(c):
    post(c, quantity=0.01)
    r = post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", quantity=0.02)
    assert r.status_code == 422 and "melebihi saldo" in r.json()["detail"]
    assert len(c.get("/api/spot/transactions").json()) == 1
    # a SELL before any BUY is also over the balance
    r = post(c, side="SELL", executed_at="2025-12-01T00:00:00Z", quantity=0.001)
    assert r.status_code == 422


def test_sell_over_balance_rejected_on_edit(c):
    buy = post(c, quantity=0.01).json()
    sell = post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", quantity=0.01).json()
    r = c.put(f"/api/spot/transactions/{sell['id']}", json={"quantity": 0.02}, headers=ORIGIN)
    assert r.status_code == 422 and "melebihi saldo" in r.json()["detail"]
    r = c.put(f"/api/spot/transactions/{sell['id']}", json={"executed_at": "2025-12-31T00:00:00Z"}, headers=ORIGIN)
    assert r.status_code == 422
    r = c.put(f"/api/spot/transactions/{buy['id']}", json={"quantity": 0.005}, headers=ORIGIN)
    assert r.status_code == 422
    assert c.get("/api/spot/transactions").json()[0]["quantity"] == 0.01


def test_sell_over_balance_rejected_on_delete(c):
    buy = post(c, quantity=0.01).json()
    post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", quantity=0.01)
    r = c.delete(f"/api/spot/transactions/{buy['id']}", headers=ORIGIN)
    assert r.status_code == 422 and "melebihi saldo" in r.json()["detail"]
    assert len(c.get("/api/spot/transactions").json()) == 2


def test_update_rules_and_delete(c):
    tx = post(c, quantity=0.01, price_idr=1_000_000_000).json()
    url = f"/api/spot/transactions/{tx['id']}"
    r = c.put(url, json={"total_idr": 20_000_000}, headers=ORIGIN).json()
    assert r["quantity"] == 0.02 and r["total_idr"] == 20_000_000
    r = c.put(url, json={"price_idr": 500_000_000}, headers=ORIGIN).json()
    assert r["quantity"] == 0.02 and r["total_idr"] == 10_000_000
    r = c.put(url, json={"notes": "x", "fee_idr": 5}, headers=ORIGIN).json()
    assert r["notes"] == "x" and r["fee_idr"] == 5 and r["total_idr"] == 10_000_000
    assert c.put("/api/spot/transactions/999", json={"notes": "x"}, headers=ORIGIN).json()["detail"] == "Transaksi tidak ditemukan."
    assert c.delete(url, headers=ORIGIN).json() == {"ok": True, "deleted_id": tx["id"]}
    assert c.delete(url, headers=ORIGIN).status_code == 404


def test_list_order_and_side_filter(c):
    a, b, s = ledger(c)
    ids = [t["id"] for t in c.get("/api/spot/transactions").json()]
    assert ids == [s["id"], b["id"], a["id"]]
    sells = c.get("/api/spot/transactions?side=SELL").json()
    assert [t["id"] for t in sells] == [s["id"]]
    assert c.get("/api/spot/transactions?side=BUY").json()[0]["id"] == b["id"]
    assert c.get("/api/spot/transactions?side=X").status_code == 422


def test_summary_numbers(c):
    ledger(c)
    d = c.get("/api/spot/summary").json()
    assert d["held_qty"] == 0.01 and d["cost_basis_idr"] == 15_000_000
    assert d["avg_buy_idr"] == 1_500_000_000 and d["avg_buy_usdt"] == round(1_500_000_000 / 18000, 4)
    assert d["live_idr"] == 1_800_000_000 and d["current_value_idr"] == 18_000_000
    assert d["floating_pnl_idr"] == 3_000_000
    assert d["realized_pnl_idr"] == 4_980_000
    assert d["total_pnl_idr"] == d["floating_pnl_idr"] + d["realized_pnl_idr"] == 7_980_000
    assert d["buy_count"] == 2 and d["sell_count"] == 1


def test_chart_idr_and_usdt(c):
    a, b, s = ledger(c)
    d = c.get("/api/spot/chart?tf=1D&quote=IDR").json()
    assert d["quote"] == "IDR" and d["live_price"] == 1_800_000_000 and d["avg_buy_price"] == 1_500_000_000
    assert [t["id"] for t in d["transactions"]] == [a["id"], b["id"], s["id"]]
    assert d["candles"][0]["close"] == 1.8e9 and d["usdt_idr"] == 18000
    d = c.get("/api/spot/chart?quote=USDT&days=30").json()
    assert d["avg_buy_price"] == round(1_500_000_000 / 18000, 4)
    assert d["live_price"] == 100000.0
    assert d["candles"][0]["close"] == 100000.0  # derived from BTCIDR / usdt_idr
    assert c.get("/api/spot/chart?days=0").status_code == 422
    assert c.get("/api/spot/chart?quote=EUR").status_code == 422


def test_chart_empty_ledger(c):
    d = c.get("/api/spot/chart").json()
    assert d["avg_buy_price"] is None and d["transactions"] == []


def test_csv_export(c):
    ledger(c)
    r = c.get("/api/spot/transactions/export.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert r.headers["content-disposition"].startswith('attachment; filename="spot_btc_')
    text = r.content.decode("utf-8")
    assert text.startswith("\ufeff")
    lines = text.lstrip("\ufeff").strip().splitlines()
    assert lines[0] == "id,executed_at_wib,side,price_idr,quantity,total_idr,fee_idr,net_idr,exchange,notes,pair_buy_ids,pair_profit_idr"
    assert len(lines) == 4
    sell = lines[1].split(",")  # newest first
    assert sell[1] == "2026-01-03 07:00:00" and sell[2] == "SELL"
    assert sell[7] == "19980000.00"  # money received: nominal is already net of the fee
    buy = lines[3].split(",")
    assert buy[1] == "2026-01-01 07:00:00" and buy[7] == "10000000.00"


def test_spot_page_needs_login(client):
    r = client.get("/spot")
    assert r.status_code == 303 and r.headers["location"] == "/login"
    login(client)
    assert client.get("/spot").status_code == 200


# ---- SELL paired with chosen BUYs ----------------------------------------------------------------
def put(c, tx, **kw):
    return c.put(f"/api/spot/transactions/{tx['id']}", json=kw, headers=ORIGIN)


def test_pair_is_optional_and_set_or_cleared_by_edit(c):
    a, b, s = ledger(c)
    assert s["pair"] is None and s["pair_buy_ids"] == []
    assert c.get("/api/spot/summary").json()["pair_profit_idr"] is None
    r = put(c, s, pair_buy_ids=[a["id"], a["id"]]).json()
    assert r["pair_buy_ids"] == [a["id"]] and r["pair"]["profit_idr"] == 9_980_000
    d = c.get("/api/spot/summary").json()
    assert d["pair_profit_idr"] == 9_980_000 and d["pair_count"] == d["pair_win_count"] == 1
    assert d["realized_pnl_idr"] == 4_980_000 and d["total_pnl_idr"] == 7_980_000   # unchanged by the pair
    assert put(c, s, notes="x").json()["pair_buy_ids"] == [a["id"]]                  # not sent: kept
    assert c.get("/api/spot/transactions?side=SELL").json()[0]["pair"]["profit_idr"] == 9_980_000
    left = {t["id"]: t["pair_left"] for t in c.get("/api/spot/transactions?side=BUY").json()}
    assert left == {a["id"]: 0, b["id"]: 0.01}
    assert c.get("/api/spot/chart").json()["transactions"][2]["pair"]["profit_idr"] == 9_980_000
    csv_sell = c.get("/api/spot/transactions/export.csv").text.strip().splitlines()[1]
    assert csv_sell.endswith(f",x,{a['id']},9980000.00")
    assert put(c, s, pair_buy_ids=[]).json()["pair"] is None


def test_pair_on_create_and_dropped_when_sell_becomes_buy(c):
    a = post(c, quantity=0.01).json()
    s = post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", quantity=0.005, pair_buy_ids=[a["id"]]).json()
    assert s["pair"]["buys"] == [{"id": a["id"], "quantity": 0.005}]
    assert put(c, s, side="BUY").json()["pair_buy_ids"] == []
    assert post(c, quantity=0.01, pair_buy_ids=[a["id"]], allow_duplicate=True).json()["pair_buy_ids"] == []


def test_paired_buy_is_protected(c):
    a, b, s = ledger(c)
    put(c, s, pair_buy_ids=[b["id"]])
    r = c.delete(f"/api/spot/transactions/{b['id']}", headers=ORIGIN)
    assert r.status_code == 422 and f"SELL #{s['id']}" in r.json()["detail"]
    r = put(c, b, executed_at="2026-01-04T00:00:00Z")
    assert r.status_code == 422 and "setelah penjualan" in r.json()["detail"]
    assert put(c, s, pair_buy_ids=[]).status_code == 200
    assert c.delete(f"/api/spot/transactions/{b['id']}", headers=ORIGIN).status_code == 200


def test_bad_pairs_rejected(c):
    a, b, s = ledger(c)
    put(c, s, pair_buy_ids=[b["id"]])
    for ids in ([999], [s["id"]], [0], list(range(1, 30))):
        assert put(c, s, pair_buy_ids=ids).status_code == 422, ids
    # a SELL inserted before the paired one may not use up its BUY
    r = post(c, side="SELL", executed_at="2026-01-02T12:00:00Z", quantity=0.01, pair_buy_ids=[b["id"]])
    assert r.status_code == 422 and "habis" in r.json()["detail"]
    assert len(c.get("/api/spot/transactions").json()) == 3


def test_adding_only_a_pair_keeps_the_nominal(c):
    a = post(c, quantity=0.01).json()
    s = post(c, side="SELL", executed_at="2026-01-02T00:00:00Z", price_idr=1_234_567_891, total_idr=5_000_000,
             fee_idr=1_000).json()
    before = c.get("/api/spot/summary").json()["realized_pnl_idr"]
    assert put(c, s, pair_buy_ids=[a["id"]], notes="", exchange="INDODAX").json()["total_idr"] == 5_000_000
    assert c.get("/api/spot/summary").json()["realized_pnl_idr"] == before


# ---- limits, repeats and the light refresh (audit 2026-12-28) -------------------------------------
def test_time_and_number_limits(c):
    for when, why in (("2099-01-01T00:00:00Z", "belum terjadi"), ("1000-01-01T00:00:00Z", "2010")):
        r = post(c, quantity=0.01, executed_at=when)
        assert r.status_code == 422 and why in r.json()["detail"]
    r = post(c, quantity=0.01, price_idr=1e30)
    assert r.status_code == 422 and r.json()["detail"] == "Harga terlalu besar."
    r = c.post("/api/spot/transactions", headers={**ORIGIN, "Content-Type": "application/json"},
               content='{"executed_at": "2026-01-01T00:00:00Z", "price_idr": 1e999, "quantity": 1}')
    assert r.status_code == 422 and "Harga" in r.json()["detail"]
    r = post(c, quantity=20_000_000, price_idr=9e14)      # each fits, the nominal does not
    assert r.status_code == 422 and "terlalu besar" in r.json()["detail"]
    r = post(c, total_idr=9e14, price_idr=0.0001)
    assert r.status_code == 422 and "terlalu besar" in r.json()["detail"]
    assert c.get("/api/spot/transactions").json() == []


def test_same_transaction_needs_a_confirmation(c):
    a = post(c, quantity=0.01).json()
    r = post(c, quantity=0.01)
    assert r.status_code == 409 and f"#{a['id']}" in r.json()["detail"]
    assert post(c, quantity=0.01, allow_duplicate=True).status_code == 201
    assert post(c, quantity=0.01, executed_at="2026-01-01T00:01:00Z").status_code == 201


def test_csv_text_is_not_a_formula(c):
    post(c, quantity=0.01, notes="=1+1")
    assert ",'=1+1," in c.get("/api/spot/transactions/export.csv").text


def test_live_has_everything_the_refresh_needs(c):
    a, b, s = ledger(c)
    d = c.get("/api/spot/live").json()
    assert d["summary"] == c.get("/api/spot/summary").json() and d["lots"] == c.get("/api/spot/lots").json()
    assert d["plan"] == c.get("/api/spot/plan").json()
    assert abs(d["now"] - d["price_at"]) < 60 and d["chart"]["live_price"] == 1.8e9 and len(d["chart"]["candles"]) <= 3
    assert d["rev"] == c.get("/api/spot/chart").json()["rev"]
    put(c, a, pair_buy_ids=[])
    post(c, quantity=0.02)
    assert c.get("/api/spot/live").json()["rev"] != d["rev"]
    assert c.get("/api/spot/live?quote=USDT").json()["chart"]["live_price"] == 100000.0
    assert c.get("/api/spot/price").json()["btc_idr"] == 1.8e9
    c.cookies.clear()
    assert c.get("/api/spot/live").status_code == 401 and c.get("/api/spot/price").status_code == 401


def test_two_sells_at_once_cannot_both_pass_the_balance_check(tmp_path):
    from concurrent.futures import ThreadPoolExecutor

    from bti.db import init_db, make_engine, make_session_factory
    from bti.spot import store
    from bti.spot.calc import LedgerError
    engine = make_engine(f"sqlite:///{tmp_path}/l.db", connect_args={"timeout": 30})
    init_db(engine)
    factory = make_session_factory(engine)
    with factory() as s:
        store.create(s, side="BUY", executed_ts=1, price_idr=1e9, quantity=0.01)

    def sell(k):
        with factory() as s:
            try:
                return store.create(s, side="SELL", executed_ts=2 + k, price_idr=1e9, quantity=0.006).id
            except LedgerError:
                return None
    with ThreadPoolExecutor(8) as pool:
        assert sum(x is not None for x in pool.map(sell, range(8))) == 1
