import json
import re
from dataclasses import dataclass, fields
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from bti.cycle.sizing import DEFAULT_SIZING
from bti.cycle.source import BASE as BINANCE
from bti.models import BotState, Setting
from bti.spot.indodax import BASE as INDODAX


@dataclass
class AppSettings:
    telegram_bot_token: str = ""          # secret: never returned by the API, only whether it is set
    telegram_chat_id: str = ""            # hidden the same way as the token
    cycle_alert_telegram: bool = False    # Telegram alerts of the Cycle page signals (info only)
    spot_alert_telegram: bool = False     # Telegram alerts of the Spot page: sell targets, DCA levels
    cycle_sizing: dict | None = None      # {"balance": USDT, "long": risk %, "short": risk %}; None = never set
    cycle_view: dict | None = None        # {"mode": ..., "layers": {name: bool}} of the Cycle chart; None = never set
    binance_base_url: str = BINANCE       # replaceable when the domain is blocked; empty = back to the default
    indodax_base_url: str = INDODAX


SECRET_FIELDS = {"telegram_bot_token", "telegram_chat_id"}
_BOOL_FIELDS = {"cycle_alert_telegram", "spot_alert_telegram"}
_ADDRESSES = {"binance_base_url": BINANCE, "indodax_base_url": INDODAX}
ADDRESS_MAX = 200
_TOKEN_RE = re.compile(r"^\d{5,15}:[A-Za-z0-9_-]{20,64}$")
_CHAT_RE = re.compile(r"^(-?\d{1,20}|@[A-Za-z0-9_]{5,64})$")


VIEW_MODES = {"ringkas", "lengkap", "custom"}
_LAYER_RE = re.compile(r"^[a-z0-9]{1,16}$")
SIZING_MAX = {"balance": 1e12, "long": 100, "short": 100}


def _sizing(key: str, value) -> dict:
    if not isinstance(value, dict) or not value or not set(value) <= set(SIZING_MAX):
        raise ValueError(f"{key}: isi saldo, risiko long, atau risiko short")
    for k, v in value.items():
        top = SIZING_MAX[k]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 < v <= top:
            raise ValueError(f"{key}: {'saldo' if k == 'balance' else 'risiko ' + k} harus lebih dari 0"
                             + ("" if k == "balance" else " dan paling besar 100%"))
    return {k: float(v) for k, v in value.items()}


def _view(key: str, value) -> dict:
    layers = value.get("layers") if isinstance(value, dict) else None
    if (not isinstance(layers, dict) or value.get("mode") not in VIEW_MODES or len(layers) > 30
            or not all(_LAYER_RE.match(k) and isinstance(v, bool) for k, v in layers.items())):
        raise ValueError(f"{key}: pilihan layer tidak dikenal")
    return {"mode": value["mode"], "layers": layers}


def _address(key: str, value: str) -> str:
    try:
        u = urlsplit(value)
        ok = u.scheme == "https" and "." in (u.hostname or "") and not (u.username or u.query or u.fragment)
        _ = u.port
    except ValueError:
        ok = False
    if not ok or len(value) > ADDRESS_MAX or not re.fullmatch(r"[!-~]+", value):   # a paste can bring invisible characters
        raise ValueError(f"{key}: harus alamat https://")
    return value.rstrip("/")


def _validate(key: str, value):
    if key == "cycle_sizing":
        return _sizing(key, value)
    if key == "cycle_view":
        return _view(key, value)
    if key in _BOOL_FIELDS:
        if not isinstance(value, bool):
            raise ValueError(f"{key}: harus boolean")
        return value
    if not isinstance(value, str):
        raise ValueError(f"{key}: harus teks")
    value = value.strip()
    if key in _ADDRESSES:
        return _address(key, value or _ADDRESSES[key])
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
    if "cycle_sizing" in clean:   # a page sends only what changed on it: the rest may be newer from another device
        clean["cycle_sizing"] = {**DEFAULT_SIZING, **(load_settings(session).cycle_sizing or {}), **clean["cycle_sizing"]}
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
