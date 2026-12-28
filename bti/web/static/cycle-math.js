// Pure calculations of the Cycle page (no DOM), tested in tests/test_js.py and tests/test_cycle_live_r.py.

/** Whether today's daily candle already touched the stop of a running signal. The price may be back since, but the
 *  signal ends at its stop once that candle closes. Same rule as hit_stop in bti/cycle/sizing.py. */
export function stopTouched(s, day) {
  if (!s.open || !day || day.time <= s.entry_ts) return false;
  return s.side === "long" ? day.low <= s.sl : day.high >= s.sl;
}

/** R of a running signal at the live price; never below −1 (the stop), and −1 once the stop was touched. The
 *  server's `r` is based on the last closed daily candle: used for finished signals and without a live price. */
export function liveR(s, price, day) {
  if (stopTouched(s, day)) return -1;
  if (!s.open || price == null) return s.r;
  const gain = s.side === "long" ? price - s.entry : s.entry - price;
  return Math.max(-1, gain / Math.abs(s.entry - s.sl));
}

/** Whether a daily candle closed that the state (`data` of /api/cycle/state) does not have yet. */
export function dayMissing(day, data) {
  const last = data && data.last && data.last["1d"];
  return !!day && last != null && day.time > last + 86400;
}

/** The warning zones in force at `now`. By the clock, not by the last bar drawn: the bars may not be loaded yet,
 *  and a weekly bar starts days before now. Same rule as the Spot page (service.moments). */
export function activeZones(zones, now) {
  return (zones || []).filter((z) => z.start <= now && (z.end == null || z.end >= now));
}

/** Position for a loss of `risk`% of the balance at the stop, and the isolated margin at the highest leverage
 *  (`max_lev`, from the server). Same numbers as position_pct in bti/cycle/sizing.py. */
export function sizeOf(s, sizing) {
  const dist = Math.abs(s.entry - s.sl) / s.entry;
  const want = sizing.balance * sizing[s.side] / 100 / dist, top = sizing.balance * s.max_lev;
  const pos = Math.min(want, top);
  return { pos, lev: s.max_lev, margin: pos / s.max_lev, loss: pos * dist, capped: want > top };
}
