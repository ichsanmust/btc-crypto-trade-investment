"""R of a running signal on the Cycle page follows the live price (fix 2026-12-23). Runs the page's JS in node."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

MODULE = Path(__file__).resolve().parent.parent / "bti/web/static/cycle-math.js"
LONG = {"side": "long", "entry": 47625, "sl": 40833, "r": -0.38, "open": True}
SHORT = {"side": "short", "entry": 100, "sl": 110, "r": 0.2, "open": True}


@pytest.mark.skipif(shutil.which("node") is None, reason="node tidak terpasang")
@pytest.mark.parametrize("signal, price, expected", [
    (LONG, 48357, 732 / 6792),            # above entry: positive although the last daily close was below
    (LONG, 45044, -2581 / 6792),
    (LONG, 40000, -1),                    # beyond the stop: the loss is capped at the stop
    (SHORT, 95, 0.5),
    (SHORT, 105, -0.5),
    (SHORT, 120, -1),
    (LONG, None, -0.38),                  # no live price: value from the last daily close
    ({**LONG, "open": False, "r": 2.5}, 48357, 2.5),   # finished: never changes
])
def test_live_r(signal, price, expected):
    code = (f"import {{ liveR }} from {json.dumps(MODULE.as_uri())};"
            f"console.log(liveR({json.dumps(signal)}, {json.dumps(price)}));")
    out = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, timeout=20)
    assert out.returncode == 0, out.stderr
    assert float(out.stdout) == pytest.approx(expected)


ZONES = [{"kind": "hari ke-40", "start": 100, "end": 200}, {"kind": "jendela WCL", "start": 500, "end": 700},
         {"kind": "hari ke-40", "start": 900, "end": None}, {"kind": "jendela WCL", "start": 940, "end": 960}]


@pytest.mark.skipif(shutil.which("node") is None, reason="node tidak terpasang")
@pytest.mark.parametrize("now, expected", [
    (99, []), (100, ["hari ke-40"]), (200, ["hari ke-40"]),
    (201, []),                # ended by the clock, also while the current weekly bar began before the end
    (600, ["jendela WCL"]),    # has an end, and must show before the chart bars are loaded (fix 2026-12-24)
    (800, []), (10_000, ["hari ke-40"]), (950, ["hari ke-40", "jendela WCL"]),   # two at once: both are named
])
def test_active_zones(now, expected):
    code = (f"import {{ activeZones }} from {json.dumps(MODULE.as_uri())};"
            f"console.log(JSON.stringify(activeZones({json.dumps(ZONES)}, {now}).map((z) => z.kind)), activeZones(null, 1).length);")
    out = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, timeout=20)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip() == f"{json.dumps(expected, separators=(',', ':'))} 0"
