from dataclasses import dataclass
from decimal import Decimal

import pytest

from bti.spot.calc import LedgerError, check_ledger, ordered, summarize


@dataclass
class T:
    side: str
    executed_ts: int
    quantity: object
    total_idr: object
    fee_idr: object = 0
    id: int | None = None


def buy(ts, qty, total, fee=0, id=None):
    return T("BUY", ts, qty, total, fee, id)


def sell(ts, qty, total, fee=0, id=None):
    return T("SELL", ts, qty, total, fee, id)


def test_empty_ledger():
    s = summarize([], 1_500_000_000, 16_000)
    assert s.held_qty == 0 and s.avg_buy_idr is None and s.floating_pnl_idr is None
    assert s.total_pnl_idr == 0 and s.total_pnl_pct is None and s.buy_count == 0


def test_weighted_average_includes_buy_fee():
    s = summarize([buy(1, 0.01, 10_000_000, 30_000), buy(2, 0.01, 12_000_000, 30_000)], 1_300_000_000, 16_000)
    assert s.held_qty == pytest.approx(0.02)
    assert s.cost_basis_idr == 22_060_000
    assert s.avg_buy_idr == 1_103_000_000
    assert s.avg_buy_usdt == pytest.approx(1_103_000_000 / 16_000)
    assert s.current_value_idr == 26_000_000
    assert s.floating_pnl_idr == 3_940_000
    assert s.floating_pnl_pct == pytest.approx(17.86)
    assert s.realized_pnl_idr == 0
    assert s.total_fee_idr == 60_000 and s.total_bought_idr == 22_000_000


def test_partial_sell_realizes_against_average_and_fee_not_double_counted():
    rows = [buy(1, 0.02, 20_000_000, 40_000), sell(2, 0.005, 6_000_000, 18_000)]
    s = summarize(rows, 1_100_000_000, None)
    avg = 20_040_000 / 0.02                      # 1_002_000_000
    assert s.realized_pnl_idr == pytest.approx(6_000_000 - avg * 0.005)   # nominal is net: fee already off
    assert s.held_qty == pytest.approx(0.015)
    assert s.cost_basis_idr == pytest.approx(avg * 0.015)
    assert s.avg_buy_idr == pytest.approx(avg)    # selling does not move the average
    assert s.floating_pnl_idr == pytest.approx(0.015 * 1_100_000_000 - avg * 0.015)
    # total = floating + realized; fees (58_000) are already inside both and are not taken off again
    assert s.total_pnl_idr == pytest.approx(s.floating_pnl_idr + s.realized_pnl_idr)
    assert s.total_fee_idr == 58_000
    assert s.avg_buy_usdt is None and s.usdt_idr is None


def test_total_pnl_equals_cash_result_when_fully_sold():
    rows = [buy(1, 0.01, 10_000_000, 25_000), sell(2, 0.01, 11_000_000, 30_000)]
    s = summarize(rows, 1_200_000_000, 16_000)
    cash = 11_000_000 - (10_000_000 + 25_000)      # SELL nominal = received, BUY nominal + fee = paid
    assert s.realized_pnl_idr == cash and s.total_pnl_idr == cash
    assert s.held_qty == 0 and s.cost_basis_idr == 0 and s.avg_buy_idr is None
    assert s.floating_pnl_idr is None
    assert s.invested_idr == 10_025_000
    assert s.total_pnl_pct == pytest.approx(cash / 10_025_000 * 100, abs=0.01)   # over all buys, not None


def test_full_exit_resets_basis_before_next_buy():
    rows = [buy(1, 0.01, 10_000_000), sell(2, 0.01, 9_000_000), buy(3, 0.01, 12_000_000)]
    s = summarize(rows, 1_200_000_000, None)
    assert s.avg_buy_idr == 1_200_000_000
    assert s.realized_pnl_idr == -1_000_000
    assert s.floating_pnl_idr == 0
    assert s.buy_count == 2 and s.sell_count == 1


def test_no_live_price():
    s = summarize([buy(1, 0.01, 10_000_000)], None, 16_000)
    assert s.avg_buy_idr == 1_000_000_000
    assert s.current_value_idr is None and s.floating_pnl_idr is None and s.floating_pnl_pct is None
    assert s.total_pnl_idr == 0


