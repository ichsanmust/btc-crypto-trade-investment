import httpx

from bot.notifier import Notifier, settings_creds
from bot.settings_store import save_settings

TOKEN = "123456789:AAH-SECRET-TOKEN-abcdefghijklmnop"


async def test_send_reads_settings_each_time(session_factory):
    sent = []

    def handler(req):
        sent.append(req)
        return httpx.Response(200, json={"ok": True})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        n = Notifier(settings_creds(session_factory), http=http)
        await n.send("a")          # nothing configured: skipped
        assert sent == []
        with session_factory() as s:
            save_settings(s, {"telegram_bot_token": TOKEN, "telegram_chat_id": "42"})
        await n.send("b")
    assert len(sent) == 1 and TOKEN in str(sent[0].url) and b"chat_id=42" in sent[0].content


async def test_send_never_raises_and_scrubs(caplog):
    def handler(req):
        raise httpx.ConnectError(f"boom {TOKEN}")
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        await Notifier(lambda: (TOKEN, "1"), http=http).send("x")
    assert TOKEN not in caplog.text
