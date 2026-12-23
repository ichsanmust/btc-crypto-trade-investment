"""REST API of the Spot page (BTC spot on Indodax): ledger CRUD, summary, chart data and CSV export.
Prices come from the public Indodax client on app.state.spot_market; nothing here places orders."""
from __future__ import annotations

import asyncio
import csv
import io
import time
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from bti.auth import check_origin, require_user
from bti.spot import plan, store
from bti.spot.lots import open_buys
from bti.spot.calc import LedgerError, PairError, Pairs, match_pairs, ordered, pair_ids, summarize

router = APIRouter(prefix="/api/spot")
authed = [Depends(require_user)]
mutating = [Depends(require_user), Depends(check_origin)]
WIB = timedelta(hours=7)
NOT_FOUND = "Transaksi tidak ditemukan."
NO_LEVEL = "Level rencana tidak ditemukan."


# BUYs a SELL sells. On update: None keeps the current pair, [] clears it.
PairIds = Annotated[list[Annotated[int, Field(gt=0, le=2_147_483_647)]] | None, Field(max_length=20)]


class TxCreate(BaseModel):
    side: Literal["BUY", "SELL"] = "BUY"
    executed_at: datetime
    price_idr: float = Field(gt=0)
    quantity: float | None = Field(default=None, gt=0)
    total_idr: float | None = Field(default=None, gt=0)
    fee_idr: float = Field(default=0.0, ge=0)
    exchange: str = Field(default="INDODAX", max_length=32)
    notes: str | None = Field(default=None, max_length=1000)
    pair_buy_ids: PairIds = None
    plan_level_id: int | None = Field(default=None, ge=0, le=2_147_483_647)   # 0 clears it


class TxUpdate(BaseModel):
    side: Literal["BUY", "SELL"] | None = None
    executed_at: datetime | None = None
    price_idr: float | None = Field(default=None, gt=0)
    quantity: float | None = Field(default=None, gt=0)
    total_idr: float | None = Field(default=None, gt=0)
    fee_idr: float | None = Field(default=None, ge=0)
    exchange: str | None = Field(default=None, max_length=32)
    notes: str | None = Field(default=None, max_length=1000)
    pair_buy_ids: PairIds = None
    plan_level_id: int | None = Field(default=None, ge=0, le=2_147_483_647)   # 0 clears it


class TargetBody(BaseModel):
    """One of the two; neither clears the target."""
    target_idr: float | None = Field(default=None, gt=0, lt=1e15)
    target_pct: float | None = Field(default=None, gt=0, le=1000)


class PlanBody(BaseModel):
    total_idr: float = Field(gt=0, lt=1e15)
    start_date: date   # WIB


class LevelBody(BaseModel):
    price_idr: float = Field(gt=0, lt=1e15)
    amount_idr: float = Field(gt=0, lt=1e15)


def _ts(dt: datetime) -> int:
    return int((dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt).timestamp())


def _out(r, pairs: Pairs) -> dict:
    """`pair`: profit of a paired SELL; `pair_left`: BTC of a BUY that no SELL has been paired with yet."""
    return {
        "id": r.id, "side": r.side, "executed_ts": r.executed_ts, "price_idr": float(r.price_idr),
        "quantity": float(r.quantity), "total_idr": float(r.total_idr), "fee_idr": float(r.fee_idr or 0),
        "exchange": r.exchange, "notes": r.notes, "created_ts": r.created_ts, "updated_ts": r.updated_ts,
        "pair_buy_ids": pair_ids(r), "pair": pairs.sells.get(r.id), "pair_left": pairs.left.get(r.id),
        "target_idr": None if r.target_idr is None else float(r.target_idr), "target_hit_ts": r.target_hit_ts,
        "plan_level_id": r.plan_level_id,
    }


def _db(request: Request):
    return request.app.state.session_factory()


def _guard(fn):
    """Run a store call, turning its errors into 422 answers."""
    try:
        return fn()
    except store.TxError as e:
        raise HTTPException(422, str(e))
    except (LedgerError, PairError) as e:
        raise HTTPException(422, f"Ditolak: {e}")


