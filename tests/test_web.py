import time

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from starlette.websockets import WebSocketDisconnect

from bot.auth import COOKIE_NAME, set_password
from bot.config import Env
from bot.db import init_db, make_engine, make_session_factory
from bot.events import EventHub
from bot.price import PriceFeed
from bot.web.app import create_app

PW = "correct-horse-battery"
ORIGIN = {"Origin": "http://testserver"}
TOKEN = "123456789:AAH-SECRET-TOKEN-abcdefghijklmnop"
SECRETS = {"database_url": "mysql+pymysql://u:DBPASS-SECRET@h/db"}


@pytest.fixture
def sf():
    # sync endpoints run in a threadpool, so the shared SQLite connection must allow it
    engine = make_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    init_db(engine)
    f = make_session_factory(engine)
    with f() as s:
        set_password(s, "owner", PW, 0)
    return f


class Rig:
    def __init__(self, sf, price=None):
        self.env = Env(_env_file=None, **SECRETS)
        self.hub = EventHub()
        self.price = price
        self.app = create_app(sf, self.hub, self.env, price=price)
        self.client = TestClient(self.app, base_url="http://testserver", follow_redirects=False)


@pytest.fixture
def rig(sf):
    return Rig(sf)


def login(client):
    r = client.post("/api/login", json={"username": "owner", "password": PW}, headers=ORIGIN)
    assert r.status_code == 200
    return r


def test_env_has_only_four_fields():
    assert set(Env.model_fields) == {"database_url", "app_host", "app_port", "cookie_secure"}
    assert Env(_env_file=None).app_port == 8002


def test_health_public(rig):
    r = rig.client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["db"] is True and body["status"] == "degraded"
    assert {"feed_connected", "last_tick_age_s"} <= set(body)

    def broken():
        raise RuntimeError("db down")

    r = TestClient(create_app(broken, EventHub(), Env(_env_file=None))).get("/api/health")
    assert r.status_code == 503 and r.json()["db"] is False


def test_pages_need_login_and_home_goes_to_cycle(rig):
    c = rig.client
    for path in ("/", "/cycle", "/settings"):
        r = c.get(path)
        assert r.status_code == 303 and r.headers["location"] == "/login"
    assert c.get("/api/settings").status_code == 401
    assert c.get("/login").status_code == 200
    for gone in ("/audit", "/performance", "/api/state", "/api/trades"):
        assert c.get(gone).status_code == 404
    login(c)
    assert c.get("/").headers["location"] == "/cycle"
    for path in ("/cycle", "/settings"):
        r = c.get(path)
        assert r.status_code == 200 and "BTC Crypto Trade and Investment" in r.text


def test_login_logout_and_password(rig):
    c = rig.client
    assert c.post("/api/login", json={"username": "owner", "password": "bad"}, headers=ORIGIN).status_code == 401
    login(c)
    assert COOKIE_NAME in c.cookies and COOKIE_NAME != "btcbot_session"
    assert c.post("/api/password", json={"old": "bad", "new": "another-long-pass"}, headers=ORIGIN).status_code == 400
    assert c.post("/api/password", json={"old": PW, "new": "another-long-pass"}, headers=ORIGIN).status_code == 200
    assert c.post("/api/logout", json={}, headers=ORIGIN).status_code == 200
    assert c.get("/api/settings").status_code == 401


def test_settings_roundtrip_hides_token(rig):
    c = rig.client
    login(c)
    s = c.get("/api/settings").json()
    assert s == {"telegram_chat_id": "", "cycle_alert_telegram": False,
                 "telegram_bot_token_set": False, "telegram_bot_token_hint": ""}
    r = c.post("/api/settings", json={"telegram_bot_token": TOKEN, "telegram_chat_id": "-100123",
                                      "cycle_alert_telegram": True}, headers=ORIGIN)
    assert r.status_code == 200
    body = r.json()
    assert body["telegram_bot_token_set"] is True and body["telegram_bot_token_hint"] == "…mnop"
    assert body["telegram_chat_id"] == "-100123" and body["cycle_alert_telegram"] is True
    assert TOKEN not in r.text and TOKEN not in c.get("/api/settings").text
    r = c.post("/api/settings", json={"telegram_chat_id": "abc"}, headers=ORIGIN)
    assert r.status_code == 422 and r.json()["detail"].startswith("telegram_chat_id:")
    r = c.post("/api/settings", json={"telegram_bot_token": "nope"}, headers=ORIGIN)
    assert r.status_code == 422 and r.json()["detail"].startswith("telegram_bot_token:")
    assert c.post("/api/settings", json={"risk_per_trade_pct": 1}, headers=ORIGIN).status_code == 422
    r = c.post("/api/settings", json={"telegram_bot_token": ""}, headers=ORIGIN)
    assert r.json()["telegram_bot_token_set"] is False


