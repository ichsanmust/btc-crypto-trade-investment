import pytest

from bti.settings_store import AppSettings, get_state, load_settings, public_settings, save_settings, set_state

TOKEN = "123456789:AAH-SECRET-TOKEN-abcdefghijklmnop"


def test_defaults(session):
    assert load_settings(session) == AppSettings()


def test_save_reload_and_validation(session):
    save_settings(session, {"telegram_bot_token": f"  {TOKEN} ", "telegram_chat_id": "-1001234", "cycle_alert_telegram": True})
    s = load_settings(session)
    assert (s.telegram_bot_token, s.telegram_chat_id, s.cycle_alert_telegram) == (TOKEN, "-1001234", True)
    save_settings(session, {"telegram_chat_id": "@my_channel"})
    with pytest.raises(ValueError, match="cycle_alert_telegram"):
        save_settings(session, {"cycle_alert_telegram": "yes"})
    with pytest.raises(ValueError, match="telegram_chat_id"):
        save_settings(session, {"telegram_chat_id": "12 34"})
    with pytest.raises(ValueError, match="telegram_bot_token"):
        save_settings(session, {"telegram_bot_token": 123})
    with pytest.raises(ValueError, match="pengaturan tidak dikenal"):
        save_settings(session, {"max_leverage": 5})
    assert load_settings(session).telegram_chat_id == "@my_channel"


def test_public_settings_hide_token_and_chat_id():
    out = public_settings(AppSettings(telegram_bot_token=TOKEN, telegram_chat_id="-1009876"))
    assert "telegram_bot_token" not in out and TOKEN not in str(out)
    assert "telegram_chat_id" not in out and "1009876" not in str(out)
    assert out["telegram_chat_id_set"] is True and public_settings(AppSettings())["telegram_chat_id_set"] is False
    assert out["telegram_bot_token_set"] is True and out["telegram_bot_token_hint"] == "…mnop"


def test_state(session):
    assert get_state(session, "x", 7) == 7
    set_state(session, "x", {"a": 1})
    set_state(session, "x", [1, 2])
    assert get_state(session, "x") == [1, 2]
