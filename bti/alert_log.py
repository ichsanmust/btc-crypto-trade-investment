"""The last Telegram messages and whether they arrived, shown on the Setting page (bot_state `alert_log`)."""
from __future__ import annotations

import re
import threading
from html import unescape

from bti.settings_store import get_state, set_state

KEY = "alert_log"
KEEP = 20
_lock = threading.Lock()   # the alert loops of both pages write here


def title_of(html: str) -> str:
    """First line of a message, without tags."""
    return unescape(re.sub(r"<[^>]+>", "", html.split("\n", 1)[0]))[:120]


def record(sf, html: str, error: str | None, now: int) -> None:
    """Newest first. A message that keeps failing stays one row with its number of tries."""
    title = title_of(html)
    with _lock, sf() as s:
        rows = get_state(s, KEY) or []
        old = next((r for r in rows if r["title"] == title and not r["ok"]), None)
        rows = [r for r in rows if r is not old]
        rows.insert(0, {"ts": now, "title": title, "ok": error is None, "error": error,
                        "tries": (old["tries"] if old else 0) + 1})
        set_state(s, KEY, rows[:KEEP])


def load(s) -> list[dict]:
    return get_state(s, KEY) or []
