// Pure calculations of the Cycle page (no DOM), tested in tests/test_cycle_live_r.py.

/** R of a signal at the live price; never below −1 (the stop). The server's `r` is based on the last
 *  closed daily candle: used for finished signals and while there is no live price. */
export function liveR(s, price) {
  if (!s.open || price == null) return s.r;
  const gain = s.side === "long" ? price - s.entry : s.entry - price;
  return Math.max(-1, gain / Math.abs(s.entry - s.sl));
}

/** The warning zone in force at `now`, or undefined. By the clock, not by the last bar drawn: the bars may not be
 *  loaded yet, and a weekly bar starts days before now. Same rule as the Spot page (service.moments). */
export function activeZone(zones, now) {
  return (zones || []).find((z) => z.start <= now && (z.end == null || z.end >= now));
}
