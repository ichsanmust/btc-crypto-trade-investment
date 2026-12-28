// Cycle page: shared state, the chart itself, and the conversions between time, price and pixels.
import { makeChart } from "/static/chart-base.js";
import { liveR, stopTouched } from "/static/cycle-math.js";
import { DAY, PALETTE as C, WIB } from "/static/shell.js";

export const STEP = { "1w": 604800, "1d": DAY, "4h": 14400, "1h": 3600 };
const WEEK_ANCHOR = 345600;  // 1970-01-05 Monday 00:00 UTC: Binance weekly candles open on Monday
export const TF_KEY = "btcti.cycle.tf";

export const $ = (id) => document.getElementById(id);
export const view = {
  tf: STEP[localStorage.getItem(TF_KEY)] ? localStorage.getItem(TF_KEY) : "1d",
  bars: [], live: [], price: null, day: null, loading: false, exhausted: false, token: 0, st: null, markerInfo: new Map(),
};

const stops = new Set();
/** Whether a running signal is known to have hit its stop. Remembered: after the daily close the new candle no longer
 *  shows it, while the state may still list the signal as running for some minutes. */
export function touched(s) {
  const key = `${s.side}:${s.entry_ts}`;
  if (stopTouched(s, view.day)) stops.add(key);
  return s.open && stops.has(key);
}
export const rNow = (s) => (touched(s) ? -1 : liveR(s, view.price, view.day));

export function barTime(ts, tf) {
  const s = STEP[tf];
  if (tf === "1w") return Math.floor((ts - WEEK_ANCHOR) / s) * s + WEEK_ANCHOR;
  return Math.floor(ts / s) * s;
}

export function fmtPrice(p) {
  return p == null ? "—" : p.toLocaleString("en-US", { maximumFractionDigits: p < 100 ? 2 : 0 });
}

export const chart = makeChart($("chart"), fmtPrice, () => STEP[view.tf]);
export const series = chart.addCandlestickSeries({
  upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down,
  wickUpColor: C.up, wickDownColor: C.down, priceFormat: { type: "price", precision: 0, minMove: 1 },
});

export function shownBars() {
  // Stored closed bars, then the live ones from Binance that are newer (the running candle included).
  if (!view.bars.length) return view.bars;
  const last = view.bars[view.bars.length - 1].time;
  const extra = view.live.filter((c) => c.time > last);
  return extra.length ? view.bars.concat(extra) : view.bars;
}

export function xOf(ts) {
  if (!view.bars.length) return null;
  const t = Math.max(barTime(ts, view.tf), view.bars[0].time);
  return chart.timeScale().timeToCoordinate(t + WIB);
}

export function yOf(price, h) {
  const y = series.priceToCoordinate(price);
  return y == null ? null : Math.max(-4, Math.min(h + 4, y));
}