@router.get("/transactions", dependencies=authed)
async def list_transactions(request: Request, side: Literal["BUY", "SELL"] | None = None):
    def run():
        with _db(request) as s:
            pairs = match_pairs(store.all_rows(s))   # needs the whole ledger, also when filtered
            return [_out(r, pairs) for r in store.list_tx(s, side)]
    return await asyncio.to_thread(run)


@router.post("/transactions", status_code=201, dependencies=mutating)
async def create_transaction(request: Request, body: TxCreate):
    def run():
        with _db(request) as s:
            row = store.create(
                s, side=body.side, executed_ts=_ts(body.executed_at), price_idr=body.price_idr,
                quantity=body.quantity, total_idr=body.total_idr, fee_idr=body.fee_idr,
                exchange=body.exchange, notes=body.notes, pair_buy_ids=body.pair_buy_ids,
                plan_level_id=body.plan_level_id)
            return _out(row, match_pairs(store.all_rows(s)))
    return await asyncio.to_thread(_guard, run)


@router.put("/transactions/{tx_id}", dependencies=mutating)
async def update_transaction(request: Request, tx_id: int, body: TxUpdate):
    def run():
        with _db(request) as s:
            row = store.update(
                s, tx_id, side=body.side, executed_ts=_ts(body.executed_at) if body.executed_at else None,
                price_idr=body.price_idr, quantity=body.quantity, total_idr=body.total_idr,
                fee_idr=body.fee_idr, exchange=body.exchange, notes=body.notes,
                pair_buy_ids=body.pair_buy_ids,
                plan_level_id=body.plan_level_id)
            return None if row is None else _out(row, match_pairs(store.all_rows(s)))
    out = await asyncio.to_thread(_guard, run)
    if out is None:
        raise HTTPException(404, NOT_FOUND)
    return out


@router.delete("/transactions/{tx_id}", dependencies=mutating)
async def delete_transaction(request: Request, tx_id: int):
    def run():
        with _db(request) as s:
            return store.delete(s, tx_id)
    if not await asyncio.to_thread(_guard, run):
        raise HTTPException(404, NOT_FOUND)
    return {"ok": True, "deleted_id": tx_id}


def _all(request: Request) -> list:
    with _db(request) as s:
        return store.all_rows(s)


@router.get("/summary", dependencies=authed)
async def summary(request: Request):
    rows = await asyncio.to_thread(_all, request)
    btc, usdt = await request.app.state.spot_market.ticker()
    return summarize(rows, btc, usdt).as_dict()


@router.get("/lots", dependencies=authed)
async def lots(request: Request):
    rows = await asyncio.to_thread(_all, request)
    btc, _ = await request.app.state.spot_market.ticker()
    return open_buys(rows, btc)


async def _plan(request: Request) -> dict:
    def run():
        with _db(request) as s:
            return plan.load_plan(s), plan.levels(s), store.all_rows(s)
    p, lv, rows = await asyncio.to_thread(run)
    btc, _ = await request.app.state.spot_market.ticker()
    return plan.plan_view(p, lv, rows, btc)


@router.get("/plan", dependencies=authed)
async def get_plan(request: Request):
    return await _plan(request)


@router.put("/plan", dependencies=mutating)
async def put_plan(request: Request, body: PlanBody):
    start = int(datetime(body.start_date.year, body.start_date.month, body.start_date.day,
                         tzinfo=timezone(WIB)).timestamp())

    def run():
        with _db(request) as s:
            plan.save_plan(s, body.total_idr, start)
    await asyncio.to_thread(run)
    return await _plan(request)


@router.post("/plan/levels", status_code=201, dependencies=mutating)
async def add_level(request: Request, body: LevelBody):
    def run():
        with _db(request) as s:
            if len(plan.levels(s)) >= plan.MAX_LEVELS:
                raise HTTPException(422, f"Paling banyak {plan.MAX_LEVELS} level.")
            plan.save_level(s, body.price_idr, body.amount_idr)
    await asyncio.to_thread(run)
    return await _plan(request)


