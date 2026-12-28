// Pure calculations of the Spot page (no DOM), tested in tests/test_js.py.

export const STALE_S = 90;   // a price older than this gets a warning

/** Typed text as a number with thousand separators and at most `dec` decimals. */
export function fmtTyped(raw, dec) {
  let s = raw.replace(/[^0-9.]/g, "");
  if (dec === 0) s = s.replace(/\./g, "");
  const i = s.indexOf(".");
  let int = i < 0 ? s : s.slice(0, i);
  const frac = i < 0 ? null : s.slice(i + 1).replace(/\./g, "").slice(0, dec);
  int = int.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac == null ? int : `${int || "0"}.${frac}`;
}
export const num = (s) => Number(String(s).replace(/,/g, "")) || 0;
export function toField(x, dec) {
  if (!Number.isFinite(x) || x <= 0) return "";
  let s = x.toFixed(dec);
  if (dec > 0) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return fmtTyped(s, dec);
}

/** Index of the candle holding `ts`: the last one starting at or before it (0 when all start later). */
export function indexAt(cs, ts) {
  let lo = 0, hi = cs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cs[mid].time <= ts) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Puts the newest candles into `candles`. Returns the ones that changed or were added, or null when candles in
 *  between are missing (the page slept), so the whole chart has to be loaded again. */
export function mergeTail(candles, tail) {
  if (!tail.length) return [];
  const last = candles[candles.length - 1];
  if (!last || tail[0].time > last.time) return null;
  const fresh = tail.filter((c) => c.time >= last.time);
  for (const c of fresh) {
    if (c.time === candles[candles.length - 1].time) candles[candles.length - 1] = c;
    else candles.push(c);
  }
  return fresh;
}

/** "2 menit", "3 jam", "1 hari": how old a price is. */
export function ageText(s) {
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} menit`;
  return s < 172800 ? `${Math.round(s / 3600)} jam` : `${Math.round(s / 86400)} hari`;
}

/** Average buy after buying `nominal` more at `price`. */
export function simulate(s, nominal, price) {
  if (!(nominal > 0 && price > 0)) return null;
  const add = nominal / price, total = s.held_qty + add, avg = (s.cost_basis_idr + nominal) / total;
  return { add, total, avg, change: s.avg_buy_idr ? (avg / s.avg_buy_idr - 1) * 100 : null };
}
