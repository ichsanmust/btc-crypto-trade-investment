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


def test_cycle_sizing_and_view_are_checked(session):
    ok = {"balance": 500, "long": 1.5, "short": 0.5}
    assert save_settings(session, {"cycle_sizing": ok}).cycle_sizing == ok
    for bad in ({"balance": 0, "long": 1, "short": 1}, {}, {**ok, "long": 101}, {**ok, "long": True}, 5,
                {**ok, "short": float("nan")}, {**ok, "x": 1}):
        with pytest.raises(ValueError, match="cycle_sizing"):
            save_settings(session, {"cycle_sizing": bad})
    # only what changed is sent: the rest stays as another device saved it
    assert save_settings(session, {"cycle_sizing": {"long": 3}}).cycle_sizing == {**ok, "long": 3}
    view = {"mode": "custom", "layers": {"dcl": True, "wcl": False}}
    assert save_settings(session, {"cycle_view": view}).cycle_view == view
    for bad in ({"mode": "x", "layers": {}}, {"mode": "custom"}, {"mode": "custom", "layers": {"dcl": 1}}, []):
        with pytest.raises(ValueError, match="cycle_view"):
            save_settings(session, {"cycle_view": bad})


def test_data_addresses_are_checked_and_empty_means_the_default(session):
    assert public_settings(AppSettings())["binance_base_url"] == "https://data-api.binance.vision"
    assert public_settings(AppSettings())["indodax_base_url"] == "https://indodax.com"
    s = save_settings(session, {"binance_base_url": " https://api.binance.com/ ", "indodax_base_url": "https://idx.example.com"})
    assert (s.binance_base_url, s.indodax_base_url) == ("https://api.binance.com", "https://idx.example.com")
    for bad in ("http://api.binance.com", "api.binance.com", "https://", "https://localhost", "https://u:p@x.com", "https://x.com?a=1",
                "https://x.com#a", "https://x .com", "https://x.com\u200b", "https://x.com:abc", "https://" + "a" * 200 + ".com", 5):
        with pytest.raises(ValueError, match="binance_base_url"):
            save_settings(session, {"binance_base_url": bad})
    s = save_settings(session, {"binance_base_url": "", "indodax_base_url": " "})
    assert (s.binance_base_url, s.indodax_base_url) == ("https://data-api.binance.vision", "https://indodax.com")
