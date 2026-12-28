"""Telegram texts for the Cycle page signals (spec 2026-12-19-cycle-sinyal §Alert). Info only."""
from __future__ import annotations

from bti.cycle.fouryear import days_left
from bti.cycle.replay import DCL_MIN_DAYS
from bti.cycle.sizing import DEFAULT_SIZING, max_leverage, position_pct
from bti.telegram_text import bold, day, message, signed

def _px(v: float) -> str:
    return f"{v:,.0f}"


def _new_text(s: dict, sizing: dict) -> str:
    dist = abs(s["entry"] - s["sl"]) / s["entry"] * 100
    if s["side"] == "long":
        why = "DCL terkonfirmasi"
        out = f"close hari ke-40 siklus ({day(s['dcl_ts'] + DCL_MIN_DAYS * 86400)})"
    else:
        why = "DCL jebol di fase bear"
        out = "saat DCL berikutnya terkonfirmasi"
    risk = sizing[s["side"]]
    size = position_pct(s["entry"], s["sl"], risk)
    loss = size * dist / 100      # below the chosen risk when the highest leverage caps the position
    return message(f"Sinyal {s['side'].upper()} swing",
                   [f"Entry: {bold(_px(s['entry']))} (close {day(s['entry_ts'])})",
                    f"Stop: {bold(_px(s['sl']))} ({dist:.1f}% dari entry)",
                    f"Keluar: {out}, atau kena stop"],
                   [f"Leverage maks: {max_leverage(s['entry'], s['sl'])}x",
                    f"Ukuran posisi: {size:.0f}% saldo (rugi {loss:.3g}% saldo kalau kena stop)"], sub=why)


REASONS = {"stop": "kena stop", "DCL berikutnya": "DCL berikutnya terkonfirmasi"}


def _exit_text(s: dict) -> str:
    pct = (s["exit"] / s["entry"] - 1) * 100 * (1 if s["side"] == "long" else -1)
    return message(f"{s['side'].upper()} selesai: {signed(s['r'], '.2f')}R ({signed(pct, '.1f')}%)",
                   [f"Entry: {_px(s['entry'])} ({day(s['entry_ts'])})",
                    f"Keluar: {_px(s['exit'])} ({day(s['exit_ts'])})"],
                   sub=f"Alasan: {REASONS.get(s['reason'], s['reason'])}")


def _zone_text(z: dict) -> str:
    if z["kind"] == "jendela WCL":
        why = f"Jendela WCL berikutnya, {day(z['start'])} sampai {day(z['end'])}"
    else:
        why = f"Hari ke-40 siklus tanpa DCL baru, sejak {day(z['start'])}"
    return message("Masuk zona waspada",
                   ["Di data lama, peluang turun lebih besar di zona ini. "
                    "Sinyal long baru menunggu DCL berikutnya."], sub=why)


REMIND_DAYS = (7, 30)   # before the 4-year window ends


def _low_text(state: dict, left: int) -> str:
    c, end = state.get("four_year_candidate"), state["windows"]["four_year"]["end"]
    best = f"{_px(c['low'])} ({day(c['ts'])})" if c else "belum ada data"
    return message(f"Jendela 4-year low tinggal {left} hari",
                   [f"Berakhir: {day(end)}", f"Low terendah: {best}"],
                   ["Kalau low-nya sudah jelas, isi di halaman Setting. Kalau tidak, fase jadi belum diketahui "
                    "dan sinyal short baru berhenti."])


def alert_events(state: dict, now: int | None = None, sizing: dict | None = None) -> list[tuple[str, str, int]]:
    """(key, text, when it happened) for every alertable event; the caller keeps the keys already sent.
    `sizing`: balance and risk as set on the Cycle page."""
    sizing = {**DEFAULT_SIZING, **(sizing or {})}
    out: list[tuple[str, str, int]] = []
    for s in state.get("signals") or []:
        out.append((f"{s['side']}:{s['entry_ts']}", _new_text(s, sizing), s["entry_ts"]))
        if not s["open"]:
            out.append((f"exit:{s['side']}:{s['entry_ts']}", _exit_text(s), s["exit_ts"]))
    for z in state.get("zones") or []:
        out.append((f"zone:{z['kind']}:{z['start']}", _zone_text(z), z["start"]))
    win = (state.get("windows") or {}).get("four_year")
    left = days_left(win["end"], now) if win and now is not None else 0
    due = next((n for n in REMIND_DAYS if 0 < left <= n), None)
    if due is not None:   # dated now: still sent when the app was off on the exact day
        out.append((f"four_year:{win['end']}:{due}", _low_text(state, left), now))
    return out
