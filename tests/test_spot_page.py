import re
from pathlib import Path

from tests.test_web import login, sf  # noqa: F401  (sf is a fixture)
from tests.test_web import Rig

STATIC = Path("bti/web/static")


def test_spot_page_needs_login(sf):  # noqa: F811
    rig = Rig(sf)
    r = rig.client.get("/spot")
    assert r.status_code == 303 and r.headers["location"] == "/login"
    login(rig.client)
    r = rig.client.get("/spot")
    assert r.status_code == 200 and "text/html" in r.headers["content-type"]
    assert "/static/spot.js" in r.text
    assert "/static/vendor/lightweight-charts.standalone.production.js" in r.text


def test_spot_page_is_csp_clean():
    html = (STATIC / "spot.html").read_text()
    for m in re.finditer(r"<script\b([^>]*)>", html):
        assert "src=" in m.group(1), "inline <script>"
    assert not re.search(r"\son[a-z]+\s*=", html), "inline event handler"
    assert not re.search(r"https?://", html)
    js = (STATIC / "spot.js").read_text()
    assert not re.search(r"\.on[a-z]+\s*=\s*function|setAttribute\(\s*[\"']on", js)
    assert "connectWs(" in js and "initShell(" in js


def test_shell_tabs_has_spot():
    shell = (STATIC / "shell.js").read_text()
    tabs = re.search(r"const TABS = (\[.*?\]);", shell).group(1)
    assert '["/spot", "Spot"]' in tabs
    assert tabs.index("/cycle") < tabs.index("/spot") < tabs.index("/settings")
    assert '"/spot": "spot"' in shell


def test_spot_js_ids_exist_in_html():
    html = (STATIC / "spot.html").read_text()
    js = (STATIC / "spot.js").read_text()
    for ident in set(re.findall(r"\$\(\"([\w-]+)\"\)", js)):
        assert f'id="{ident}"' in html, ident


def test_spot_js_shows_and_sends_the_pair():
    js = (STATIC / "spot.js").read_text()
    assert "Realized PNL jual beli pendek" in js and "Menjual BUY yang mana? (opsional)" in js
    assert 'if (f.side.value === "SELL" && buys) body.pair_buy_ids = [...picked];' in js


def test_spot_js_shows_total_buy_and_sell():
    js = (STATIC / "spot.js").read_text()
    assert 'tile("Total buy", rp(s.invested_idr)' in js and 'tile("Total sell", rp(s.total_sold_idr)' in js
