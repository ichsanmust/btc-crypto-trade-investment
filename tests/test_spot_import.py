import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa

from bti.db import make_engine, make_session_factory
from bti.models import SpotTransaction

spec = importlib.util.spec_from_file_location(
    "import_spot", Path(__file__).resolve().parent.parent / "scripts" / "import_spot_from_scanner.py")
imp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(imp)

SCANNER_DDL = """CREATE TABLE spot_transactions (
  id INTEGER PRIMARY KEY, user_id INTEGER, symbol VARCHAR(24), base_asset VARCHAR(16), quote_asset VARCHAR(16),
  side VARCHAR(8), executed_at DATETIME, price_idr NUMERIC(24,4), quantity NUMERIC(24,10),
  total_idr NUMERIC(24,2), fee_idr NUMERIC(20,2), exchange VARCHAR(32), notes TEXT,
  created_at DATETIME, updated_at DATETIME)"""


def make_source(tmp_path, rows):
    url = f"sqlite:///{tmp_path / 'scanner.db'}"
    e = sa.create_engine(url)
    with e.begin() as c:
        c.execute(sa.text(SCANNER_DDL))
        for r in rows:
            c.execute(sa.text(
                "INSERT INTO spot_transactions (symbol, side, executed_at, price_idr, quantity, total_idr, fee_idr,"
                " exchange, notes) VALUES (:symbol, :side, :at, :price, :qty, :total, :fee, 'indodax', :notes)"), r)
    e.dispose()
    return url


ROWS = [
    {"symbol": "BTCIDR", "side": "BUY", "at": "2026-11-15 02:02:00", "price": 1_500_000_000,
     "qty": 0.002, "total": 3_000_000, "fee": 6_633, "notes": " DCA "},
    {"symbol": "ETHIDR", "side": "BUY", "at": "2026-11-16 00:00:00", "price": 50_000_000,
     "qty": 0.1, "total": 5_000_000, "fee": 0, "notes": None},
    {"symbol": "BTCIDR", "side": "SELL", "at": "2026-11-20 13:41:00", "price": 1_600_000_000,
     "qty": 0.001, "total": 1_600_000, "fee": 4_000, "notes": ""},
]


def target_rows(url):
    e = make_engine(url)
    with make_session_factory(e)() as s:
        rows = s.query(SpotTransaction).order_by(SpotTransaction.executed_ts).all()
    e.dispose()
    return rows


def test_dry_run_writes_nothing(tmp_path):
    src = make_source(tmp_path, ROWS)
    tgt = f"sqlite:///{tmp_path / 'app.db'}"
    lines = []
    assert imp.run(src, tgt, apply=False, now=1, out=lines.append) == 0
    assert target_rows(tgt) == []
    assert "akan disalin: 2" in lines[0] and "WIB" in lines[1]


def test_apply_copies_btc_only_as_utc_and_is_idempotent(tmp_path):
    src = make_source(tmp_path, ROWS)
    tgt = f"sqlite:///{tmp_path / 'app.db'}"
    assert imp.run(src, tgt, apply=True, now=1, out=lambda *_: None) == 0
    rows = target_rows(tgt)
    assert [r.side for r in rows] == ["BUY", "SELL"]
    assert rows[0].executed_ts == 1_794_708_120      # 2026-11-15 02:02 UTC (naive source = UTC)
    assert float(rows[0].fee_idr) == 6_633 and rows[0].exchange == "INDODAX" and rows[0].notes == "DCA"
    assert rows[1].notes is None
    # the scanner stores amounts before the fee; here a BUY has the BTC received and a SELL the rupiah received
    assert [float(r.total_idr) for r in rows] == [2_993_367, 1_596_000]
    assert [float(r.quantity) for r in rows] == [pytest.approx(2_993_367 / 1_500_000_000), 0.001]
    lines = []
    assert imp.run(src, tgt, apply=True, now=2, out=lines.append) == 0
    assert "akan disalin: 0" in lines[0] and len(target_rows(tgt)) == 2


def test_refuses_ledger_that_oversells(tmp_path):
    bad = [dict(ROWS[2], qty=0.01)]   # a SELL with nothing bought
    src = make_source(tmp_path, bad)
    tgt = f"sqlite:///{tmp_path / 'app.db'}"
    lines = []
    assert imp.run(src, tgt, apply=True, now=1, out=lines.append) == 1
    assert "melebihi saldo" in lines[0] and target_rows(tgt) == []


def test_url_from_env_file(tmp_path):
    p = tmp_path / ".env"
    p.write_text("APP_PORT=8001\nDATABASE_URL='mysql+pymysql://u:p@h/db'\n")
    assert imp.url_from_env_file(p) == "mysql+pymysql://u:p@h/db"
