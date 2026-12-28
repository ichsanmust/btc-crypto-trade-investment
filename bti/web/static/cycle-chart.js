// Cycle page: the candles (stored, older and live ones), the view range, and the DCL/WCL markers.
import { LWC } from "/static/chart-base.js";
import { $, barTime, chart, fmtPrice, series, shownBars, STEP, TF_KEY, view } from "/static/cycle-base.js";
import { scheduleOverlay } from "/static/cycle-overlay.js";
import { prefs } from "/static/cycle-prefs.js";
import { api, DAY, fmtDay as fmtDate, PALETTE as C, WIB } from "/static/shell.js";

const PAGE = 1000;

function futureEnd() {
  const w = view.st && view.st.windows;
  if (!w) return null;
  return Math.max(...["dcl", "wcl", "dcl60", "four_year", "top"].map((k) => (w[k] ? w[k].end : 0)));
}

export function render(keepRange) {
  const range = keepRange ? chart.timeScale().getVisibleLogicalRange() : null;
  const s = STEP[view.tf];
  const all = shownBars();
  const data = all.map((c) => ({ time: c.time + WIB, open: c.open, high: c.high, low: c.low, close: c.close }));
  const end = futureEnd();
  if (all.length && end) {
    let t = all[all.length - 1].time + s;
    const stop = barTime(end, view.tf) + 3 * s;
    while (t <= stop) { data.push({ time: t + WIB }); t += s; }
  }
  series.setData(data);
  // a range still being applied reads back as the library's default one: apply it again, do not keep that
  if ((view.fresh || view.ranging) && end) { initialRange(); renderMarkers(); scheduleOverlay(); return; }
  if (range) {  // keep the view put when bars are prepended or future whitespace changes
    const add = keepRange.added || 0;
    chart.timeScale().setVisibleLogicalRange({ from: range.from + add, to: range.to + add });
  }
  renderMarkers();
  scheduleOverlay();
}

function initialRange() {
  // Needs the future whitespace (from the cycle state) to show the windows; until it is there the
  // range would be clipped at the last bar, so stay "fresh" and apply it once the state arrives.
  if (!view.bars.length) return;
  if (futureEnd()) view.fresh = false;
  const n = view.bars.length;
  const tf = view.tf, turn = view.ranging = (view.ranging || 0) + 1;
  // Lightweight Charts applies its own default view on the frame after the first setData, which
  // would override a range set right now: set it two frames later.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (tf !== view.tf || turn !== view.ranging) return;
    if (tf === "1w") chart.timeScale().fitContent();
    else chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 400), to: n + 70 });
    requestAnimationFrame(() => requestAnimationFrame(() => { if (view.ranging === turn) view.ranging = 0; }));
  }));
}

// ---- markers ------------------------------------------------------------------------
function lowestBarOfDay(dayTs) {
  // 4H/1H: place the marker on the bar with the lowest low inside that UTC day, when loaded
  let best = null;
  for (const c of view.bars) {
    if (c.time < dayTs) continue;
    if (c.time >= dayTs + DAY) break;
    if (!best || c.low < best.low) best = c;
  }
  return best ? best.time : barTime(dayTs, view.tf);
}

// Dates next to the 60-day markers need room: lows can be 40 days apart, a label is about 75 px wide.
function s60Labels() {
  return chart.timeScale().options().barSpacing * (DAY / STEP[view.tf]) * 40 >= 75;
}

export function renderMarkers() {
  view.markerInfo = new Map();
  const st = view.st;
  if (!st || !st.ready || !view.bars.length) { series.setMarkers([]); return; }
  const first = view.bars[0].time;
  const last = view.bars[view.bars.length - 1].time;
  const intraday = view.tf === "4h" || view.tf === "1h";
  const wclTs = new Map(st.wcl.map((w) => [w.low_ts, w]));
  const out = [];
  for (const d of st.dcl) {
    const t = intraday ? lowestBarOfDay(d.low_ts) : barTime(d.low_ts, view.tf);
    if (t < first || t > last) continue;
    const w = prefs.layers.wcl ? wclTs.get(d.low_ts) : null;
    if (!w && !prefs.layers.dcl) continue;
    // A WCL is always a DCL too: draw both, DCL right under the bar and the WCL below it
    // (markers on the same bar stack outward in array order; the sort below is stable).
    if (prefs.layers.dcl) out.push({ time: t + WIB, position: "belowBar", shape: "arrowUp", color: d.failed ? C.down : C.text, text: w ? "DCL" : "", size: 1 });
    if (w) out.push({ time: t + WIB, position: "belowBar", shape: "arrowUp", color: w.failed ? C.down : C.manage,
      text: (w.confirmed ? "WCL" : "WCL?") + (w.failed ? " gagal" : ""), size: 2 });
    const bar = view.bars.find((c) => c.time === t);
    view.markerInfo.set(t, { d, w, barLow: bar ? bar.low : d.low });
  }
  view.s60Text = s60Labels();
  for (const s of prefs.layers.dcl60 ? st.dcl60 || [] : []) {
    const t = intraday ? lowestBarOfDay(s.low_ts) : barTime(s.low_ts, view.tf);
    if (t < first || t > last) continue;
    const name = s.final ? "DCL60" : "DCL60?";
    out.push({ time: t + WIB, position: "belowBar", shape: "arrowUp", color: C.muted, size: 1,
      text: view.s60Text ? `${name} ${fmtDate(s.low_ts, false)}` : "" });
    if (view.s60Text && s.mid_ts) {   // size 0: text only, stacked under the arrow
      out.push({ time: t + WIB, position: "belowBar", shape: "circle", color: C.muted, size: 0, text: `mid ${fmtDate(s.mid_ts, false)}` });
    }
    const had = view.markerInfo.get(t);
    const bar = view.bars.find((c) => c.time === t);
    view.markerInfo.set(t, { ...(had || {}), s, barLow: bar ? bar.low : s.low });
  }
  out.sort((a, b) => a.time - b.time);
  series.setMarkers(out);
}

chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
  scheduleOverlay();
  if (prefs.layers.dcl60 && view.s60Text !== undefined && view.s60Text !== s60Labels()) renderMarkers();
  if (r && r.from < 50) loadOlder();
});

// ---- data -----------------------------------------------------------------------------
let onPrice = () => {};   // (live price or null, today's daily candle)
export const whenPrice = (fn) => { onPrice = fn; };

export async function loadBars() {
  const token = ++view.token;
  $("chart-loader").hidden = false;
  $("loader-text").textContent = "Memuat chart…";
  view.bars = [];
  view.live = [];
  view.exhausted = false;
  try {
    const bars = await api(`/api/cycle/candles?tf=${view.tf}&limit=${PAGE}`);
    // first draw waits for the cycle state: the future whitespace must exist when the range is set
    await view.stateLoaded;
    if (token !== view.token) return;
    view.bars = bars;
    view.exhausted = bars.length < PAGE;
    chart.priceScale("right").applyOptions({ mode: view.tf === "1w" ? LWC.PriceScaleMode.Logarithmic : LWC.PriceScaleMode.Normal });
    view.fresh = true;
    render(null);
    initialRange();
    if (!bars.length) $("loader-text").textContent = "Data sedang dimuat dari Binance…";
    else { $("chart-loader").hidden = true; pollLive(); }
  } catch (e) {
    if (token !== view.token) return;
    $("loader-text").textContent = `Gagal memuat chart: ${e.message || e}`;
    onPrice(null, view.day);   // no bars = no polling: do not keep an old price in the R
    $("live-note").textContent = "";
  }
}

async function loadOlder() {
  if (view.loading || view.exhausted || !view.bars.length) return;
  view.loading = true;
  const token = view.token;
  try {
    const older = await api(`/api/cycle/candles?tf=${view.tf}&before=${view.bars[0].time}&limit=${PAGE}`);
    if (token !== view.token) return;
    if (older.length < PAGE) view.exhausted = true;
    if (older.length) {
      view.bars = older.concat(view.bars);
      render({ added: older.length });
    }
  } catch {
    // keep what is shown; the next scroll retries
  } finally {
    view.loading = false;
  }
}

export async function pollLive() {
  // Running candle (and any closed ones the 5-minute sync has not stored yet) straight from Binance.
  const token = view.token;
  if (!view.bars.length || document.hidden) return;
  try {
    const r = await api(`/api/cycle/live?tf=${view.tf}`);
    if (token !== view.token) return;
    if (!r.candles.length) {
      onPrice(null, r.day);
      $("live-note").textContent = r.error ? "live terputus, menampilkan data tersimpan" : "";
      return;
    }
    const step = STEP[view.tf];
    const last = view.bars[view.bars.length - 1].time;
    if (r.candles[0].time > last + step) {
      // page open for a while: fetch the closed bars stored since, so there is no hole before the live ones
      const fresh = await api(`/api/cycle/candles?tf=${view.tf}&limit=200`);
      if (token !== view.token) return;
      view.bars = view.bars.concat(fresh.filter((c) => c.time > last));
    }
    view.live = r.candles;
    render({ added: 0 });
    const run = r.candles[r.candles.length - 1];
    onPrice(run.close, r.day);
    $("live-note").textContent = `Harga live ${fmtPrice(run.close)}, diperbarui tiap 10 detik`;
  } catch {
    // keep the chart; the next poll retries. The R falls back to the last daily close.
    if (token !== view.token) return;
    onPrice(null, view.day);
    $("live-note").textContent = "live terputus, menampilkan data tersimpan";
  }
}

export function setTf(tf) {
  view.tf = tf;
  localStorage.setItem(TF_KEY, tf);
  for (const b of $("tf").querySelectorAll("button")) b.classList.toggle("on", b.dataset.tf === tf);
  loadBars();
}
