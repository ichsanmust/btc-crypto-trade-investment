import re
from pathlib import Path

from tests.test_web import login, sf  # noqa: F401  (sf is a fixture)
from tests.test_web import Rig

STATIC = Path("bti/web/static")


def page_js(name: str) -> str:
    """All scripts of one page: it is split into <name>.js and <name>-*.js."""
    return "\n".join(p.read_text() for p in sorted(STATIC.glob(f"{name}*.js")))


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
    js = page_js("spot")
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
    js = page_js("spot")
    for ident in set(re.findall(r"\$\(\"([\w-]+)\"\)", js)):
        assert f'id="{ident}"' in html, ident


def test_spot_js_shows_and_sends_the_pair():
    js = page_js("spot")
    assert "Realized PNL jual beli pendek" in js and "Menjual BUY yang mana? (opsional)" in js
    assert 'if (f.side.value === "SELL" && buys) body.pair_buy_ids = [...picked];' in js


def test_spot_js_shows_total_buy_and_sell():
    js = page_js("spot")
    assert '["Total buy", rp(s.invested_idr)' in js and '["Total sell", rp(s.total_sold_idr)' in js


def test_spot_page_keeps_every_function_after_the_simplification():
    html = (STATIC / "spot.html").read_text()
    js = page_js("spot")
    # the timeframes behind "Lainnya" plus the visible ones are still all of them
    more = set(re.findall(r'"(\w+)": "', re.search(r"const TF_MORE = \{(.*?)\}", js).group(1)))
    shown = set(re.findall(r'data-tf="(\w+)"', html))
    step = set(re.findall(r'"(\w+)": \d', re.search(r"const STEP = \{(.*?)\}", js).group(1)))
    assert not more & shown and more | shown == step
    # every tab has its panel, and what needs attention shows on the tab while another one is open
    for tab in ("lots", "plan", "sim"):
        assert f'data-tab="{tab}"' in html and f'id="panel-{tab}"' in html
    assert 'setTag("tag-lots"' in js and 'setTag("tag-plan"' in js
    # figures moved into the details, not removed
    for label in ("Modal aktif", "Total buy", "Total sell", "Realized PNL", "Realized PNL jual beli pendek",
                  "Nilai sekarang", "Floating PNL", "Harga rata-rata beli", "Total PNL"):
        assert f'["{label}"' in js, label


def test_spot_chart_marks_buys_that_are_sold():
    html = (STATIC / "spot.html").read_text()
    js = page_js("spot")
    css = (STATIC / "app.css").read_text()
    assert "Beli, sudah dijual" in html and "Beli, dijual sebagian" in html
    assert "soldState(g.txs)" in js and "x.pair_left" in js
    for cls in ("sold", "part"):
        rules = "".join(re.findall(rf"\.dot-entry\.dot-{cls}(?:::before)? \{{(.*?)\}}", css))
        assert "--text" in rules and "background: var(--manage)" in rules      # filled, so it also differs in shape
        assert f"leg-dot dot-entry dot-{cls}" in html
