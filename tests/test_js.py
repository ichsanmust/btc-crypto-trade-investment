"""Pure calculations of the pages, run in node."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from bti.cycle.sizing import max_leverage, position_pct

STATIC = Path(__file__).resolve().parent.parent / "bti/web/static"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node tidak terpasang")


def run(module: str, expr: str):
    code = f"import * as m from {json.dumps((STATIC / module).as_uri())}; console.log(JSON.stringify({expr}));"
    out = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, timeout=20)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


LONG = {"side": "long", "entry": 100, "sl": 90, "r": 0.1, "open": True, "entry_ts": 1000}
SHORT = {**LONG, "side": "short", "sl": 110}


def test_a_touched_stop_ends_the_signal_although_the_price_is_back():
    day = {"time": 2000, "low": 90, "high": 111}
    cases = [(LONG, day), (SHORT, day), (LONG, {**day, "low": 90.1}), (SHORT, {**day, "high": 109}), (LONG, {**day, "time": 1000}),
             ({**LONG, "open": False}, day), (LONG, None)]
    assert run("cycle-math.js", f"{json.dumps(cases)}.map(([s, d]) => [m.stopTouched(s, d), m.liveR(s, 105, d)])") == [
        [True, -1], [True, -1], [False, 0.5], [False, -0.5], [False, 0.5], [False, 0.1], [False, 0.5]]


@pytest.mark.parametrize("entry, sl, risk", [(100, 90, 2), (50000, 49900, 3), (50000, 42500, 1)])
def test_position_size_is_the_same_on_the_page_and_in_telegram(entry, sl, risk):
    s = {"side": "long", "entry": entry, "sl": sl, "max_lev": max_leverage(entry, sl)}
    z = run("cycle-math.js", f"m.sizeOf({json.dumps(s)}, {{ balance: 1000, long: {risk}, short: 9 }})")
    assert z["pos"] / 10 == pytest.approx(position_pct(entry, sl, risk))
    assert z["margin"] == pytest.approx(z["pos"] / z["lev"]) and z["capped"] == (z["pos"] == 1000 * z["lev"])


def test_new_candles_join_the_chart_and_a_gap_is_noticed():
    def c(t, close=1):
        return {"time": t, "close": close}
    calls = [([c(10), c(20)], [c(10), c(20, 5)]), ([c(10), c(20)], [c(20, 5), c(30)]), ([c(10)], [c(30), c(40)]), ([], [c(30)]), ([c(10)], [])]
    got = run("spot-math.js", f"{json.dumps(calls)}.map(([a, t]) => {{ const f = m.mergeTail(a, t); return [f && f.map((x) => x.time), a.map((x) => x.time), a.at(-1)?.close ?? null]; }})")
    assert got == [[[20], [10, 20], 5], [[20, 30], [10, 20, 30], 1], [None, [10], 1], [None, [], None], [[], [10], 1]]


def test_typed_numbers_age_and_simulation():
    assert run("spot-math.js", "[m.fmtTyped('0012345.678', 2), m.fmtTyped('1.5', 0), m.num('1,234.5'), m.toField(1500000, 2), m.toField(0, 2)]") == [
        "12,345.67", "15", 1234.5, "1,500,000", ""]
    assert run("spot-math.js", "[100, 7200, 90000, 260000].map(m.ageText)") == ["2 menit", "2 jam", "25 jam", "3 hari"]
    r = run("spot-math.js", "m.simulate({ held_qty: 1, cost_basis_idr: 100, avg_buy_idr: 100 }, 50, 50)")
    assert r == {"add": 1, "total": 2, "avg": 75, "change": -25}
    assert run("spot-math.js", "m.simulate({ held_qty: 1 }, 0, 50)") is None


def test_a_closed_day_the_state_does_not_have_yet():
    day, data = 86400, [None, {}, {"last": {"1d": None}}, {"last": {"1d": 86400 * 5}}]
    assert run("cycle-math.js", f"{json.dumps(data)}.map((d) => m.dayMissing({{ time: {day * 7} }}, d))") == [False, False, False, True]
    assert run("cycle-math.js", f"[m.dayMissing(null, {json.dumps(data[3])}), m.dayMissing({{ time: {day * 6} }}, {json.dumps(data[3])})]") == [False, False]


def prefs_run(tmp_path, body: str):
    """cycle-prefs.js with a small server in place of the API; `server`, `store`, `gate` and `down` steer it."""
    src = (STATIC / "cycle-prefs.js").read_text()
    src = re.sub(r'import \{ api \} from "[^"]+";', "const { api } = globalThis;", src)
    (tmp_path / "prefs.mjs").write_text(src)
    (tmp_path / "t.mjs").write_text("""
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
const g = { server: { cycle_sizing: null, cycle_view: null }, gate: null, down: false, sent: [] };
globalThis.api = async (path, opt) => {
  if (!opt) { const old = structuredClone(g.server); if (g.gate) await g.gate; return old; }
  if (g.down) throw new Error("putus");
  g.sent.push(structuredClone(opt.body));
  if (opt.body.cycle_sizing) g.server.cycle_sizing = { balance: 1000, long: 2, short: 1, ...g.server.cycle_sizing, ...opt.body.cycle_sizing };
  if (opt.body.cycle_view) g.server.cycle_view = structuredClone(opt.body.cycle_view);
};
const settle = () => new Promise((r) => setTimeout(r, 20));
const load = () => import("./prefs.mjs");
const show = (v) => console.log(JSON.stringify(v));
""" + body)
    out = subprocess.run(["node", str(tmp_path / "t.mjs")], capture_output=True, text=True, timeout=20)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_a_page_left_open_does_not_put_back_what_another_device_changed(tmp_path):
    got = prefs_run(tmp_path, """
