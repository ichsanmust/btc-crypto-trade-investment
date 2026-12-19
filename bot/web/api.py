"""REST API: auth, health, price, settings, Telegram test and the Cycle page data.
Shared objects live on app.state: session_factory, hub, price, cycle, env. No secret is ever returned."""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import asdict
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text

from bot import auth, diagnostics
from bot.auth import LoginFailed, LoginLocked, check_origin, require_user
from bot.settings_store import load_settings, public_settings, save_settings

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


@router.post("/login", dependencies=[Depends(check_origin)])
def post_login(body: LoginBody, request: Request):
    # Sync def on purpose: auth.login holds a threading.Lock around PBKDF2 (runs in the threadpool).
    with request.app.state.session_factory() as s:
        try:
            token = auth.login(s, body.username, body.password, _now())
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
    with request.app.state.session_factory() as s:
        try:
            auth.change_password(s, user, body.old, body.new, _now(), request.cookies.get(auth.COOKIE_NAME))
        except LoginFailed:
            raise HTTPException(400, "password lama salah") from None
        except ValueError as e:
            raise HTTPException(422, f"new: {e}") from None
    return {"ok": True}


# ---- health and price -----------------------------------------------------------
@router.get("/health")
async def get_health(request: Request):
    """Public. Never raises: 503 when the database check fails."""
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
async def get_settings(request: Request):
    with request.app.state.session_factory() as s:
        return public_settings(load_settings(s))


@router.post("/settings", dependencies=mutating)
async def post_settings(request: Request, changes: dict):
    with request.app.state.session_factory() as s:
        try:
            return public_settings(save_settings(s, changes))
        except ValueError as e:
            raise HTTPException(422, str(e)) from None


def _cooldown(request: Request, name: str) -> None:
    last = request.app.state.diag_last
    now = time.monotonic()
    if now - last.get(name, -TEST_COOLDOWN_S) < TEST_COOLDOWN_S:
        raise HTTPException(429, f"tunggu {TEST_COOLDOWN_S} detik sebelum tes lagi")
    last[name] = now


@router.post("/test/telegram", dependencies=mutating)
async def post_test_telegram(request: Request):
    _cooldown(request, "telegram")
    with request.app.state.session_factory() as s:
        st = load_settings(s)
    return await diagnostics.check_telegram(st.telegram_bot_token, st.telegram_chat_id)


# ---- Cycle page (info only) ---------------------------------------------------------
def _cycle(request: Request):
    svc = getattr(request.app.state, "cycle", None)
    if svc is None:
        raise HTTPException(503, "Data Cycle tidak tersedia")
    return svc


@router.get("/cycle/candles", dependencies=authed)
async def get_cycle_candles(request: Request, tf: Literal["1w", "1d", "4h", "1h"] = "1d",
                            before: int | None = None, limit: int = Query(1000, ge=1, le=1500)):
    svc = _cycle(request)
    candles = await asyncio.to_thread(svc.candles, tf, before, limit)
    return [asdict(c) for c in candles]


@router.get("/cycle/state", dependencies=authed)
async def get_cycle_state(request: Request):
    svc = _cycle(request)
    return await asyncio.to_thread(svc.state, _now())


@router.get("/cycle/live", dependencies=authed)
async def get_cycle_live(request: Request, tf: Literal["1w", "1d", "4h", "1h"] = "1d"):
    return await _cycle(request).live(tf, _now())
