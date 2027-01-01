"""python -m bti: migrate, assemble the components, serve the web app (one worker)."""
import logging

import uvicorn
from fastapi import FastAPI
from sqlalchemy.orm import Session

from bti.addresses import Addresses
from bti.config import Env, get_env
from bti.cycle.service import CycleService
from bti.cycle.source import BinanceKlines
from bti.db import make_engine, make_session_factory, run_migrations
from bti.events import EventHub
from bti.models import User
from bti.notifier import Notifier, settings_creds
from bti.price import PriceFeed
from bti.settings_store import load_settings
from bti.spot.alerts import SpotAlerts
from bti.spot.indodax import Indodax
from bti.watch import DataWatch
from bti.web.app import create_app

log = logging.getLogger("bti")


def startup_warnings(s: Session) -> list[str]:
    """Configuration gaps worth a log line at startup. Never names secret values."""
    out = []
    if s.query(User).count() == 0:
        out.append("belum ada user login: jalankan python -m bti.cli set-password --username <nama>")
    return out


def build_app(env: Env) -> FastAPI:
    run_migrations(env.database_url)
    sf = make_session_factory(make_engine(env.database_url))
    with sf() as s:
        for msg in startup_warnings(s):
            log.warning(msg)
        addresses = Addresses(load_settings(s))
    hub = EventHub()
    price = PriceFeed(hub, base=addresses.binance)
    notifier = Notifier(settings_creds(sf), sf=sf)
    cycle = CycleService(sf, BinanceKlines(base=addresses.binance), notifier=notifier)
    market = Indodax(base=addresses.indodax)   # shared: the page and the alerts use one cached ticker
    return create_app(sf, hub, env, price=price, cycle=cycle, spot_market=market,
                      spot_alerts=SpotAlerts(sf, market, notifier),
                      watch=DataWatch(sf, cycle, market, notifier), notifier=notifier, addresses=addresses)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    env = get_env()
    app = build_app(env)
    uvicorn.run(app, host=env.app_host, port=env.app_port, workers=1, proxy_headers=True,
                forwarded_allow_ips="127.0.0.1")


if __name__ == "__main__":
    main()
