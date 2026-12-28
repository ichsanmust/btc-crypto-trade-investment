"""BUYs that still hold BTC (pure, no I/O): what is left after the paired SELLs, the price that breaks even
after both fees, and the net profit at the live price (spec 2026-12-23-spot-bantu-keputusan)."""
from __future__ import annotations

from typing import Iterable

from bti.spot.calc import Tx, side_of, match_pairs, ordered

SAT = 5e-9                 # less BTC than this shows as 0.00000000: the BUY counts as sold
DEFAULT_SELL_FEE = 0.0042  # used until there is a SELL to take the rate from


def sell_fee_rate(rows: Iterable[Tx]) -> float:
    """Fee share of the last SELL's gross amount (its stored nominal is already after the fee)."""
    for tx in reversed(ordered(rows)):
        if side_of(tx) == "SELL":
            net, fee = float(tx.total_idr), float(tx.fee_idr or 0)
            if fee > 0 and net > 0:
                return fee / (net + fee)
    return DEFAULT_SELL_FEE


def open_buys(rows: Iterable[Tx], live_idr: float | None) -> dict:
    rows = ordered(rows)
    pairs, keep = match_pairs(rows), 1 - sell_fee_rate(rows)
    live = live_idr if live_idr and live_idr > 0 else None
    lots = []
    for tx in reversed(rows):
        left = pairs.left.get(tx.id, 0.0) if side_of(tx) == "BUY" else 0.0
        if left < SAT:
            continue
        cost = (float(tx.total_idr) + float(tx.fee_idr or 0)) * left / float(tx.quantity)
        target = float(tx.target_idr) if getattr(tx, "target_idr", None) is not None else None

        def net(price, left=left, cost=cost):
            if price is None:
                return None, None
            pnl = left * price * keep - cost
            return round(pnl, 2), round(pnl / cost * 100, 2)
        pnl, pct = net(live)
        t_pnl, t_pct = net(target)
        lots.append({"id": tx.id, "executed_ts": tx.executed_ts, "price_idr": float(tx.price_idr), "left": left,
                     "cost_idr": round(cost, 2), "breakeven_idr": round(cost / left / keep, 2),
                     "pnl_idr": pnl, "pnl_pct": pct, "target_idr": target,
                     "target_pnl_idr": t_pnl, "target_pnl_pct": t_pct,
                     "target_reached": bool(live and target and live >= target),
                     "target_hit_ts": getattr(tx, "target_hit_ts", None)})
    # SELLs whose BTC is not taken from paired BUYs: `left` above is then too high. Up to 1% is rounding dust.
    loose = sum(side_of(t) == "SELL" and (t.id not in pairs.sells
                                        or pairs.sells[t.id]["unmatched_qty"] > 0.01 * float(t.quantity))
                for t in rows)
    return {"live_idr": live, "sell_fee_pct": round((1 - keep) * 100, 3), "lots": lots,
            "unpaired_sells": loose}
