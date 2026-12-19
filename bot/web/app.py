"""FastAPI app: pages (behind login), /static, REST API and /ws; the lifespan runs the price feed and
the Cycle sync."""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.responses import FileResponse, RedirectResponse

from fastapi.staticfiles import StaticFiles

from bot.auth import require_user
from bot.web import api, ws

STATIC = Path(__file__).resolve().parent / "static"
PAGES = {"/cycle": "cycle", "/settings": "settings"}
APP_NAME = "BTC Crypto Trade and Investment"


def _page_route(name: str):
    async def page():
        return FileResponse(STATIC / f"{name}.html")
    return page


async def _home():
    return RedirectResponse("/cycle", status_code=302)


def create_app(session_factory, hub, env, price=None, cycle=None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        for svc in (price, cycle):
            if svc is not None:
                await svc.start()
        try:
            yield
        finally:
            for svc in (cycle, price):
                if svc is not None:
                    await svc.stop()

    app = FastAPI(title=APP_NAME, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.session_factory = session_factory
    app.state.hub = hub
    app.state.price = price
    app.state.cycle = cycle
    app.state.env = env
    app.state.diag_last = {}  # connection-test cooldowns (Setting page)

    app.add_api_route("/", _home, methods=["GET"], include_in_schema=False, dependencies=[Depends(require_user)])
    for route, name in PAGES.items():
        app.add_api_route(route, _page_route(name), methods=["GET"], include_in_schema=False,
                          dependencies=[Depends(require_user)])
    app.add_api_route("/login", _page_route("login"), methods=["GET"], include_in_schema=False)
    app.mount("/static", StaticFiles(directory=STATIC, check_dir=False), name="static")
    app.include_router(api.router)
    app.include_router(ws.router)
    return app
