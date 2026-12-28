"""Warning when Binance or Indodax stops answering, and the log of sent messages."""
import httpx

from bti import alert_log
from bti.notifier import NOT_SET, Notifier
from bti.settings_store import save_settings
from bti.watch import STALE, DataWatch
from tests.test_cycle_alerts import FakeNotifier, sf  # noqa: F401  (sf is a fixture)

T = 1_790_000_000


class Source:
    last_ok = None

    async def prices(self):
        pass


def rig(sf, **on):  # noqa: F811
    with sf() as s:
        save_settings(s, {"cycle_alert_telegram": True, "spot_alert_telegram": True, **on})
    return DataWatch(sf, Source(), Source(), FakeNotifier(), started=T)


async def test_one_warning_and_one_all_clear(sf):  # noqa: F811
    w = rig(sf)
    w.cycle.last_ok = w.market.last_ok = T
    assert await w.check(T + STALE - 1) == 0
    w.market.last_ok = T + STALE
    assert await w.check(T + STALE) == 1 and "Data Binance tidak masuk" in w.notifier.sent[0]
    assert await w.check(T + STALE + 300) == 0
    again = DataWatch(sf, w.cycle, w.market, w.notifier, started=T + STALE + 400)      # a restart does not repeat it
    assert await again.check(T + STALE + 500) == 0
    w.cycle.last_ok = w.market.last_ok = T + STALE + 600
    assert await again.check(T + STALE + 600) == 1 and "masuk lagi" in w.notifier.sent[1]
    assert await again.check(T + STALE + 700) == 0


async def test_failed_warning_is_retried_and_switch_is_respected(sf):  # noqa: F811
    w = rig(sf, cycle_alert_telegram=False)
    w.notifier.ok = False
    assert await w.check(T + STALE) == 0 and len(w.notifier.sent) == 1 and "Indodax" in w.notifier.sent[0]
    w.notifier.ok = True
    assert await w.check(T + STALE) == 1 and await w.check(T + STALE) == 0


async def test_log_keeps_the_reason_and_groups_retries(sf):  # noqa: F811
    answers = [httpx.Response(403, json={"description": "bot was blocked"})] * 3 + [httpx.Response(200, json={"ok": True})]
    creds = ["", ""]
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: answers.pop(0))) as http:
        n = Notifier(lambda: tuple(creds), http=http, sf=sf)
        assert not await n.send("<b>Target &amp; satu</b>\n\nisi")
        creds[:] = ["TOKEN-RAHASIA", "1"]
        for _ in range(3):
            assert not await n.send("<b>Target &amp; satu</b>\n\nisi")
        assert await n.send("<b>Lain</b>")
    with sf() as s:
        new, old = alert_log.load(s)
    assert new["title"] == "Lain" and new["ok"] and new["tries"] == 1
    assert old["title"] == "Target & satu" and old["tries"] == 4 and old["error"] == "Telegram HTTP 403: bot was blocked"
    assert NOT_SET and "RAHASIA" not in str((new, old))


def test_log_is_short(sf):  # noqa: F811
    for k in range(40):
        alert_log.record(sf, f"<b>{k}</b>", None, k)
    with sf() as s:
        rows = alert_log.load(s)
    assert len(rows) == alert_log.KEEP and rows[0]["title"] == "39"
