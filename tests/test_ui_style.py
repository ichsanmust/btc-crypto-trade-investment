import re
from pathlib import Path

from tests.test_spot_page import page_js

STATIC = Path("bti/web/static")
# Palet keluarga: sama dengan BTC AI Bot.
TOKENS = {"--bg": "#000000", "--card": "#131312", "--surface": "#1e1e1c", "--line": "#33322e", "--text": "#eeece6",
          "--muted": "#969187", "--accent": "#f7931a", "--up": "#1fd17f", "--down": "#ff5a4f", "--manage": "#b794ff"}


def _root_block(css: str) -> str:
    m = re.search(r":root\s*\{(.*?)\}", css, re.S)
    assert m, ":root block not found"
    return m.group(1)


def test_css_tokens():
    root = _root_block((STATIC / "app.css").read_text())
    for name, value in TOKENS.items():
        assert re.search(rf"{re.escape(name)}\s*:\s*{value}\s*;", root), f"{name}: {value}"


def test_css_no_slop():
    css = (STATIC / "app.css").read_text().lower()
    for bad in ("gradient", "box-shadow", "text-shadow", "backdrop-filter", "@import", "http", "uppercase"):
        assert bad not in css, bad


def test_js_hex_only_in_shell():
    # Hanya string yang seluruhnya warna ("#fff", '#f7931a') atau rgb()/rgba(); selector seperti "#tf" tidak cocok.
    pattern = re.compile(r"""(["'`])#[0-9a-fA-F]{3,8}\1|rgba?\(""")
    for path in STATIC.rglob("*.js"):
        if "vendor" in path.relative_to(STATIC).parts or path.name == "shell.js":
            continue
        assert not pattern.search(path.read_text()), f"warna di {path}"


def test_viewport_fit_cover():
    pages = list(STATIC.glob("*.html"))
    assert pages
    for path in pages:
        assert "viewport-fit=cover" in path.read_text(), path.name


def test_focus_ring_2px():
    css = (STATIC / "app.css").read_text()
    m = re.search(r":focus-visible\s*\{([^}]*)\}", css)
    assert m and "2px" in m.group(1)


def test_no_11px_text():
    assert not re.search(r"font-size:\s*11px", (STATIC / "app.css").read_text())


def test_accent_hover_token():
    assert "--accent-hover: #ffa63d" in _root_block((STATIC / "app.css").read_text())


def test_palette_matches_css():
    root = _root_block((STATIC / "app.css").read_text())
    shell = (STATIC / "shell.js").read_text()
    block = re.search(r"PALETTE\s*=\s*\{(.*?)\};", shell, re.S).group(1)
    for key in ("bg", "card", "surface", "line", "text", "muted", "up", "down", "accent", "manage"):
        js = re.search(rf"\b{key}\s*:\s*\"(#[0-9a-fA-F]{{6}})\"", block)
        css = re.search(rf"--{key}\s*:\s*(#[0-9a-fA-F]{{6}})\s*;", root)
        assert js and css, key
        assert js.group(1).lower() == css.group(1).lower(), key


def test_every_page_opens_live_feed():
    """The topbar feed status only leaves "Menyambung…" once the page opens the WebSocket."""
    for path in STATIC.glob("*.js"):
        js = path.read_text()
        if path.name != "shell.js" and "initShell(" in js:
            assert "connectWs(" in js, f"{path.name}: initShell tanpa connectWs, topbar macet di Menyambung…"


def test_cycle_layer_buttons_match_defaults():
    """Every Cycle toggle button has a layer default, and long/short signals toggle separately."""
    html = (STATIC / "cycle.html").read_text()
    js = page_js("cycle")
    buttons = set(re.findall(r'data-layer="(\w+)"', html))
    defaults = dict(re.findall(r"(\w+): (true|false)", re.search(r"LAYER_DEFAULT = \{([^}]*)\}", js).group(1)))
    assert {"long", "short"} <= buttons
    assert buttons == set(defaults)
    assert {k for k, v in defaults.items() if v == "false"} == {"dcl60"}   # comparison layer: opt-in



def test_cycle_layer_modes():
    """Three choices for the chart; the short one names real layers and an older saved choice stays in force."""
    html = (STATIC / "cycle.html").read_text()
    js = page_js("cycle")
    assert set(re.findall(r'data-mode="(\w+)"', html)) == {"ringkas", "lengkap", "custom"}
    short = re.search(r"ringkas: \{ \.\.\..*?\]\)\)?, (.*?) \},", js).group(1)
    assert set(re.findall(r"(\w+): true", short)) == {"dcl", "long", "short", "zone"}
    assert "lengkap: LAYER_DEFAULT," in js
    assert 'customLayers() ? "custom" : "ringkas"' in js


def test_branding_and_only_kept_pages():
    for path in STATIC.glob("*.html"):
        text = path.read_text()
        assert "BTC AI Bot" not in text and "BTC Crypto Trade and Investment" in text, path.name
    assert {p.name for p in STATIC.glob("*.html")} == {"login.html", "cycle.html", "spot.html", "settings.html"}
    shell = (STATIC / "shell.js").read_text()
    assert '"BTC Crypto Trade and Investment"' in shell and "brand-short" in shell


def test_no_middle_dot_or_arrow_decoration():
    for path in [*STATIC.glob("*.html"), *STATIC.glob("*.js"), STATIC / "app.css"]:
        assert not re.search("[\u00b7\u2192\u25b8\u25be]", path.read_text()), path.name


def test_bottom_menu_has_icons():
    shell = (STATIC / "shell.js").read_text()
    icons = re.search(r"const ICONS = \{(.*?)\n\};", shell, re.S).group(1)
    tabs = re.search(r"const TABS = (\[.*?\]);", shell).group(1)
    assert set(re.findall(r'"(/\w+)":', icons)) == set(re.findall(r'"(/\w+)"', tabs))


def test_cycle_js_ids_exist_in_html():
    html = (STATIC / "cycle.html").read_text()
    js = page_js("cycle")
    for ident in set(re.findall(r"\$\(\"([\w-]+)\"\)", js)):
        assert f'id="{ident}"' in html, ident


def test_old_price_note_is_yellow():
    """The card heading colours its small text, which used to win over .warn."""
    assert ".section-head .aside.warn { color: var(--warn); }" in (STATIC / "app.css").read_text()
