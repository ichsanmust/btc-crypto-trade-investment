import time

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from starlette.websockets import WebSocketDisconnect

from bti.auth import COOKIE_NAME, set_password
from bti.config import Env
from bti.db import init_db, make_engine, make_session_factory
from bti.events import EventHub
from bti.price import PriceFeed
from bti.web.app import create_app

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
    assert Env(_env_file=None, **SECRETS).app_port == 8002


@pytest.mark.parametrize("url", ["sqlite:///data/app.db", "postgresql://u:p@h/db", ""])
def test_env_accepts_mysql_only(url):
    with pytest.raises(ValueError):
        Env(_env_file=None, database_url=url)


def test_env_database_url_required(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(ValueError):
        Env(_env_file=None)


def test_get_env_exits_with_hint_and_no_secret(monkeypatch, tmp_path):
    from bti import config
    monkeypatch.chdir(tmp_path)                      # no .env here
    monkeypatch.setenv("DATABASE_URL", "sqlite:///SECRET-PATH.db")
    config.get_env.cache_clear()
    try:
        with pytest.raises(SystemExit) as e:
            config.get_env()
    finally:
        config.get_env.cache_clear()
    assert "mysql+pymysql://" in str(e.value) and "SECRET" not in str(e.value)


def test_health_public(rig):
    r = rig.client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["db"] is True and body["status"] == "degraded"
    assert {"feed_connected", "last_tick_age_s"} <= set(body)

    def broken():
        raise RuntimeError("db down")

    r = TestClient(create_app(broken, EventHub(), Env(_env_file=None, **SECRETS))).get("/api/health")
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


def test_settings_roundtrip_hides_token_and_chat_id(rig):
    c = rig.client
    login(c)
    s = c.get("/api/settings").json()
    assert s == {"telegram_chat_id_set": False, "cycle_alert_telegram": False, "spot_alert_telegram": False, "cycle_sizing": None, "cycle_view": None,
                 "binance_base_url": "https://data-api.binance.vision", "indodax_base_url": "https://indodax.com",
                 "telegram_bot_token_set": False, "telegram_bot_token_hint": ""}
    r = c.post("/api/settings", json={"telegram_bot_token": TOKEN, "telegram_chat_id": "-100123",
                                      "cycle_alert_telegram": True}, headers=ORIGIN)
    assert r.status_code == 200
    body = r.json()
    assert body["telegram_bot_token_set"] is True and body["telegram_bot_token_hint"] == "…mnop"
    assert body["telegram_chat_id_set"] is True and body["cycle_alert_telegram"] is True
    for text in (r.text, c.get("/api/settings").text):
        assert TOKEN not in text and "100123" not in text
    r = c.post("/api/settings", json={"telegram_chat_id": "abc"}, headers=ORIGIN)
    assert r.status_code == 422 and r.json()["detail"].startswith("telegram_chat_id:")
    r = c.post("/api/settings", json={"telegram_bot_token": "nope"}, headers=ORIGIN)
    assert r.status_code == 422 and r.json()["detail"].startswith("telegram_bot_token:")
    assert c.post("/api/settings", json={"risk_per_trade_pct": 1}, headers=ORIGIN).status_code == 422
    r = c.post("/api/settings", json={"telegram_bot_token": ""}, headers=ORIGIN)
    assert r.json()["telegram_bot_token_set"] is False and r.json()["telegram_chat_id_set"] is True
    r = c.post("/api/settings", json={"telegram_chat_id": ""}, headers=ORIGIN)
    assert r.json()["telegram_chat_id_set"] is False


def test_settings_post_needs_origin(rig):
    login(rig.client)
    r = rig.client.post("/api/settings", json={"telegram_chat_id": "1"}, headers={"Origin": "http://evil"})
    assert r.status_code == 403


def test_telegram_test_uses_settings_and_never_returns_token(rig, monkeypatch):
    from bti import diagnostics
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
    from bti.diagnostics import check_telegram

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
    import bti.__main__ as m
    seen = {}
    monkeypatch.setattr(m.uvicorn, "run", lambda app, **kw: seen.update(kw))
    monkeypatch.setattr(m, "get_env", lambda: Env(_env_file=None, **SECRETS))
    monkeypatch.setattr(m, "build_app", lambda env: object())
    m.main()
    assert seen["workers"] == 1 and seen["port"] == 8002


def test_security_headers_on_pages_and_api(rig):
    for path in ("/login", "/api/health", "/static/app.css"):
        h = rig.client.get(path).headers
        assert h["x-frame-options"] == "DENY"
        assert h["x-content-type-options"] == "nosniff"
        assert h["referrer-policy"] == "same-origin"
        csp = h["content-security-policy"]
        assert "frame-ancestors 'none'" in csp and "script-src 'self'" in csp
        assert "ws://testserver wss://testserver" in csp
        assert "strict-transport-security" not in h      # COOKIE_SECURE=false: plain HTTP


def test_hsts_only_with_cookie_secure(sf):
    env = Env(_env_file=None, cookie_secure=True, **SECRETS)
    c = TestClient(create_app(sf, EventHub(), env), base_url="http://testserver")
    assert c.get("/login").headers["strict-transport-security"] == "max-age=31536000"


def test_csp_host_is_sanitized(rig):
    csp = rig.client.get("/login", headers={"Host": "evil;script-src *"}).headers["content-security-policy"]
    assert "script-src *" not in csp and "evilscript-src" in csp


def test_login_page_has_no_inline_script():
    html = open("bti/web/static/login.html").read()
    assert '<script type="module" src="/static/login.js"></script>' in html
    assert html.count("<script") == 1


def test_login_ip_limit_returns_429_before_password_check(rig):
    c = rig.client
    for _ in range(4):
        assert c.post("/api/login", json={"username": "owner", "password": "bad"}, headers=ORIGIN).status_code == 401
    r = c.post("/api/login", json={"username": "owner", "password": PW}, headers=ORIGIN)
    assert r.status_code == 429 and "alamat ini" in r.json()["detail"]
    with rig.app.state.session_factory() as s:
        from bti.models import User
        assert s.query(User).one().locked_until is None   # account itself not locked


def test_password_change_counts_toward_ip_limit(rig):
    c = rig.client
    login(c)
    for _ in range(4):
        assert c.post("/api/password", json={"old": "bad", "new": "another-long-pass"}, headers=ORIGIN).status_code == 400
    assert c.post("/api/password", json={"old": PW, "new": "another-long-pass"}, headers=ORIGIN).status_code == 429


def test_successful_login_clears_ip_failures(rig):
    c = rig.client
    for _ in range(3):
        c.post("/api/login", json={"username": "owner", "password": "bad"}, headers=ORIGIN)
    login(c)
    for _ in range(3):
        assert c.post("/api/login", json={"username": "owner", "password": "bad"}, headers=ORIGIN).status_code == 401


def test_client_ip_groups_ipv6_by_64():
    from types import SimpleNamespace
    from bti.web.api import _client_ip
    ip = lambda h: _client_ip(SimpleNamespace(client=SimpleNamespace(host=h)))
    assert ip("2001:db8:1:2:aaaa::1") == ip("2001:db8:1:2:ffff::9") == "2001:db8:1:2::/64"
    assert ip("2001:db8:1:3::1") != ip("2001:db8:1:2::1")
    assert ip("203.0.113.7") == "203.0.113.7"
    assert ip("::ffff:203.0.113.7") == "203.0.113.7"
    assert ip("testclient") == "testclient"


def test_browser_asks_again_for_pages_and_scripts_after_a_deploy(rig):
    for path in ("/login", "/static/chart-base.js", "/static/app.css"):
        r = rig.client.get(path)
        assert r.status_code == 200 and r.headers["cache-control"] == "no-cache", path
    same = rig.client.get("/static/chart-base.js", headers={"If-None-Match": rig.client.get("/static/chart-base.js").headers["etag"]})
    assert same.status_code == 304 and same.headers["cache-control"] == "no-cache"   # unchanged files are not sent again
