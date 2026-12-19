"""Spot ledger storage: list/get/create/update/delete of `spot_transactions`. Every change is checked
against the whole ledger first (`check_ledger`), so a SELL can never exceed the BTC held at that time."""
from __future__ import annotations

import time
from decimal import ROUND_HALF_UP, Decimal
from types import SimpleNamespace

from sqlalchemy import select
from sqlalchemy.orm import Session

from bti.models import SpotTransaction
from bti.spot.calc import check_ledger

NEED_AMOUNT = "Isi salah satu: nominal Rp atau jumlah BTC."
NEED_POSITIVE = "Jumlah BTC dan nominal Rp harus lebih dari 0."
P4, P10, P2 = Decimal("0.0001"), Decimal("0.0000000001"), Decimal("0.01")


class TxError(ValueError):
    """Invalid input for a transaction (the API answers 422)."""


def _q(v, step: Decimal) -> Decimal:
    return Decimal(str(v)).quantize(step, rounding=ROUND_HALF_UP)


def _exchange(v: str | None) -> str:
    return (v or "").strip().upper()[:32] or "INDODAX"


def _notes(v: str | None) -> str | None:
    return (v or "").strip() or None


def _view(row: SpotTransaction) -> SimpleNamespace:
    return SimpleNamespace(
        id=row.id, side=row.side, executed_ts=row.executed_ts, price_idr=row.price_idr, quantity=row.quantity,
        total_idr=row.total_idr, fee_idr=row.fee_idr, exchange=row.exchange, notes=row.notes,
    )


def all_rows(s: Session) -> list[SpotTransaction]:
    return list(s.scalars(select(SpotTransaction)))


def list_tx(s: Session, side: str | None = None) -> list[SpotTransaction]:
    q = select(SpotTransaction).order_by(SpotTransaction.executed_ts.desc(), SpotTransaction.id.desc())
    if side and side.upper() in ("BUY", "SELL"):
        q = q.where(SpotTransaction.side == side.upper())
    return list(s.scalars(q))


def get(s: Session, tx_id: int) -> SpotTransaction | None:
    return s.get(SpotTransaction, tx_id)


def _amounts(price, qty, total) -> tuple[Decimal, Decimal, Decimal]:
    price = _q(price, P4)
    if price <= 0:
        raise TxError("Harga harus lebih dari 0.")
    if qty is None and total is None:
        raise TxError(NEED_AMOUNT)
    if qty is None:
        qty = Decimal(str(total)) / price
    elif total is None:
        total = Decimal(str(qty)) * price
    qty, total = _q(qty, P10), _q(total, P2)
    if qty <= 0 or total <= 0:
        raise TxError(NEED_POSITIVE)
    return price, qty, total


def create(s: Session, *, side: str, executed_ts: int, price_idr, quantity=None, total_idr=None,
           fee_idr=0, exchange: str | None = None, notes: str | None = None,
           now: int | None = None) -> SpotTransaction:
    price, qty, total = _amounts(price_idr, quantity, total_idr)
    ts = int(time.time()) if now is None else now
    row = SpotTransaction(
        side=side.upper(), executed_ts=int(executed_ts), price_idr=price, quantity=qty, total_idr=total,
        fee_idr=_q(fee_idr or 0, P2), exchange=_exchange(exchange), notes=_notes(notes),
        created_ts=ts, updated_ts=ts,
    )
    check_ledger([*all_rows(s), row])  # row.id is still None here
    s.add(row)
    s.commit()
    s.refresh(row)
    return row


def update(s: Session, tx_id: int, *, side=None, executed_ts=None, price_idr=None, quantity=None,
           total_idr=None, fee_idr=None, exchange=None, notes=None, now: int | None = None) -> SpotTransaction | None:
    row = get(s, tx_id)
    if row is None:
        return None
    price = price_idr if price_idr is not None else row.price_idr
    qty, total = quantity, total_idr
    if qty is None and total is None:
        qty, total = row.quantity, (None if price_idr is not None else row.total_idr)
        if total is None:
            total = Decimal(str(qty)) * Decimal(str(price))  # price edited alone: total follows
    elif qty is None:
        qty = None  # total given: quantity derived
    price, qty, total = _amounts(price, qty, total)
    new = _view(row)
    new.price_idr, new.quantity, new.total_idr = price, qty, total
    if side is not None:
        new.side = side.upper()
    if executed_ts is not None:
        new.executed_ts = int(executed_ts)
    if fee_idr is not None:
        new.fee_idr = _q(fee_idr, P2)
    if exchange is not None:
        new.exchange = _exchange(exchange)
    if notes is not None:
        new.notes = _notes(notes)
    check_ledger([new if r.id == tx_id else r for r in all_rows(s)])
    for k in ("side", "executed_ts", "price_idr", "quantity", "total_idr", "fee_idr", "exchange", "notes"):
        setattr(row, k, getattr(new, k))
    row.updated_ts = int(time.time()) if now is None else now
    s.commit()
    s.refresh(row)
    return row


def delete(s: Session, tx_id: int) -> bool:
    row = get(s, tx_id)
    if row is None:
        return False
    check_ledger([r for r in all_rows(s) if r.id != tx_id])
    s.delete(row)
    s.commit()
    return True
