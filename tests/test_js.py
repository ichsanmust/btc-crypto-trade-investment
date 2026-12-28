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
