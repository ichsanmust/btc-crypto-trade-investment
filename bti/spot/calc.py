"""Spot page math (pure, no I/O): weighted-average buy price, cost basis, floating and realized PNL of the
BTC spot ledger, and the ledger check that keeps the BTC balance from going negative.

Ported from mexc-ai-setup-scanner `compute_spot_asset_summaries`, with these changes (spec 2026-12-19):
- total PNL = floating + realized. Fees are not subtracted again: a BUY fee is already in the cost basis
  (so in floating PNL) and a SELL fee is already taken off its nominal (so in realized PNL).
  Total PNL % is over everything ever spent on buys (fees included), not over the basis still held,
  so it stays meaningful after partial or full exits.
- amounts are what was received, as on the Indodax receipt (fix 2026-12-23). BUY: `quantity` is the BTC
  received (the fee is taken out of the BTC), nominal = price x BTC, paid = nominal + fee. SELL:
  nominal = price x BTC - fee, the rupiah received.
- a SELL may not exceed the BTC held at that moment (`check_ledger`); the API refuses such a ledger.
- a SELL may name the BUYs it sells (`match_pairs`, spec 2026-12-23-spot-pasangan-jual): its profit against those
  BUYs is extra information and never part of realized or total PNL.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Iterable, Protocol

DUST = 5e-11        # a balance at or under this after a SELL counts as zero (half the 1e-10 storage step)
TOLERANCE = 5e-11   # half the stored quantity step (10 decimals): smaller oversells are float noise


class Tx(Protocol):
    id: int | None
    side: str
    executed_ts: int
    quantity: object      # Decimal or float
    total_idr: object
    fee_idr: object


class LedgerError(ValueError):
    """The ledger sells more BTC than it holds at some point in time."""

    def __init__(self, tx: Tx, held: float, sold: float):
        self.tx, self.held, self.sold = tx, held, sold
        super().__init__(f"jumlah jual {sold:.8f} BTC melebihi saldo {held:.8f} BTC pada waktu transaksi itu")


class PairError(ValueError):
    """A SELL names a BUY it cannot have sold."""


@dataclass
class Pairs:
    sells: dict[int | None, dict] = field(default_factory=dict)  # by SELL id; SELLs without a usable pair are absent
    left: dict[int | None, float] = field(default_factory=dict)  # by BUY id: BTC no SELL has been paired with yet


@dataclass(frozen=True)
class Summary:
    held_qty: float
    cost_basis_idr: float
    avg_buy_idr: float | None
    avg_buy_usdt: float | None
    live_idr: float | None
    usdt_idr: float | None
    current_value_idr: float | None
    floating_pnl_idr: float | None
    floating_pnl_pct: float | None
    realized_pnl_idr: float
    total_pnl_idr: float | None     # None: BTC is held but there is no price for it
    total_pnl_pct: float | None
    invested_idr: float
    total_bought_idr: float
    total_sold_idr: float
    total_fee_idr: float
    buy_count: int
    sell_count: int
    pair_profit_idr: float | None   # None: no SELL has a pair
    pair_profit_pct: float | None
    pair_count: int
    pair_win_count: int

    def as_dict(self) -> dict:
        return asdict(self)


def ordered(rows: Iterable[Tx]) -> list[Tx]:
    """Execution order: time, then id (a row not saved yet goes last among rows of the same second)."""
    return sorted(rows, key=lambda t: (int(t.executed_ts), t.id if t.id is not None else float("inf")))


def check_ledger(rows: Iterable[Tx]) -> None:
    """Raise LedgerError at the first SELL that takes the balance below zero."""
    held = 0.0
    for tx in ordered(rows):
        qty = float(tx.quantity)
        if side_of(tx) == "BUY":
            held += qty
        else:
            if qty > held + TOLERANCE:
                raise LedgerError(tx, held, qty)
            held = max(0.0, held - qty)


def side_of(tx: Tx) -> str:
    side = str(tx.side).strip().upper()
    if side not in ("BUY", "SELL"):
        raise ValueError(f"jenis transaksi tidak dikenal: {tx.side!r}")
    return side


def pair_ids(tx: Tx) -> list[int]:
    """BUY ids a SELL was paired with (stored as "12,9"); always empty for a BUY."""
    raw = getattr(tx, "pair_buy_ids", None)
    return [int(x) for x in raw.split(",")] if raw and side_of(tx) == "SELL" else []


def match_pairs(rows: Iterable[Tx], strict: bool = False) -> Pairs:
    """Profit of each paired SELL against the BUYs it names, newest BUY first. BTC sold beyond what those BUYs
    still have is left out of the profit (`unmatched_qty`). `strict` raises PairError on a pair that cannot be;
    otherwise such a BUY is skipped."""
    rows = ordered(rows)
    all_buys = {t.id for t in rows if side_of(t) == "BUY"}
    out = Pairs()
    seen: dict[int | None, tuple[int, Tx]] = {}
    for pos, tx in enumerate(rows):
        qty = float(tx.quantity)
        if side_of(tx) == "BUY":
            seen[tx.id] = (pos, tx)
            out.left[tx.id] = qty
            continue
        ids = pair_ids(tx)
        name = f"SELL #{tx.id}" if tx.id is not None else "SELL ini"
        for i in ids:
            if strict and i not in seen:
                why = "tercatat setelah penjualan itu" if i in all_buys else "tidak ada"
                raise PairError(f"{name} dipasangkan dengan BUY #{i}, tetapi BUY itu {why}.")
        need, cost, used = qty, 0.0, []
        for i in sorted((i for i in ids if i in seen), key=lambda i: seen[i][0], reverse=True):
            if need <= TOLERANCE:
                break
            b, left = seen[i][1], out.left[i]
            if left <= DUST:
                if strict:
                    raise PairError(f"{name} dipasangkan dengan BUY #{i}, tetapi BTC dari BUY itu sudah habis "
                                    "dipasangkan dengan penjualan lain.")
                continue
            take = min(need, left)
            cost += (float(b.total_idr) + float(b.fee_idr or 0)) * (take / float(b.quantity))
            need -= take
            out.left[i] = left - take if left - take > DUST else 0.0
            used.append({"id": i, "quantity": round(take, 10)})
        if not used:
            continue
        need = need if need > TOLERANCE else 0.0
        cost, proceeds = round(cost, 2), round(float(tx.total_idr) * (1 - need / qty), 2)
        profit = round(proceeds - cost, 2)
        out.sells[tx.id] = {"buys": used, "matched_qty": round(qty - need, 10), "unmatched_qty": round(need, 10),
                            "cost_idr": cost, "proceeds_idr": proceeds, "profit_idr": profit,
                            "profit_pct": _pct(profit, cost)}
    out.left = {k: round(v, 10) for k, v in out.left.items()}
    return out


def _pct(part: float | None, whole: float) -> float | None:
    return None if part is None or whole <= 0 else round(part / whole * 100.0, 2)


def summarize(rows: Iterable[Tx], live_idr: float | None, usdt_idr: float | None) -> Summary:
    rows = list(rows)
    pairs = list(match_pairs(rows).sells.values())
    pair_profit = round(sum(p["profit_idr"] for p in pairs), 2) if pairs else None
    held = cost = realized = bought = sold = fees = invested = 0.0
    buys = sells = 0
    for tx in ordered(rows):
        qty, total, fee = float(tx.quantity), float(tx.total_idr), float(tx.fee_idr or 0)
        fees += fee
        if side_of(tx) == "BUY":
            held += qty
            cost += total + fee
            invested += total + fee
            bought += total
            buys += 1
            continue
        sold += total
        sells += 1
        sell_qty = min(qty, held)
        # check_ledger keeps sell_qty == qty; if a bad ledger slips through, only the covered part counts
        share = sell_qty / qty if qty > 0 else 0.0
        left = held - sell_qty
        # scale the basis instead of subtracting avg*qty: no cancellation noise in the average when little is left
        kept = cost * (left / held) if held > 0 else 0.0
        realized += total * share - (cost - kept)
        held, cost = left, kept
        if held <= DUST:
            held = cost = 0.0

    holding = held > DUST
    avg_idr = cost / held if holding else None
    rate_ok = bool(usdt_idr and usdt_idr > 0)
    live_ok = bool(live_idr and live_idr > 0)
    value = held * live_idr if (holding and live_ok) else None
    floating = round(value - cost, 2) if value is not None else None
    realized = round(realized, 2)
    # equals the two shown parts to the cent; unknown while the BTC held has no price
    total_pnl = None if holding and floating is None else round((floating or 0.0) + realized, 2)
    return Summary(
        held_qty=round(held, 10),
        cost_basis_idr=round(cost, 2),
        avg_buy_idr=round(avg_idr, 2) if avg_idr is not None else None,
        avg_buy_usdt=round(avg_idr / usdt_idr, 4) if (avg_idr is not None and rate_ok) else None,
        live_idr=live_idr if live_ok else None,
        usdt_idr=usdt_idr if rate_ok else None,
        current_value_idr=round(value, 2) if value is not None else None,
        floating_pnl_idr=floating,
        floating_pnl_pct=_pct(floating, cost),
        realized_pnl_idr=realized,
        total_pnl_idr=total_pnl,
        total_pnl_pct=_pct(total_pnl, invested),
        invested_idr=round(invested, 2),
        total_bought_idr=round(bought, 2),
        total_sold_idr=round(sold, 2),
        total_fee_idr=round(fees, 2),
        buy_count=buys,
        sell_count=sells,
        pair_profit_idr=pair_profit,
        pair_profit_pct=_pct(pair_profit, sum(p["cost_idr"] for p in pairs)),
        pair_count=len(pairs),
        pair_win_count=sum(p["profit_idr"] > 0 for p in pairs),
    )