def test_settings_post_needs_origin(rig):
    login(rig.client)
    r = rig.client.post("/api/settings", json={"telegram_chat_id": "1"}, headers={"Origin": "http://evil"})
    assert r.status_code == 403


def test_telegram_test_uses_settings_and_never_returns_token(rig, monkeypatch):
    from bot import diagnostics
    c = rig.client
    login(c)
    seen = {}

    async def fake(token, chat_id, http=None):
        seen["args"] = (token, chat_id)
        return {"ok": False, "detail": "Telegram HTTP 401: Unauthorized"}
    monkeypatch.setattr(diagnostics, "check_telegram", fake)
    c.post("/api/settings", json={"telegram_bot_token": TOKEN, "telegram_chat_id": "42"}, headers=ORIGIN)
    r = c.post("/api/test/telegram", json={}, headers=ORIGIN)
    assert r.status_code == 200 and seen["args"] == (TOKEN, "42") and TOKEN not in r.text
    assert c.post("/api/test/telegram", json={}, headers=ORIGIN).status_code == 429


async def test_check_telegram_scrubs_token():
    from bot.diagnostics import check_telegram

    def handler(req):
        return httpx.Response(401, json={"description": f"bad token {TOKEN}"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        out = await check_telegram(TOKEN, "1", http=http)
    assert out["ok"] is False and TOKEN not in out["detail"] and "***" in out["detail"]
    assert (await check_telegram("", "1"))["ok"] is False


def test_price_endpoint_and_ws(sf):
    feed = PriceFeed(EventHub())
    feed.price, feed.base24, feed.last_ok = 90000.0, 88000.0, time.time()
    rig = Rig(sf, price=feed)
    c = rig.client
    assert c.get("/api/price").status_code == 401
    login(c)
    p = c.get("/api/price").json()
    assert p["price"] == 90000.0 and p["base24"] == 88000.0 and p["feed_connected"] is True
    with c.websocket_connect("/ws") as ws:
        assert ws.receive_json()["type"] == "status"
        assert ws.receive_json() == {"type": "tick", "data": {"price": 90000.0, "base24": 88000.0}}
        rig.hub.publish("tick", {"price": 1.0, "base24": 2.0})
        assert ws.receive_json()["data"]["price"] == 1.0


def test_ws_requires_session(rig):
    with rig.client.websocket_connect("/ws") as ws:
        with pytest.raises(WebSocketDisconnect) as e:
            ws.receive_json()
    assert e.value.code == 4401


async def test_price_feed_sends_only_symbol_interval_time():
    seen = []

    def handler(req):
        seen.append(req)
        rows = [[(i * 3600) * 1000, "1", "1", "1", str(100.0 + i), "1"] for i in range(26)]
        return httpx.Response(200, json=rows)
    hub = EventHub()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        feed = PriceFeed(hub, http=http)
        await feed.poll_once(100 * 3600)
    assert set(seen[0].url.params) == {"symbol", "interval", "startTime"}
    assert seen[0].url.host == "data-api.binance.vision" and not seen[0].headers.get("cookie")
    assert feed.price == 125.0 and feed.base24 == 101.0
    assert feed.health()["feed_connected"] is True


def test_main_runs_uvicorn_single_worker_on_8002(monkeypatch, tmp_path):
    import bot.__main__ as m
    seen = {}
    monkeypatch.setattr(m.uvicorn, "run", lambda app, **kw: seen.update(kw))
    monkeypatch.setattr(m, "get_env", lambda: Env(_env_file=None, database_url=f"sqlite:///{tmp_path / 'a.db'}"))
    m.main()
    assert seen["workers"] == 1 and seen["port"] == 8002