def test_decimal_inputs_and_order_independent():
    rows = [sell(3, Decimal("0.0100000000"), Decimal("11000000.00"), Decimal("0"), id=3),
            buy(1, Decimal("0.0200000000"), Decimal("20000000.00"), Decimal("0"), id=1)]
    s = summarize(rows, 1_000_000_000, None)
    assert s.realized_pnl_idr == 1_000_000 and s.held_qty == pytest.approx(0.01)


def test_same_second_ordered_by_id_unsaved_last():
    a, b, c = buy(5, 1, 1, id=2), sell(5, 1, 1, id=1), buy(5, 1, 1)
    assert ordered([c, a, b]) == [b, a, c]


def test_check_ledger_ok_and_exact_full_sell():
    check_ledger([buy(1, Decimal("0.0123456789"), 1), sell(2, Decimal("0.0123456789"), 1)])
    check_ledger([buy(1, 0.1, 1), sell(2, 0.03, 1), sell(3, 0.07, 1)])  # float noise tolerated


def test_check_ledger_rejects_oversell():
    rows = [buy(1, 0.01, 1), sell(2, 0.004, 1), sell(3, 0.007, 1, id=9)]
    with pytest.raises(LedgerError) as e:
        check_ledger(rows)
    assert e.value.tx.id == 9
    assert e.value.held == pytest.approx(0.006) and e.value.sold == pytest.approx(0.007)
    assert "melebihi saldo" in str(e.value)


def test_check_ledger_rejects_sell_before_buy():
    with pytest.raises(LedgerError):
        check_ledger([sell(1, 0.01, 1), buy(2, 0.01, 1)])


def test_oversell_that_slips_through_counts_only_covered_part():
    s = summarize([buy(1, 0.01, 10_000_000), sell(2, 0.02, 24_000_000)], None, None)
    assert s.realized_pnl_idr == 2_000_000      # half of the proceeds against the 0.01 held
    assert s.held_qty == 0


def test_total_pct_over_all_buys_after_partial_exit():
    s = summarize([buy(1, 1, 1_000_000_000), sell(2, 0.99, 1_980_000_000)], 2_000_000_000, None)
    assert s.realized_pnl_idr == pytest.approx(990_000_000)
    assert s.floating_pnl_idr == pytest.approx(10_000_000)
    assert s.total_pnl_pct == 100.0                 # not 10000% over the 0.01 BTC basis still held
    assert s.floating_pnl_pct == 100.0


def test_one_step_residual_keeps_a_clean_average():
    s = summarize([buy(1, Decimal("1"), 1_000_000_000), sell(2, Decimal("0.9999999999"), 2_000_000_000)],
                  2_000_000_000, None)
    assert s.held_qty == pytest.approx(1e-10)
    assert s.avg_buy_idr == pytest.approx(1_000_000_000, abs=0.01)


def test_float_noise_below_dust_resets():
    s = summarize([buy(1, 0.1, 1), buy(2, 0.2, 2), sell(3, 0.3, 3)], 10, None)
    assert s.held_qty == 0 and s.cost_basis_idr == 0 and s.avg_buy_idr is None


def test_cycles_with_sell_fees_reset_to_zero():
    rows = [buy(1, 0.01, 10_000_000, 10_000), sell(2, 0.01, 11_000_000, 11_000),
            buy(3, 0.02, 20_000_000, 20_000), sell(4, 0.02, 19_000_000, 19_000)]
    s = summarize(rows, 1_000_000_000, None)
    assert s.held_qty == 0 and s.cost_basis_idr == 0
    assert s.realized_pnl_idr == (11_000_000 - 10_010_000) + (19_000_000 - 20_020_000)
    assert s.total_pnl_idr == s.realized_pnl_idr and s.invested_idr == 30_030_000


def test_total_equals_shown_parts_to_the_cent():
    s = summarize([buy(1, 0.003, 1_000_000.005), sell(2, 0.001, 400_000.004)], 333_333_333.33, None)
    assert s.total_pnl_idr == round(s.floating_pnl_idr + s.realized_pnl_idr, 2)


def test_side_is_trimmed_and_unknown_side_rejected():
    check_ledger([T(" buy ", 1, 1, 1), T("sell", 2, 1, 1)])
    with pytest.raises(ValueError, match="tidak dikenal"):
        summarize([T("HOLD", 1, 1, 1)], None, None)
