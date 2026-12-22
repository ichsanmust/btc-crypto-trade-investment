// Pure calculations of the Cycle page (no DOM), tested in tests/test_cycle_live_r.py.

/** R of a signal at the live price; never below −1 (the stop). The server's `r` is based on the last
 *  closed daily candle: used for finished signals and while there is no live price. */
export function liveR(s, price) {
  if (!s.open || price == null) return s.r;
  const gain = s.side === "long" ? price - s.entry : s.entry - price;
  return Math.max(-1, gain / Math.abs(s.entry - s.sl));
}
