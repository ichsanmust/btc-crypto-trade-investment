"""Spot ledger storage: list/get/create/update/delete of `spot_transactions`. Every change is checked
against the whole ledger first (`check_ledger`), so a SELL can never exceed the BTC held at that time.
Amounts are after the fee, as on the Indodax receipt. BUY: quantity = BTC received, nominal = price x quantity.
SELL: quantity = BTC sold, nominal = price x quantity - fee (rupiah received)."""
from __future__ import annotations

import threading
import time
from decimal import ROUND_HALF_UP, Decimal
from functools import wraps
from types import SimpleNamespace

from sqlalchemy import select
from sqlalchemy.orm import Session

from bti.models import SpotPlanLevel, SpotTransaction
from bti.spot.calc import check_ledger, match_pairs, pair_ids
from bti.spot.lots import open_buys

NEED_AMOUNT = "Isi salah satu: nominal Rp atau jumlah BTC."
NEED_POSITIVE = "Jumlah BTC dan nominal Rp (setelah dikurangi fee) harus lebih dari 0."
P4, P10, P2 = Decimal("0.0001"), Decimal("0.0000000001"), Decimal("0.01")


MAX_IDR, MAX_BTC = Decimal(10) ** 15, Decimal(21_000_000)
TOO_BIG = "Angkanya terlalu besar. Cek lagi harga, nominal, dan jumlah BTC."

# Every change is checked against the whole ledger and then saved: one at a time, so two saves at once cannot both
# pass a check that only one of them may. The app runs a single worker.
_LEDGER_LOCK = threading.Lock()


class TxError(ValueError):
    """Invalid input for a transaction (the API answers 422)."""


class DuplicateTx(ValueError):
    """The same transaction is already in the ledger: ask before saving it again."""


def _locked(fn):
    @wraps(fn)
    def run(*args, **kwargs):
        with _LEDGER_LOCK:
            return fn(*args, **kwargs)
    return run


def _q(v, step: Decimal) -> Decimal:
    return Decimal(str(v)).quantize(step, rounding=ROUND_HALF_UP)


def _exchange(v: str | None) -> str:
    return (v or "").strip().upper()[:32] or "INDODAX"


def _notes(v: str | None) -> str | None:
    return (v or "").strip() or None


def _pair(side: str, ids: list[int] | None) -> str | None:
    """Stored form of the chosen BUY ids; a BUY never has any."""
    if side.upper() != "SELL" or not ids:
        return None
    return ",".join(str(i) for i in dict.fromkeys(ids))


def _level(s: Session, side: str, level_id: int | None) -> int | None:
    """Plan level a BUY fills; 0 or a SELL means none."""
    if side.upper() != "BUY" or not level_id:
        return None
    if s.get(SpotPlanLevel, level_id) is None:
        raise TxError("Level rencana tidak ditemukan.")
    return level_id


def _check(rows: list) -> None:
    check_ledger(rows)
    match_pairs(rows, strict=True)


