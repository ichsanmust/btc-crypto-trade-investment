"""The exact Telegram messages, as the reader sees them (HTML parse mode)."""
import httpx

from bti.cycle.alerts import alert_events
from bti.diagnostics import check_telegram
from bti.notifier import Notifier
from bti.spot.alerts import level_text, target_text
from bti.telegram_text import day, message

D = 86400
T = 1_796_947_200        # 11 Dec 2026 00:00 UTC
NOTE = "\n\n<i>Info saja, bukan saran investasi.</i>"
LONG = {"side": "long", "dcl_ts": T - 3 * D, "entry_ts": T, "entry": 50000.0, "sl": 46000.0, "exit_ts": T + 37 * D,
        "exit": 58000.0, "r": 2.0, "reason": "hari ke-40", "open": False}
SHORT = dict(LONG, side="short", sl=52000.0, exit=52000.0, r=-1.0, reason="stop")


def texts(now=None, **state):
    return [t for _, t, _ in alert_events(state, now)]


def test_day_is_indonesian_in_wib():
    assert day(T) == "11 Des 2026" and day(T + 18 * 3600) == "12 Des 2026"


def test_message_escapes_html():
    assert message("a < b & c", ["x"]).startswith("<b>a &lt; b &amp; c</b>\n\nx\n\n")


def test_long_signal_and_exit():
    new, done = texts(signals=[LONG])
    assert new == ("<b>Sinyal LONG swing</b>\nDCL terkonfirmasi\n\n"
                   "Entry: <b>50,000</b> (close 11 Des 2026)\nStop: <b>46,000</b> (8.0% dari entry)\n"
                   "Keluar: close hari ke-40 siklus (17 Jan 2027), atau kena stop\n\n"
                   "Leverage maks: 10x\nUkuran posisi: 25% saldo (rugi 2% saldo kalau kena stop)" + NOTE)
    assert done == ("<b>LONG selesai: +2.00R (+16.0%)</b>\nAlasan: hari ke-40\n\n"
                    "Entry: 50,000 (11 Des 2026)\nKeluar: 58,000 (17 Jan 2027)" + NOTE)


def test_short_signal_and_exit():
    new, done = texts(signals=[SHORT])
    assert new.startswith("<b>Sinyal SHORT swing</b>\nDCL jebol di fase bear\n\n")
    assert "Keluar: saat DCL berikutnya terkonfirmasi, atau kena stop\n" in new
    assert done.startswith("<b>SHORT selesai: −1.00R (−4.0%)</b>\nAlasan: kena stop\n\n")


def test_zones():
    forty, wcl = texts(zones=[{"kind": "hari ke-40", "start": T, "end": None},
                              {"kind": "jendela WCL", "start": T, "end": T + 7 * D}])
    rest = ("\n\nDi data lama, peluang turun lebih besar di zona ini. "
            "Sinyal long baru menunggu DCL berikutnya." + NOTE)
    assert forty == "<b>Masuk zona waspada</b>\nHari ke-40 siklus tanpa DCL baru, sejak 11 Des 2026" + rest
    assert wcl == "<b>Masuk zona waspada</b>\nJendela WCL berikutnya, 11 Des 2026 sampai 18 Des 2026" + rest


def test_four_year_reminder():
    end = T + 7 * D
    state = {"windows": {"four_year": {"start": 0, "end": end}}}
    text, = texts(T, **state, four_year_candidate={"low": 41200.0, "ts": T - D})
    assert text == ("<b>Jendela 4-year low tinggal 7 hari</b>\n\nBerakhir: 18 Des 2026\n"
                    "Low terendah: 41,200 (10 Des 2026)\n\nKalau low-nya sudah jelas, isi di halaman Setting. "
                    "Kalau tidak, fase jadi belum diketahui dan sinyal short baru berhenti." + NOTE)
    assert "Low terendah: belum ada data" in texts(T, **state)[0]


def test_spot_target():
    lot = {"id": 12, "target_idr": 1.64e9, "price_idr": 1.5e9, "left": 0.005, "pnl_idr": 725000.0, "pnl_pct": 9.67}
    assert target_text(lot, 1.65e9) == (
        "<b>Target jual BUY #12 tersentuh</b>\n\nHarga sekarang: <b>Rp 1,650,000,000</b>\n"
        "Target: Rp 1,640,000,000\nHarga beli: Rp 1,500,000,000\nSisa: 0.00500000 BTC\n\n"
        "Kalau dijual sekarang: <b>+Rp 725,000 (+9.67%)</b> setelah fee" + NOTE)
    assert "<b>−Rp 1,000 (−0.10%)</b>" in target_text(dict(lot, pnl_idr=-1000.0, pnl_pct=-0.1), 1.65e9)


def test_spot_level():
    lv, view = {"price_idr": 1.4e9, "amount_idr": 2e6}, {"live_idr": 1.398e9, "left_idr": 6e6}
    assert level_text(lv, view) == (
        "<b>Harga masuk level DCA Rp 1,400,000,000</b>\n\nHarga sekarang: <b>Rp 1,398,000,000</b>\n"
        "Rencana beli: Rp 2,000,000\nSisa dana rencana: Rp 6,000,000" + NOTE)
    part = dict(lv, buys=[3], rest_idr=5e5)
    assert "Rencana beli: Rp 500,000 (sisa dari Rp 2,000,000)" in level_text(part, dict(view, left_idr=-1000.0))
    assert "Sisa dana rencana: −Rp 1,000" in level_text(part, dict(view, left_idr=-1000.0))
    assert "Sisa dana rencana: total dana belum diisi" in level_text(lv, dict(view, left_idr=None))


async def test_both_senders_use_html():
    sent = []

    def handler(req):
        sent.append(dict(httpx.QueryParams(req.content.decode())))
        return httpx.Response(200, json={"ok": True})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        assert await Notifier(lambda: ("t", "1"), http=http).send("<b>x</b>")
        assert (await check_telegram("t", "1", http=http))["ok"]
    assert [m["parse_mode"] for m in sent] == ["HTML", "HTML"]
    app = "<b>BTC Crypto Trade and Investment</b>\n"
    assert sent[0]["text"] == app + "<b>x</b>"
    assert sent[1]["text"] == app + "<b>Telegram tersambung</b>\n\nNotifikasi aplikasi ini akan masuk ke chat ini."
