from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


class Base(DeclarativeBase):
    pass


def make_engine(url: str, **kwargs):
    if url.startswith("sqlite:///") and not url.startswith("sqlite:////"):
        Path(url[len("sqlite:///"):]).parent.mkdir(parents=True, exist_ok=True)
    return create_engine(url, future=True, pool_pre_ping=not url.startswith("sqlite"), **kwargs)


def make_session_factory(engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, expire_on_commit=False)


def init_db(engine, now: int | None = None) -> None:
    """Tests/dev only: create_all."""
    import bti.models  # noqa: F401

    Base.metadata.create_all(engine)


def run_migrations(url: str, now: int | None = None) -> None:
    """alembic upgrade head. `now` is accepted for older callers and unused (nothing to seed)."""
    from alembic import command
    from alembic.config import Config

    make_engine(url).dispose()   # creates the folder of a relative SQLite file
    root = Path(__file__).resolve().parent.parent
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(cfg, "head")
