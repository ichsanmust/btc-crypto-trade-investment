"""python -m bot: migrate, assemble the components, serve the web app (one worker)."""
import logging

import uvicorn
from fastapi import FastAPI
from sqlalchemy.orm import Session

from bot.config import Env, get_env
from bot.cycle.service import CycleService
from bot.cycle.source import BinanceKlines
from bot.db import make_engine, make_session_factory, run_migrations
from bot.events import EventHub
from bot.models import User
from bot.notifier import Notifier, settings_creds
from bot.price import PriceFeed
from bot.web.app import create_app

log = logging.getLogger("bot")


def startup_warnings(s: Session) -> list[str]:
    """Configuration gaps worth a log line at startup. Never names secret values."""
    out = []
    if s.query(User).count() == 0:
        out.append("belum ada user login: jalankan python -m bot.cli set-password --username <nama>")
    return out


def build_app(env: Env) -> FastAPI:
    run_migrations(env.database_url)
    sf = make_session_factory(make_engine(env.database_url))
    with sf() as s:
        for msg in startup_warnings(s):
            log.warning(msg)
    hub = EventHub()
    price = PriceFeed(hub)
    cycle = CycleService(sf, BinanceKlines(), notifier=Notifier(settings_creds(sf)))
    return create_app(sf, hub, env, price=price, cycle=cycle)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    env = get_env()
    app = build_app(env)
    uvicorn.run(app, host=env.app_host, port=env.app_port, workers=1, proxy_headers=True,
                forwarded_allow_ips="127.0.0.1")


if __name__ == "__main__":
    main()
