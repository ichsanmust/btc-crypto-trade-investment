"""Alamat Binance dan Indodax dari Setting dipakai semua pengambil data, langsung tanpa restart."""
import httpx

import bti.__main__ as main
from bti.addresses import Addresses
from bti.cycle.source import BinanceKlines
from bti.events import EventHub
from bti.price import PriceFeed
from bti.settings_store import load_settings, save_settings
from bti.spot.indodax import Indodax
from bti.web.app import create_app
from tests.test_web import ORIGIN, Rig, login, sf  # noqa: F401


async def test_every_source_follows_a_changed_address():
    hosts = []

    def handler(req):
        hosts.append(req.url.host)
        if "klines" in req.url.path:
            return httpx.Response(200, json=[[i * 3600_000, "1", "1", "1", "100", "1"] for i in range(26)])
        return httpx.Response(200, json={"tickers": {"btc_idr": {"last": "1"}, "usdt_idr": {"last": "1"}}})

    a, clock = Addresses(), [0.0]
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        feed, klines = PriceFeed(EventHub(), base=a.binance, http=http), BinanceKlines(base=a.binance, http=http)
        market = Indodax(base=a.indodax, http=http, clock=lambda: clock[0])

        async def ask():
            hosts.clear()
            clock[0] += 60
            await feed.poll_once(100 * 3600)
            await klines.fetch("1d", None)
            await market.prices()
            return list(hosts)

        assert await ask() == ["data-api.binance.vision"] * 2 + ["indodax.com"]
        a.apply(type("S", (), {"binance_base_url": "https://b.example.com", "indodax_base_url": "https://i.example.com"}))
        assert await ask() == ["b.example.com"] * 2 + ["i.example.com"]


def test_saving_in_setting_applies_at_once_and_a_refused_one_changes_nothing(sf):  # noqa: F811
    rig = Rig(sf)
    a = rig.app.state.addresses
    login(rig.client)
    r = rig.client.post("/api/settings", json={"indodax_base_url": "https://i.example.com/"}, headers=ORIGIN)
    assert r.json()["indodax_base_url"] == "https://i.example.com" == a.indodax()
    assert a.binance() == "https://data-api.binance.vision"
    assert rig.client.post("/api/settings", json={"indodax_base_url": "http://x.com"}, headers=ORIGIN).status_code == 422
    assert a.indodax() == "https://i.example.com"


def test_start_uses_the_saved_addresses(sf, monkeypatch):  # noqa: F811
    with sf() as s:
        save_settings(s, {"binance_base_url": "https://b.example.com", "indodax_base_url": "https://i.example.com"})
    seen = {}
    monkeypatch.setattr(main, "run_migrations", lambda url: None)
    monkeypatch.setattr(main, "make_engine", lambda url: None)
    monkeypatch.setattr(main, "make_session_factory", lambda engine: sf)
    monkeypatch.setattr(main, "create_app", lambda *a, **kw: seen.update(kw) or create_app(*a, **kw))
    main.build_app(Rig(sf).env)
    a = seen["addresses"]
    assert (a.binance(), a.indodax()) == ("https://b.example.com", "https://i.example.com")
    assert seen["price"]._base() == seen["cycle"].client._base() == a.binance() and seen["spot_market"]._base() == a.indodax()
    with sf() as s:
        a.apply(save_settings(s, {"binance_base_url": ""}))
        assert load_settings(s).binance_base_url == seen["price"]._base() == "https://data-api.binance.vision"
