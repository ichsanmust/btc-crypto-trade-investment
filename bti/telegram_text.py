"""Shared shape of the Telegram messages: bold title, blocks separated by a blank line, short note.
Sent with parse_mode HTML, so any text that is not ours goes through escape()."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from html import escape

WIB = timezone(timedelta(hours=7))
MONTHS = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")
PARSE_MODE = "HTML"
APP_NAME = "BTC Crypto Trade and Investment"   # tops every message: the Telegram bot is shared with BTC AI Bot
NOTE = "<i>Info saja, bukan saran investasi.</i>"


def bold(text: str) -> str:
    return f"<b>{escape(text, quote=False)}</b>"


def with_app(html: str) -> str:
    """The app name above a ready message; applied by every sender, so no alert can go out without it."""
    return f"{bold(APP_NAME)}\n{html}"


MINUS = "\u2212"   # the same minus as the web pages


def signed(v: float, spec: str) -> str:
    return format(v, "+" + spec).replace("-", MINUS)


def rupiah(v: float) -> str:
    return (MINUS if v < 0 else "") + f"Rp {abs(v):,.0f}"


def clock(ts: int) -> str:
    return f"{day(ts)} {datetime.fromtimestamp(ts, WIB):%H:%M} WIB"


def day(ts: int) -> str:
    d = datetime.fromtimestamp(ts, WIB)
    return f"{d.day} {MONTHS[d.month - 1]} {d.year}"


def message(title: str, *blocks: list[str], sub: str | None = None) -> str:
    """Block lines are HTML already; title and sub (the line right under the title) are plain text."""
    head = bold(title) + (f"\n{escape(sub, quote=False)}" if sub else "")
    return "\n\n".join([head, *("\n".join(b) for b in blocks), NOTE])