g.server.cycle_sizing = { balance: 1000, long: 2, short: 1 };
const m = await load(); await m.syncPrefs();
g.server.cycle_sizing.balance = 5000;   // on the laptop
await m.setSizing("long", 3);
const after = structuredClone(g.server.cycle_sizing);
await m.syncPrefs();
show([after, m.prefs.sizing]);""")
    assert got == [{"balance": 5000, "long": 3, "short": 1}] * 2


def test_a_change_made_while_the_settings_load_is_kept(tmp_path):
    got = prefs_run(tmp_path, """
g.server.cycle_sizing = { balance: 1000, long: 2, short: 1 };
const m = await load(); let open; g.gate = new Promise((r) => { open = r; });
const sync = m.syncPrefs(); await settle();
const saved = m.setSizing("balance", 7000); open(); await sync; const ok = await saved; await settle();
show([ok, m.prefs.sizing.balance, g.server.cycle_sizing.balance]);""")
    assert got == [True, 7000, 7000]


def test_a_failed_save_is_kept_and_sent_again(tmp_path):
    got = prefs_run(tmp_path, """
g.server.cycle_sizing = { balance: 1000, long: 2, short: 1 };
const m = await load(); await m.syncPrefs(); g.down = true;
const ok = await m.setSizing("balance", 7000); g.down = false;
await m.syncPrefs(); await settle();
show([ok, m.prefs.sizing.balance, g.server.cycle_sizing.balance]);""")
    assert got == [False, 7000, 7000]


def test_first_device_uploads_its_choices_and_custom_layers_are_never_empty(tmp_path):
    got = prefs_run(tmp_path, """
store["btcti.cycle.sizing"] = JSON.stringify({ balance: 800, long: 1, short: 1 });
const m = await load(); await m.syncPrefs(); await settle();
const first = structuredClone(g.server.cycle_sizing);
const before = { ...m.prefs.layers }; await m.setMode("custom");
show([first, JSON.stringify(g.server.cycle_view.layers) === JSON.stringify(before), before.zone]);""")
    assert got == [{"balance": 800, "long": 1, "short": 1}, True, True]


def test_modules_import_names_that_exist():
    """A wrong name in an import only fails in the browser, and then the whole page stays empty."""
    exported = {p.name: set(re.findall(r"^export (?:async )?(?:const|function|class|let) ([\w$]+)", p.read_text(), re.M)) for p in STATIC.glob("*.js")}
    for p in STATIC.glob("*.js"):
        text = p.read_text()
        for names, target in re.findall(r"^import \{([^}]*)\} from \"/static/([\w-]+\.js)\"", text, re.M):
            for name in (n.strip() for n in names.split(",") if n.strip()):
                real, _, alias = name.partition(" as ")
                assert real in exported[target], f"{p.name}: {real} tidak ada di {target}"
                used = alias or real
                assert len(re.findall(rf"(?<![\w$.]){re.escape(used)}(?![\w$])", text)) > 1, f"{p.name}: {used} diimpor tapi tidak dipakai"


def test_charts_keep_the_default_touch_behaviour():
    # vertTouchDrag: false also stops a finger on the price scale (fixes/2026-12-28-skala-harga-sentuh.md)
    for f in STATIC.glob("*.js"):
        assert not re.search(r"handleScroll|handleScale|vertTouchDrag\s*:", re.sub(r"//.*", "", f.read_text())), f.name


@pytest.mark.parametrize("module, redraw", [("spot-chart.js", "schedule"), ("cycle-overlay.js", "scheduleOverlay")])
def test_markers_follow_a_finger_on_the_price_scale(module, redraw):
    src = (STATIC / module).read_text()
    loop = re.search(r'^for \(const type of \["pointermove".*?^}', src, re.M | re.S).group()
    code = f"""let n = 0; const on = {{}}; const {redraw} = () => {{ n += 1; }};
      const $ = () => ({{ addEventListener: (t, f) => {{ on[t] = f; }} }});
      {loop}
      const fire = (t, ev = {{}}) => {{ n = 0; on[t](ev); return n; }};
      console.log(JSON.stringify([fire("touchmove"), fire("dblclick"), fire("pointermove", {{ buttons: 1 }}), fire("pointermove", {{ buttons: 0 }})]));"""
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, timeout=20)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == [1, 1, 1, 0]   # a plain hover draws nothing
