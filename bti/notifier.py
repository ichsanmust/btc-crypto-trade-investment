"""Notifier: one-way Telegram messages. Token and chat id are read from the settings table on every
send, so a change on the Setting page applies without a restart."""
import logging
from typing import Callable

import httpx

from bti.telegram_text import PARSE_MODE, with_app

log = logging.getLogger(__name__)
# httpx logs full request URLs at INFO; the bot token lives in the URL path.
logging.getLogger("httpx").setLevel(logging.WARNING)

API = "https://api.telegram.org"


class Notifier:
    def __init__(self, creds: Callable[[], tuple[str, str]], http: httpx.AsyncClient | None = None):
        self._creds = creds
        self._http = http

    async def send(self, text: str) -> bool:
        """text is Telegram HTML (see bti/telegram_text.py). True only when Telegram accepted the message."""
        try:
            token, chat_id = self._creds()
        except Exception:
            log.warning("telegram send skipped: settings unreadable")
            return False
        if not token or not chat_id:
            return False
        url = f"{API}/bot{token}/sendMessage"
        data = {"chat_id": chat_id, "text": with_app(text), "parse_mode": PARSE_MODE}
        try:
            if self._http is not None:
                resp = await self._http.post(url, data=data)
            else:
                async with httpx.AsyncClient(timeout=10) as http:
                    resp = await http.post(url, data=data)
            if resp.status_code >= 300:
                log.warning("telegram send failed: HTTP %s", resp.status_code)
                return False
            return True
        except Exception as e:  # never raise into the Cycle loop
            log.warning("telegram send failed: %s: %s", type(e).__name__, str(e).replace(token, "***"))
            return False


def settings_creds(sf) -> Callable[[], tuple[str, str]]:
    def creds() -> tuple[str, str]:
        from bti.settings_store import load_settings

        with sf() as s:
            st = load_settings(s)
        return st.telegram_bot_token, st.telegram_chat_id
    return creds
