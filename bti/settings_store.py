import json
import re
from dataclasses import dataclass, fields

from sqlalchemy.orm import Session

from bti.models import BotState, Setting


@dataclass
class AppSettings:
    telegram_bot_token: str = ""          # secret: never returned by the API, only whether it is set
    telegram_chat_id: str = ""            # hidden the same way as the token
    cycle_alert_telegram: bool = False    # Telegram alerts of the Cycle page signals (info only)
    spot_alert_telegram: bool = False     # Telegram alerts of the Spot page: sell targets, DCA levels


SECRET_FIELDS = {"telegram_bot_token", "telegram_chat_id"}
_BOOL_FIELDS = {"cycle_alert_telegram", "spot_alert_telegram"}
_TOKEN_RE = re.compile(r"^\d{5,15}:[A-Za-z0-9_-]{20,64}$")
_CHAT_RE = re.compile(r"^(-?\d{1,20}|@[A-Za-z0-9_]{5,64})$")


def _validate(key: str, value):
    if key in _BOOL_FIELDS:
        if not isinstance(value, bool):
            raise ValueError(f"{key}: harus boolean")
        return value
    if not isinstance(value, str):
        raise ValueError(f"{key}: harus teks")
    value = value.strip()
    if value == "":
        return value   # empty clears the value
    if key == "telegram_bot_token" and not _TOKEN_RE.match(value):
        raise ValueError(f"{key}: format token tidak dikenal (contoh 123456:ABC...)")
    if key == "telegram_chat_id" and not _CHAT_RE.match(value):
        raise ValueError(f"{key}: harus angka (boleh diawali -) atau @nama_channel")
    return value


def load_settings(session: Session) -> AppSettings:
    s = AppSettings()
    names = {f.name for f in fields(AppSettings)}
    for row in session.query(Setting):
        if row.key in names:
            setattr(s, row.key, json.loads(row.value))
    return s


def public_settings(s: AppSettings) -> dict:
    """What the browser may see: secrets replaced by a set/unset flag (the token also shows its last 4 characters)."""
    out = {f.name: getattr(s, f.name) for f in fields(AppSettings) if f.name not in SECRET_FIELDS}
    tok = s.telegram_bot_token
    out["telegram_bot_token_set"] = bool(tok)
    out["telegram_bot_token_hint"] = f"…{tok[-4:]}" if tok else ""
    out["telegram_chat_id_set"] = bool(s.telegram_chat_id)
    return out


def save_settings(session: Session, changes: dict) -> AppSettings:
    names = {f.name for f in fields(AppSettings)}
    clean = {}
    for key, value in changes.items():
        if key not in names:
            raise ValueError(f"{key}: pengaturan tidak dikenal")
        clean[key] = _validate(key, value)
    for key, value in clean.items():
        row = session.get(Setting, key)
        if row is None:
            session.add(Setting(key=key, value=json.dumps(value)))
        else:
            row.value = json.dumps(value)
    session.commit()
    return load_settings(session)


def get_state(session: Session, key: str, default=None):
    row = session.get(BotState, key)
    return default if row is None else json.loads(row.value)


def set_state(session: Session, key: str, value) -> None:
    row = session.get(BotState, key)
    if row is None:
        session.add(BotState(key=key, value=json.dumps(value)))
    else:
        row.value = json.dumps(value)
    session.commit()
