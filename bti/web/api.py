"""REST API: auth, health, price, settings, Telegram test and the Cycle page data.
Shared objects live on app.state: session_factory, hub, price, cycle, env. No secret is ever returned."""
from __future__ import annotations

import asyncio
import ipaddress
import logging
import time
from dataclasses import asdict
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text

from bti import alert_log, auth, diagnostics
from bti.auth import IpLocked, LoginFailed, LoginLocked, check_origin, require_user
from bti.cycle.fouryear import LowerLow
from bti.settings_store import load_settings, public_settings, save_settings

log = logging.getLogger(__name__)

TEST_COOLDOWN_S = 5

router = APIRouter(prefix="/api")
authed = [Depends(require_user)]
mutating = [Depends(require_user), Depends(check_origin)]


def _now() -> int:
    return int(time.time())


# ---- auth --------------------------------------------------------------------
class LoginBody(BaseModel):
    username: str
    password: str


class PasswordBody(BaseModel):
    old: str
    new: str


IP_LOCKED = "terlalu banyak percobaan gagal dari alamat ini, coba lagi nanti"


def _client_ip(request: Request) -> str:
    """Limiter key. Behind Caddy this is the real client (uvicorn trusts X-Forwarded-For from 127.0.0.1
    only). IPv6 is keyed by its /64, since one host usually owns a whole /64."""
    host = request.client.host if request.client else "unknown"
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return host
    if addr.version == 6:
        if addr.ipv4_mapped is not None:
            return str(addr.ipv4_mapped)
        return str(ipaddress.ip_network(f"{addr}/64", strict=False))
    return str(addr)


def _ip_guard(request: Request) -> tuple:
    """Cheap early refusal; the authoritative check runs again inside auth's login lock."""
    limiter, ip, now = request.app.state.login_limiter, _client_ip(request), _now()
    if limiter.blocked(ip, now):
        raise HTTPException(429, IP_LOCKED)
    return limiter, ip, now


@router.post("/login", dependencies=[Depends(check_origin)])
def post_login(body: LoginBody, request: Request):
    # Sync def on purpose: auth.login holds a threading.Lock around PBKDF2 (runs in the threadpool).
    limiter, ip, now = _ip_guard(request)
    with request.app.state.session_factory() as s:
        try:
            token = auth.login(s, body.username, body.password, now, limiter=limiter, ip=ip)
        except IpLocked:
            raise HTTPException(429, IP_LOCKED) from None
        except LoginLocked:
            raise HTTPException(429, "login terkunci sementara, coba lagi nanti") from None
        except LoginFailed:
            raise HTTPException(401, "username atau password salah") from None
    resp = JSONResponse({"ok": True})
    auth.set_session_cookie(resp, token, secure=request.app.state.env.cookie_secure)
    return resp


@router.post("/logout", dependencies=[Depends(check_origin)])
def post_logout(request: Request):
    token = request.cookies.get(auth.COOKIE_NAME)
    if token:
        with request.app.state.session_factory() as s:
            auth.logout(s, token)
    resp = JSONResponse({"ok": True})
    auth.clear_session_cookie(resp)
    return resp


@router.post("/password", dependencies=[Depends(check_origin)])
def post_password(body: PasswordBody, request: Request, user=Depends(require_user)):
    limiter, ip, now = _ip_guard(request)
    with request.app.state.session_factory() as s:
        try:
            auth.change_password(s, user, body.old, body.new, now, request.cookies.get(auth.COOKIE_NAME),
                                 limiter=limiter, ip=ip)
        except IpLocked:
            raise HTTPException(429, IP_LOCKED) from None
        except LoginFailed:
            raise HTTPException(400, "password lama salah") from None
        except ValueError as e:
            raise HTTPException(422, f"new: {e}") from None
    return {"ok": True}


# ---- health and price -----------------------------------------------------------
@router.get("/health")
def get_health(request: Request):
    """Public. Never raises: 503 when the database check fails. A plain def, like every route here that reads the
    database directly: it runs in the threadpool, so a slow database does not hold up the other requests."""
    st = request.app.state
    try:
        with st.session_factory() as s:
            s.execute(text("SELECT 1"))
        db = True
    except Exception:
        log.warning("health: database check failed")
        db = False
    body = {"status": "degraded", "feed_connected": None, "last_tick_age_s": None}
    if st.price is not None:
        body.update(st.price.health())
    body["db"] = db
    if not db:
        body["status"] = "degraded"
    return JSONResponse(body, status_code=200 if db else 503)


