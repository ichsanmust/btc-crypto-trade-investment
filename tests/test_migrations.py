from sqlalchemy import BigInteger, Float, create_engine, inspect

import bti.models  # noqa: F401
from bti.db import Base, run_migrations

TABLES = {"settings", "bot_state", "users", "user_sessions", "market_candles", "spot_transactions"}


def test_migration_matches_models(tmp_path):
    url = f"sqlite:///{tmp_path / 'm.db'}"
    run_migrations(url)
    insp = inspect(create_engine(url))
    assert set(Base.metadata.tables) == TABLES
    assert set(insp.get_table_names()) - {"alembic_version"} == TABLES
    for name, table in Base.metadata.tables.items():
        assert {c["name"] for c in insp.get_columns(name)} == {c.name for c in table.columns}
    run_migrations(url)  # idempotent


def test_column_types_double_and_bigint():
    for table in Base.metadata.tables.values():
        for c in table.columns:
            assert type(c.type) is not Float, f"{table.name}.{c.name} is single-precision"
            if c.name == "ts" or c.name.endswith("_ts") or c.name == "locked_until":
                assert isinstance(c.type, BigInteger), f"{table.name}.{c.name}"
    src = open("migrations/versions/0001_initial.py").read()
    assert "sa.Float()" not in src and "created_ts', sa.BigInteger()" in src


def test_relative_sqlite_folder_created(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    run_migrations("sqlite:///data/x.db")
    assert (tmp_path / "data" / "x.db").is_file()
