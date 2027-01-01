"""FastAPI app: pages (behind login), /static, REST API and /ws; the lifespan runs the price feed and
the Cycle sync."""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse

from fastapi.staticfiles import StaticFiles

from bti.addresses import Addresses
from bti.auth import IpLimiter, require_user
from bti.spot.indodax import Indodax
from bti.web import api, spot_api, ws

STATIC = Path(__file__).resolve().parent / "static"
PAGES = {"/cycle": "cycle", "/spot": "spot", "/settings": "settings"}
APP_NAME = "BTC Crypto Trade and Investment"


_BASE_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"same-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
    (b"cross-origin-opener-policy", b"same-origin"),
    (b"cache-control", b"no-cache"),   # ask again each time (304 when unchanged): no old scripts after a deploy
]
HSTS = (b"strict-transport-security", b"max-age=31536000")


def _csp(host: str) -> bytes:
    """Same-origin only. Inline styles are allowed (the chart library and page JS set style attributes);
    scripts are not. The WebSocket hosts are spelled out for browsers whose 'self' skips ws:/wss:."""
    return ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            f"connect-src 'self' ws://{host} wss://{host}; object-src 'none'; base-uri 'none'; "
            "form-action 'self'; frame-ancestors 'none'").encode("latin-1")


class SecurityHeaders:
    """Pure ASGI middleware: adds security headers to every HTTP response (spec: audit 2026-12-19).
    HSTS only when COOKIE_SECURE=true, i.e. the site is served over HTTPS."""

    def __init__(self, app, hsts: bool):
        self.app = app
        self.hsts = hsts

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        host = next((v.decode("latin-1") for k, v in scope["headers"] if k == b"host"), "")
        host = "".join(ch for ch in host if ch.isalnum() or ch in ".-:[]")  # never echo junk into CSP
        extra = [*_BASE_HEADERS, (b"content-security-policy", _csp(host))]
        if self.hsts:
            extra.append(HSTS)

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                names = {k.lower() for k, _ in message.get("headers", [])}
                message["headers"] = list(message.get("headers", [])) + [h for h in extra if h[0] not in names]
            await send(message)

        await self.app(scope, receive, send_with_headers)


def _page_route(name: str):
    async def page():
        return FileResponse(STATIC / f"{name}.html")
    return page


async def _home():
    return RedirectResponse("/cycle", status_code=302)


FIELDS = {"executed_at": "Waktu", "price_idr": "Harga", "quantity": "Jumlah BTC", "total_idr": "Nominal", "fee_idr": "Fee",
          "exchange": "Exchange", "notes": "Catatan", "amount_idr": "Nominal", "target_idr": "Harga target",
          "target_pct": "Persen untung", "start_date": "Tanggal mulai", "date": "Tanggal", "side": "Jenis",
          "pair_buy_ids": "BUY yang dijual"}


def _why(err: dict) -> str:
    kind, ctx = err["type"], err.get("ctx") or {}
    if kind == "value_error":
        return str(ctx.get("error") or "isian tidak valid")
    if kind == "missing":
        return "wajib diisi"
    if kind == "greater_than":
        return "harus lebih dari 0"
    if kind == "greater_than_equal":
        return "terlalu kecil"
    if kind in ("less_than", "less_than_equal", "finite_number"):
        return "terlalu besar"
    if kind in ("string_too_long", "too_long"):
        return "terlalu panjang"
    return "isian tidak valid"


async def _invalid(request, exc: RequestValidationError) -> JSONResponse:
    """One readable sentence. FastAPI's own answer repeats the input, which fails on numbers like 1e999."""
    err = exc.errors()[0]
    name = next((FIELDS[p] for p in reversed(err["loc"]) if p in FIELDS), None)
    why = _why(err)
    text = why if err["type"] == "value_error" or name is None else f"{name} {why}"
    return JSONResponse({"detail": text[:1].upper() + text[1:] + ("" if text.endswith(".") else ".")}, status_code=422)


def create_app(session_factory, hub, env, price=None, cycle=None, spot_market=None, spot_alerts=None,
               watch=None, notifier=None, addresses=None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        for svc in (price, cycle, spot_alerts, watch):
            if svc is not None:
                await svc.start()
        try:
            yield
        finally:
            for svc in (watch, spot_alerts, cycle, price):
                if svc is not None:
                    await svc.stop()
            for client in (app.state.spot_market, notifier):   # after the loops that use them
                if client is not None:
                    await client.aclose()

    app = FastAPI(title=APP_NAME, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.session_factory = session_factory
    app.state.hub = hub
    app.state.price = price
    app.state.cycle = cycle
    app.state.spot_market = spot_market or Indodax()
    app.state.addresses = addresses or Addresses()
    app.state.env = env
    app.state.login_limiter = IpLimiter()  # failed /api/login and /api/password per client IP
    app.state.diag_last = {}  # connection-test cooldowns (Setting page)

    app.add_api_route("/", _home, methods=["GET"], include_in_schema=False, dependencies=[Depends(require_user)])
    for route, name in PAGES.items():
        app.add_api_route(route, _page_route(name), methods=["GET"], include_in_schema=False,
                          dependencies=[Depends(require_user)])
    app.add_api_route("/login", _page_route("login"), methods=["GET"], include_in_schema=False)
    app.mount("/static", StaticFiles(directory=STATIC, check_dir=False), name="static")
    app.include_router(api.router)
    app.include_router(spot_api.router)
    app.include_router(ws.router)
    app.add_exception_handler(RequestValidationError, _invalid)
    app.add_middleware(SecurityHeaders, hsts=env.cookie_secure)
    return app