def _view(row: SpotTransaction) -> SimpleNamespace:
    return SimpleNamespace(
        id=row.id, side=row.side, executed_ts=row.executed_ts, price_idr=row.price_idr, quantity=row.quantity,
        total_idr=row.total_idr, fee_idr=row.fee_idr, exchange=row.exchange, notes=row.notes,
        pair_buy_ids=row.pair_buy_ids,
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


def _amounts(side, price, qty, total, fee) -> tuple[Decimal, Decimal, Decimal]:
    """Fill in the missing one of quantity and nominal (see the module docstring)."""
    price = _q(price, P4)
    fee = _q(fee or 0, P2) if side.upper() == "SELL" else Decimal(0)   # a BUY fee is already out of the BTC
    if price <= 0:
        raise TxError("Harga harus lebih dari 0.")
    if qty is None and total is None:
        raise TxError(NEED_AMOUNT)
    if qty is None:
        qty = (Decimal(str(total)) + fee) / price
    elif total is None:
        total = Decimal(str(qty)) * price - fee
    if max(price, Decimal(str(total)), fee) >= MAX_IDR or Decimal(str(qty)) > MAX_BTC:
        raise TxError(TOO_BIG)      # also keeps the numbers inside the database columns
    qty, total = _q(qty, P10), _q(total, P2)
    if qty <= 0 or total <= 0:
        raise TxError(NEED_POSITIVE)
    return price, qty, total


@_locked
def create(s: Session, *, side: str, executed_ts: int, price_idr, quantity=None, total_idr=None,
           fee_idr=0, exchange: str | None = None, notes: str | None = None,
           pair_buy_ids: list[int] | None = None, plan_level_id: int | None = None,
           allow_duplicate: bool = False, now: int | None = None) -> SpotTransaction:
    price, qty, total = _amounts(side, price_idr, quantity, total_idr, fee_idr)
    ts = int(time.time()) if now is None else now
    row = SpotTransaction(
        side=side.upper(), executed_ts=int(executed_ts), price_idr=price, quantity=qty, total_idr=total,
        fee_idr=_q(fee_idr or 0, P2), exchange=_exchange(exchange), notes=_notes(notes),
        pair_buy_ids=_pair(side, pair_buy_ids), plan_level_id=_level(s, side, plan_level_id),
        created_ts=ts, updated_ts=ts,
    )
    rows = all_rows(s)
    same = next((r for r in rows if (r.side, r.executed_ts, r.price_idr, r.quantity)
                 == (row.side, row.executed_ts, row.price_idr, row.quantity)), None)
    if same is not None and not allow_duplicate:
        raise DuplicateTx(f"Transaksi {same.side} dengan waktu, harga, dan jumlah yang sama sudah tercatat (#{same.id}).")
    _check([*rows, row])  # row.id is still None here
    s.add(row)
    s.commit()
    s.refresh(row)
    return row


@_locked
def update(s: Session, tx_id: int, *, side=None, executed_ts=None, price_idr=None, quantity=None,
           total_idr=None, fee_idr=None, exchange=None, notes=None,
           pair_buy_ids: list[int] | None = None, plan_level_id: int | None = None,
           now: int | None = None) -> SpotTransaction | None:
    row = get(s, tx_id)
    if row is None:
        return None
    price = price_idr if price_idr is not None else row.price_idr
    fee = fee_idr if fee_idr is not None else row.fee_idr
    qty, total = quantity, total_idr
    if qty is None and total is None:
        qty = row.quantity
        if price_idr is None and fee_idr is None and side is None:
            total = row.total_idr   # amounts untouched; otherwise the nominal follows price, fee and side
    price, qty, total = _amounts(side or row.side, price, qty, total, fee)
    new = _view(row)
    new.price_idr, new.quantity, new.total_idr = price, qty, total
    if side is not None:
        new.side = side.upper()
    # None keeps the pair, [] clears it; a row that becomes a BUY loses it
    new.pair_buy_ids = _pair(new.side, pair_ids(row) if pair_buy_ids is None else pair_buy_ids)
    if executed_ts is not None:
        new.executed_ts = int(executed_ts)
    if fee_idr is not None:
        new.fee_idr = _q(fee_idr, P2)
    if exchange is not None:
        new.exchange = _exchange(exchange)
    if notes is not None:
        new.notes = _notes(notes)
    level = _level(s, new.side, row.plan_level_id if plan_level_id is None else plan_level_id)   # 0 clears it
    _check([new if r.id == tx_id else r for r in all_rows(s)])
    for k in ("side", "executed_ts", "price_idr", "quantity", "total_idr", "fee_idr", "exchange", "notes",
              "pair_buy_ids"):
        setattr(row, k, getattr(new, k))
    row.plan_level_id = level
    if row.side != "BUY":
        row.target_idr = row.target_hit_ts = None
    row.updated_ts = int(time.time()) if now is None else now
    s.commit()
    s.refresh(row)
    return row


def set_target(s: Session, tx_id: int, target_idr=None, pct: float | None = None) -> SpotTransaction | None:
    """Sell target of an open BUY: a price, or `pct` net profit turned into a price. Both None clears it.
    Setting a target always arms its alert again."""
    row = get(s, tx_id)
    if row is None:
        return None
    if row.side != "BUY":
        raise TxError("Target hanya untuk transaksi BUY.")
    if pct is not None:
        lot = next((x for x in open_buys(all_rows(s), None)["lots"] if x["id"] == tx_id), None)
        if lot is None:
            raise TxError(f"BTC dari BUY #{tx_id} sudah habis terjual.")
        target_idr = lot["breakeven_idr"] * (1 + pct / 100)
    row.target_idr = None if target_idr is None else _q(target_idr, P4)
    row.target_hit_ts = None
    s.commit()
    s.refresh(row)
    return row


@_locked
def delete(s: Session, tx_id: int) -> bool:
    row = get(s, tx_id)
    if row is None:
        return False
    rows = all_rows(s)
    users = [f"#{r.id}" for r in rows if tx_id in pair_ids(r)]
    if users:
        raise TxError(f"BUY #{tx_id} masih dipasangkan dengan SELL {', '.join(users)}. Ubah pasangan di SELL itu dulu.")
    _check([r for r in rows if r.id != tx_id])
    s.delete(row)
    s.commit()
    return True
