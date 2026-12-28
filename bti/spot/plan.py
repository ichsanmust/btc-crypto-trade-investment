"""DCA plan of the Spot page: total funds, start date, and price levels with an amount each. Info only.

Money left = funds - what BUYs paid (nominal + fee) + what SELLs brought in (after the fee), from the start on.
A level is filled once the BUYs that name it paid its amount (FILLED: a small shortfall is rounding), and
partly filled before that: the rest still counts as money needed and its alert stays on."""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Iterable

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from bti.models import SpotPlanLevel, SpotTransaction
from bti.settings_store import get_state, set_state
from bti.spot.calc import Tx, side_of, ordered

KEY = "spot_plan"      # bot_state: {"total_idr": float, "start_ts": int}
MAX_LEVELS = 30
FILLED = 0.99          # share of a level's amount that counts as filled


def plan_view(plan: dict | None, levels: Iterable, rows: Iterable[Tx], live_idr: float | None) -> dict:
    rows = ordered(rows)
    by_level: dict[int, list] = {}
    for t in rows:
        if side_of(t) == "BUY" and getattr(t, "plan_level_id", None) is not None:
            by_level.setdefault(t.plan_level_id, []).append(t)
    out, need = [], 0.0
    for lv in sorted(levels, key=lambda x: (-float(x.price_idr), x.id)):
        price, amount, buys = float(lv.price_idr), float(lv.amount_idr), by_level.get(lv.id, [])
        paid = sum(_paid(t) for t in buys)
        filled = paid >= amount * FILLED
        rest = 0.0 if filled else amount - paid
        need += rest
        out.append({"id": lv.id, "price_idr": price, "amount_idr": amount, "buys": [t.id for t in buys],
                    "filled_idr": round(paid, 2), "filled": filled, "rest_idr": round(rest, 2),
                    "reached": bool(live_idr and live_idr <= price), "hit_ts": lv.hit_ts})
    view = {"plan": plan, "live_idr": live_idr, "levels": out, "open_need_idr": round(need, 2),
            "spent_idr": None, "received_idr": None, "left_idr": None, "short_idr": None}
    if plan:
        since = [t for t in rows if int(t.executed_ts) >= plan["start_ts"]]
        spent = sum(_paid(t) for t in since if side_of(t) == "BUY")
        got = sum(float(t.total_idr) for t in since if side_of(t) == "SELL")
        left = plan["total_idr"] - spent + got
        view.update(spent_idr=round(spent, 2), received_idr=round(got, 2), left_idr=round(left, 2),
                    short_idr=round(max(0.0, need - left), 2))
    return view


def _paid(t: Tx) -> float:
    return float(t.total_idr) + float(t.fee_idr or 0)


# ---- storage ---------------------------------------------------------------------------------------
def load_plan(s: Session) -> dict | None:
    return get_state(s, KEY)


def save_plan(s: Session, total_idr: float, start_ts: int) -> None:
    set_state(s, KEY, {"total_idr": round(total_idr, 2), "start_ts": start_ts})


def levels(s: Session) -> list[SpotPlanLevel]:
    return list(s.scalars(select(SpotPlanLevel)))


def _d(v, step: str) -> Decimal:
    return Decimal(str(v)).quantize(Decimal(step), rounding=ROUND_HALF_UP)


def save_level(s: Session, price_idr: float, amount_idr: float, level_id: int | None = None) -> SpotPlanLevel | None:
    """Create, or change `level_id` (None when it does not exist). A new price arms its alert again."""
    if level_id is None:
        row = SpotPlanLevel(price_idr=_d(price_idr, "0.0001"), amount_idr=_d(amount_idr, "0.01"))
        s.add(row)
    else:
        row = s.get(SpotPlanLevel, level_id)
        if row is None:
            return None
        if _d(price_idr, "0.0001") != row.price_idr:
            row.price_idr, row.hit_ts = _d(price_idr, "0.0001"), None
        row.amount_idr = _d(amount_idr, "0.01")
    s.commit()
    s.refresh(row)
    return row


def delete_level(s: Session, level_id: int) -> bool:
    """The BUYs that named it stay, without a level."""
    row = s.get(SpotPlanLevel, level_id)
    if row is None:
        return False
    s.execute(update(SpotTransaction).where(SpotTransaction.plan_level_id == level_id).values(plan_level_id=None))
    s.delete(row)
    s.commit()
    return True