@router.put("/plan/levels/{level_id}", dependencies=mutating)
async def edit_level(request: Request, level_id: int, body: LevelBody):
    def run():
        with _db(request) as s:
            return plan.save_level(s, body.price_idr, body.amount_idr, level_id)
    if await asyncio.to_thread(run) is None:
        raise HTTPException(404, NO_LEVEL)
    return await _plan(request)


@router.delete("/plan/levels/{level_id}", dependencies=mutating)
async def remove_level(request: Request, level_id: int):
    def run():
        with _db(request) as s:
            return plan.delete_level(s, level_id)
    if not await asyncio.to_thread(run):
        raise HTTPException(404, NO_LEVEL)
    return await _plan(request)


@router.get("/cycle", dependencies=authed)
async def cycle_info(request: Request, at: int | None = Query(default=None, ge=0, le=4_102_444_800)):
    """Position in the daily cycle now (or at `at`) and on each transaction's day. Info only."""
    svc = request.app.state.cycle
    if svc is None:
        return {"ready": False}

    def run():
        now = int(time.time())
        times = {r.id: r.executed_ts for r in _all(request)}
        return svc.moments(now, now if at is None else min(at, now), times)
    return await asyncio.to_thread(run)


@router.put("/transactions/{tx_id}/target", dependencies=mutating)
async def set_target(request: Request, tx_id: int, body: TargetBody):
    def run():
        with _db(request) as s:
            row = store.set_target(s, tx_id, body.target_idr, body.target_pct)
            return None if row is None else _out(row, match_pairs(store.all_rows(s)))
    out = await asyncio.to_thread(_guard, run)
    if out is None:
        raise HTTPException(404, NOT_FOUND)
    return out


@router.get("/chart", dependencies=authed)
async def chart(request: Request, tf: str = "1D", quote: Literal["IDR", "USDT"] = "IDR",
                days: int | None = Query(default=None, ge=1, le=3650)):
    market = request.app.state.spot_market
    rows = await asyncio.to_thread(_all, request)
    candles = await market.candles(tf, quote, days)
    btc, usdt = await market.ticker()
    sm = summarize(rows, btc, usdt)
    pairs = match_pairs(rows)
    if quote == "USDT":
        live = round(btc / usdt, 2) if btc and usdt else None
        avg = sm.avg_buy_usdt
    else:
        live, avg = btc, sm.avg_buy_idr
    if live is None and candles:
        live = candles[-1]["close"]
    return {"tf": tf, "quote": quote, "candles": candles, "live_price": live, "avg_buy_price": avg,
            "usdt_idr": usdt, "transactions": [_out(r, pairs) for r in ordered(rows)]}


@router.get("/transactions/export.csv", dependencies=authed)
async def export_csv(request: Request):
    def run():
        with _db(request) as s:
            rows = store.list_tx(s)
            return rows, match_pairs(rows)
    rows, pairs = await asyncio.to_thread(run)
    buf = io.StringIO()
    buf.write("\ufeff")
    w = csv.writer(buf)
    w.writerow(["id", "executed_at_wib", "side", "price_idr", "quantity", "total_idr", "fee_idr", "net_idr",
                "exchange", "notes", "pair_buy_ids", "pair_profit_idr"])
    for r in rows:
        total, fee = float(r.total_idr), float(r.fee_idr or 0)
        net = total + fee if r.side == "BUY" else total   # money paid / received; total is after the fee
        when = datetime.fromtimestamp(r.executed_ts, timezone.utc) + WIB
        w.writerow([r.id, when.strftime("%Y-%m-%d %H:%M:%S"), r.side, f"{float(r.price_idr):.4f}",
                    f"{float(r.quantity):.10f}", f"{total:.2f}", f"{fee:.2f}", f"{net:.2f}", r.exchange,
                    r.notes or "", " ".join(map(str, pair_ids(r))),
                    f"{pairs.sells[r.id]['profit_idr']:.2f}" if r.id in pairs.sells else ""])
    stamp = (datetime.now(timezone.utc) + WIB).strftime("%Y%m%d_%H%M")
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="spot_btc_{stamp}.csv"'})
