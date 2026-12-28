"""Notifier: one-way Telegram messages. Token and chat id are read from the settings table on every
send, so a change on the Setting page applies without a restart."""
import asyncio
import logging
import time
from typing import Callable

import httpx

from bti import alert_log
from bti.diagnostics import provider_message, scrub
from bti.telegram_text import PARSE_MODE, with_app

log = logging.getLogger(__name__)
# httpx logs full request URLs at INFO; the bot token lives in the URL path.
logging.getLogger("httpx").setLevel(logging.WARNING)

API = "https://api.telegram.org"
NOT_SET = "token bot atau chat id belum diisi"


class Notifier:
    def __init__(self, creds: Callable[[], tuple[str, str]], http: httpx.AsyncClient | None = None, sf=None):
        """`sf`: keep the outcome of every send in the alert log (Setting page)."""
        self._creds = creds
        self._http = http
        self._sf = sf

    async def aclose(self) -> None:
        if self._http is not None:
            await self._http.aclose()

    async def send(self, text: str) -> bool:
        """text is Telegram HTML (see bti/telegram_text.py). True only when Telegram accepted the message."""
        error = await self._send(text)
        if self._sf is not None:
            try:
                await asyncio.to_thread(alert_log.record, self._sf, text, error, int(time.time()))
            except Exception:   # the log is extra: the message itself was handled
                log.warning("alert log not written")
        return error is None

    async def _send(self, text: str) -> str | None:
        """None when accepted, otherwise the reason (never holds the token). Never raises into the alert loops."""
        try:
            token, chat_id = await asyncio.to_thread(self._creds)
        except Exception:
            log.warning("telegram send skipped: settings unreadable")
            return "pengaturan tidak terbaca"
        if not token or not chat_id:
            return NOT_SET
        if self._http is None:
            self._http = httpx.AsyncClient(timeout=10)   # kept: one connection for all messages
        data = {"chat_id": chat_id, "text": with_app(text), "parse_mode": PARSE_MODE}
        try:
            resp = await self._http.post(f"{API}/bot{token}/sendMessage", data=data)
        except Exception as e:
            log.warning("telegram send failed: %s: %s", type(e).__name__, str(e).replace(token, "***"))
            return f"Telegram tidak bisa dihubungi ({type(e).__name__})"
        if resp.status_code >= 300:
            log.warning("telegram send failed: HTTP %s", resp.status_code)
            why = scrub(provider_message(resp), token)
            return f"Telegram HTTP {resp.status_code}" + (f": {why}" if why else "")
        return None


def settings_creds(sf) -> Callable[[], tuple[str, str]]:
    def creds() -> tuple[str, str]:
        from bti.settings_store import load_settings

        with sf() as s:
            st = load_settings(s)
        return st.telegram_bot_token, st.telegram_chat_id
    return creds
