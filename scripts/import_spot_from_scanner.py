"""One-off: copy the BTCIDR spot transactions from the mexc-ai-setup-scanner database into this app.

    .venv/bin/python scripts/import_spot_from_scanner.py            # show the plan only
    .venv/bin/python scripts/import_spot_from_scanner.py --apply    # copy

The source is read with SELECT only. Its URL comes from DATABASE_URL in the scanner's .env
(--source-env, default ../mexc-ai-setup-scanner/.env) so no password goes on the command line;
--source-url overrides it. The target is this app's DATABASE_URL (.env). Rows already present
(same time, side, price and quantity) are skipped, and the merged ledger must pass check_ledger."""
from __future__ import annotations

import argparse
import sys
import time
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import sqlalchemy as sa  # noqa: E402

from bti.config import get_env  # noqa: E402
from bti.db import make_engine, make_session_factory, run_migrations  # noqa: E402
from bti.models import SpotTransaction  # noqa: E402
from bti.spot.calc import LedgerError, check_ledger  # noqa: E402

DEFAULT_SOURCE_ENV = ROOT.parent / "mexc-ai-setup-scanner" / ".env"
SOURCE_SQL = sa.text(
    "SELECT id, side, executed_at, price_idr, quantity, total_idr, fee_idr, exchange, notes "
    "FROM spot_transactions WHERE UPPER(symbol) = 'BTCIDR' ORDER BY executed_at, id")


def url_from_env_file(path: Path) -> str:
    for line in path.read_text().splitlines():
        if line.strip().startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit(f"DATABASE_URL tidak ada di {path}")


def to_unix(value) -> int:
    """Scanner stores naive UTC datetimes (SQLite may hand back a string)."""
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return int(value.timestamp())


def key(ts: int, side: str, price, qty) -> tuple:
    return ts, side.upper(), Decimal(str(price)).quantize(Decimal("0.0001")), \
        Decimal(str(qty)).quantize(Decimal("0.0000000001"))


def net_amounts(r: dict) -> tuple[Decimal, Decimal]:
    """Quantity and nominal after the fee. The scanner stores both before it; here a BUY holds the BTC received
    and a SELL the rupiah received (see docs/superpowers/fixes/2026-12-23-spot-setelah-fee.md)."""
    qty, fee = Decimal(str(r["quantity"])), Decimal(str(r["fee_idr"] or 0))
    total = (Decimal(str(r["total_idr"])) - fee).quantize(Decimal("0.01"))
    if str(r["side"]).upper() == "BUY" and fee > 0:
        qty = total / Decimal(str(r["price_idr"]))
    return qty.quantize(Decimal("0.0000000001"), rounding=ROUND_HALF_UP), total


def read_source(url: str) -> list[dict]:
    engine = sa.create_engine(url)
    try:
        with engine.connect() as c:
            return [dict(r._mapping) for r in c.execute(SOURCE_SQL)]
    finally:
        engine.dispose()


def plan(source_rows: list[dict], existing: list[SpotTransaction], now: int) -> list[SpotTransaction]:
    have = {key(t.executed_ts, t.side, t.price_idr, t.quantity) for t in existing}
    new = []
    for r in source_rows:
        ts = to_unix(r["executed_at"])
        qty, total = net_amounts(r)
        if key(ts, r["side"], r["price_idr"], qty) in have:
            continue
        new.append(SpotTransaction(
            side=str(r["side"]).upper(), executed_ts=ts,
            price_idr=Decimal(str(r["price_idr"])).quantize(Decimal("0.0001")),
            quantity=qty, total_idr=total,
            fee_idr=Decimal(str(r["fee_idr"] or 0)).quantize(Decimal("0.01")),
            exchange=(r["exchange"] or "INDODAX").strip().upper()[:32] or "INDODAX",
            notes=(r["notes"] or "").strip() or None,
            created_ts=now, updated_ts=now))
    return new


def run(source_url: str, target_url: str, apply: bool, now: int | None = None, out=print) -> int:
    now = int(time.time()) if now is None else now
    source_rows = read_source(source_url)
    run_migrations(target_url)
    engine = make_engine(target_url)
    try:
        with make_session_factory(engine)() as s:
            existing = s.query(SpotTransaction).all()
            new = plan(source_rows, existing, now)
            try:
                check_ledger([*existing, *new])
            except LedgerError as e:
                out(f"dibatalkan: {e} (ts {e.tx.executed_ts})")
                return 1
            out(f"sumber: {len(source_rows)} transaksi BTCIDR; sudah ada: {len(source_rows) - len(new)}; "
                f"akan disalin: {len(new)}")
            for t in new:
                when = datetime.fromtimestamp(t.executed_ts + 7 * 3600, timezone.utc).strftime("%Y-%m-%d %H:%M")
                out(f"  {when} WIB  {t.side:<4}  {t.quantity} BTC @ Rp {t.price_idr:,.0f}  fee Rp {t.fee_idr:,.0f}")
            if not apply:
                out("belum disalin: jalankan lagi dengan --apply")
                return 0
            s.add_all(new)
            s.commit()
            out(f"{len(new)} transaksi disalin")
            return 0
    finally:
        engine.dispose()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--source-env", type=Path, default=DEFAULT_SOURCE_ENV)
    ap.add_argument("--source-url")
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    source = a.source_url or url_from_env_file(a.source_env)
    return run(source, get_env().database_url, a.apply)


if __name__ == "__main__":
    sys.exit(main())