@router.get("/price", dependencies=authed)
async def get_price(request: Request):
    price = request.app.state.price
    if price is None:
        return {"price": None, "base24": None, "status": "degraded", "feed_connected": False, "last_tick_age_s": None}
    return price.snapshot()


# ---- settings ----------------------------------------------------------------
@router.get("/settings", dependencies=authed)
def get_settings(request: Request):
    with request.app.state.session_factory() as s:
        return public_settings(load_settings(s))


@router.post("/settings", dependencies=mutating)
def post_settings(request: Request, changes: dict):
    with request.app.state.session_factory() as s:
        try:
            saved = save_settings(s, changes)
        except ValueError as e:
            raise HTTPException(422, str(e)) from None
    request.app.state.addresses.apply(saved)
    return public_settings(saved)


def _cooldown(request: Request, name: str) -> None:
    last = request.app.state.diag_last
    now = time.monotonic()
    if now - last.get(name, -TEST_COOLDOWN_S) < TEST_COOLDOWN_S:
        raise HTTPException(429, f"tunggu {TEST_COOLDOWN_S} detik sebelum tes lagi")
    last[name] = now


@router.post("/test/telegram", dependencies=mutating)
async def post_test_telegram(request: Request):
    _cooldown(request, "telegram")

    def read():
        with request.app.state.session_factory() as s:
            return load_settings(s)
    st = await asyncio.to_thread(read)
    return await diagnostics.check_telegram(st.telegram_bot_token, st.telegram_chat_id)


@router.get("/alerts", dependencies=authed)
def get_alerts(request: Request):
    """Last Telegram messages with their outcome, and when each data source last answered."""
    st = request.app.state
    with st.session_factory() as s:
        rows = alert_log.load(s)
    return {"log": rows, "data": {"binance": getattr(st.cycle, "last_ok", None),
                                  "indodax": getattr(st.spot_market, "last_ok", None)}}


# ---- Cycle page (info only) ---------------------------------------------------------
def _cycle(request: Request):
    svc = getattr(request.app.state, "cycle", None)
    if svc is None:
        raise HTTPException(503, "Data Cycle tidak tersedia")
    return svc


@router.get("/cycle/candles", dependencies=authed)
async def get_cycle_candles(request: Request, tf: Literal["1w", "1d", "4h", "1h"] = "1d",
                            before: int | None = Query(default=None, ge=0, le=4_102_444_800), limit: int = Query(1000, ge=1, le=1500)):
    svc = _cycle(request)
    candles = await asyncio.to_thread(svc.candles, tf, before, limit)
    return [asdict(c) for c in candles]


@router.get("/cycle/state", dependencies=authed)
async def get_cycle_state(request: Request):
    svc = _cycle(request)
    return await asyncio.to_thread(svc.state, _now())


class LowBody(BaseModel):
    date: date
    confirmed: bool = False   # set after the owner confirmed a day that is not the lowest one


@router.get("/cycle/four-year", dependencies=authed)
async def get_four_year(request: Request):
    return await asyncio.to_thread(_cycle(request).four_year, _now())


@router.post("/cycle/four-year", status_code=201, dependencies=mutating)
async def add_four_year(request: Request, body: LowBody):
    svc = _cycle(request)
    try:
        await asyncio.to_thread(svc.add_low, body.date.isoformat(), body.confirmed)
    except LowerLow as e:
        raise HTTPException(409, str(e)) from None
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    return await asyncio.to_thread(svc.four_year, _now())


@router.delete("/cycle/four-year/{day}", dependencies=mutating)
async def remove_four_year(request: Request, day: date):
    svc = _cycle(request)
    if not await asyncio.to_thread(svc.remove_low, day.isoformat()):
        raise HTTPException(404, "4-year low itu tidak ada atau bawaan aplikasi.")
    return await asyncio.to_thread(svc.four_year, _now())


@router.get("/cycle/live", dependencies=authed)
async def get_cycle_live(request: Request, tf: Literal["1w", "1d", "4h", "1h"] = "1d"):
    return await _cycle(request).live_page(tf, _now())
