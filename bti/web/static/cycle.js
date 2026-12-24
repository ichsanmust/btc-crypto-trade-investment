// Cycle (spec 2026-12-19-menu-cycle): spot Binance BTCUSDT chart W/D/4H/1H with DCL/WCL markers,
// 4-year lows, and shaded windows for the next DCL/WCL/4-year low. Info only, not a trading signal.
import { activeZone, liveR } from "/static/cycle-math.js";
import { api, connectWs, el, fmtNum, initShell, PALETTE } from "/static/shell.js";

const C = PALETTE;
const WIB = 7 * 3600;
const DAY = 86400;
const STEP = { "1w": 604800, "1d": DAY, "4h": 14400, "1h": 3600 };
const WEEK_ANCHOR = 345600;  // 1970-01-05 Monday 00:00 UTC: Binance weekly candles open on Monday
const TF_KEY = "btcti.cycle.tf";
const PAGE = 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const $ = (id) => document.getElementById(id);
const LAYERS_KEY = "btcti.cycle.layers";
const LIVE_MS = 10000;
const LAYER_DEFAULT = { dcl: true, dcl60: false, wcl: true, wdcl: true, wwcl: true, y4: true, phase: true, long: true, short: true, zone: true };
const MODE_KEY = "btcti.cycle.layer-mode";
const LAYER_MODES = {   // null = "Atur sendiri": the owner's own choice, kept under LAYERS_KEY
  ringkas: { ...Object.fromEntries(Object.keys(LAYER_DEFAULT).map((k) => [k, false])), dcl: true, long: true, short: true, zone: true },
  lengkap: LAYER_DEFAULT,
  custom: null,
};
function customLayers() {
  try { const v = JSON.parse(localStorage.getItem(LAYERS_KEY)); return v ? { ...LAYER_DEFAULT, ...v } : null; }
  catch { return null; }
}
function loadMode() {   // a choice saved before the modes existed stays in force
  const m = localStorage.getItem(MODE_KEY);
  return m in LAYER_MODES ? m : customLayers() ? "custom" : "ringkas";
}
const layerMode = loadMode();
const view = {
  tf: STEP[localStorage.getItem(TF_KEY)] ? localStorage.getItem(TF_KEY) : "1d",
  bars: [], live: [], price: null, loading: false, exhausted: false, token: 0, st: null, markerInfo: new Map(),
  mode: layerMode, layers: { ...(LAYER_MODES[layerMode] || customLayers() || LAYER_DEFAULT) },
  calcOpen: null, calcFor: "",   // calculator: null = open only while a signal runs
};

// ---- helpers ------------------------------------------------------------------------
function fmtDate(ts, withYear = true) {
  if (ts == null) return "—";
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${withYear ? " " + d.getUTCFullYear() : ""}`;
}

function barTime(ts, tf) {
  const s = STEP[tf];
  if (tf === "1w") return Math.floor((ts - WEEK_ANCHOR) / s) * s + WEEK_ANCHOR;
  return Math.floor(ts / s) * s;
}

function fmtPrice(p) {
  return p == null ? "—" : p.toLocaleString("en-US", { maximumFractionDigits: p < 100 ? 2 : 0 });
}

// ---- chart --------------------------------------------------------------------------
const LWC = window.LightweightCharts;
const chart = LWC.createChart($("chart"), {
  autoSize: true,
  layout: { background: { type: "solid", color: C.bg }, textColor: C.muted, fontFamily: FONT, fontSize: 12 },
  grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
  rightPriceScale: { borderColor: C.line, mode: LWC.PriceScaleMode.Normal },
  timeScale: { borderColor: C.line, timeVisible: true, secondsVisible: false, rightOffset: 6 },
  crosshair: {
    mode: LWC.CrosshairMode.Normal,
    vertLine: { color: C.muted, labelBackgroundColor: C.line },
    horzLine: { color: C.muted, labelBackgroundColor: C.line },
  },
  localization: { priceFormatter: (p) => fmtPrice(p) },
});
const series = chart.addCandlestickSeries({
  upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down,
  wickUpColor: C.up, wickDownColor: C.down, priceFormat: { type: "price", precision: 0, minMove: 1 },
});

function futureEnd() {
  const w = view.st && view.st.windows;
  if (!w) return null;
  return Math.max(...["dcl", "wcl", "dcl60", "four_year", "top"].map((k) => (w[k] ? w[k].end : 0)));
}

function render(keepRange) {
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
  if (view.fresh && end) { initialRange(); renderMarkers(); scheduleOverlay(); return; }
  if (range) {  // keep the view put when bars are prepended or future whitespace changes
    const add = keepRange.added || 0;
    chart.timeScale().setVisibleLogicalRange({ from: range.from + add, to: range.to + add });
  }
  renderMarkers();
  scheduleOverlay();
}

function shownBars() {
  // Stored closed bars, then the live ones from Binance that are newer (the running candle included).
  if (!view.bars.length) return view.bars;
  const last = view.bars[view.bars.length - 1].time;
  const extra = view.live.filter((c) => c.time > last);
  return extra.length ? view.bars.concat(extra) : view.bars;
}

function initialRange() {
  // Needs the future whitespace (from the cycle state) to show the windows; until it is there the
  // range would be clipped at the last bar, so stay "fresh" and apply it once the state arrives.
  if (!view.bars.length) return;
  if (futureEnd()) view.fresh = false;
  const n = view.bars.length;
  const tf = view.tf;
  // Lightweight Charts applies its own default view on the frame after the first setData, which
  // would override a range set right now: set it two frames later.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (tf !== view.tf) return;
    if (tf === "1w") chart.timeScale().fitContent();
    else chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 400), to: n + 70 });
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

function renderMarkers() {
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
    const w = view.layers.wcl ? wclTs.get(d.low_ts) : null;
    if (!w && !view.layers.dcl) continue;
    // A WCL is always a DCL too: draw both, DCL right under the bar and the WCL below it
    // (markers on the same bar stack outward in array order; the sort below is stable).
    if (view.layers.dcl) out.push({ time: t + WIB, position: "belowBar", shape: "arrowUp", color: d.failed ? C.down : C.accent, text: w ? "DCL" : "", size: 1 });
    if (w) out.push({ time: t + WIB, position: "belowBar", shape: "arrowUp", color: w.failed ? C.down : C.manage,
      text: (w.confirmed ? "WCL" : "WCL?") + (w.failed ? " ✕" : ""), size: 2 });
    const bar = view.bars.find((c) => c.time === t);
    view.markerInfo.set(t, { d, w, barLow: bar ? bar.low : d.low });
  }
  view.s60Text = s60Labels();
  for (const s of view.layers.dcl60 ? st.dcl60 || [] : []) {
    const t = intraday ? lowestBarOfDay(s.low_ts) : barTime(s.low_ts, view.tf);
    if (t < first || t > last) continue;
    const name = s.final ? "DCL60" : "DCL60?";
    out.push({ time: t + WIB, position: "belowBar", shape: "arrowUp", color: C.sched, size: 1,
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

// ---- overlay: windows and 4-year lines ----------------------------------------------------
let raf = 0;
function scheduleOverlay() {
  if (!raf) raf = requestAnimationFrame(drawOverlay);
}

function xOf(ts) {
  if (!view.bars.length) return null;
  const t = Math.max(barTime(ts, view.tf), view.bars[0].time);
  return chart.timeScale().timeToCoordinate(t + WIB);
}

function drawOverlay() {
  raf = 0;
  const host = $("overlay");
  // The redraw replaces every node: keep the open signal tooltip and keyboard focus on the same dot.
  const focused = host.contains(document.activeElement) ? document.activeElement.dataset.sig : null;
  sigTip.redrawing = true;
  sigDots.clear();
  host.replaceChildren();
  paintOverlay(host);
  if (focused && sigDots.has(focused)) sigDots.get(focused).node.focus({ preventScroll: true });
  sigTip.redrawing = false;
  if (sigTip.key == null) return;
  if (sigDots.has(sigTip.key)) sigDots.get(sigTip.key).render();
  else unpinTip();
}

function paintOverlay(host) {
  const st = view.st;
  if (!st || !view.bars.length) return;
  const w = host.clientWidth;
  const first = view.bars[0].time;
  const on = { dcl: view.layers.wdcl, wcl: view.layers.wwcl, dcl60: view.layers.dcl60, four_year: view.layers.y4, top: view.layers.phase };
  if (view.layers.zone) drawZones(host, st, w);
  if (view.layers.long || view.layers.short) drawSignals(host, st, w);
  if (on.top) drawPhases(host, st, w);
  const bands = [["dcl", "DCL berikutnya"], ["wcl", "WCL berikutnya"], ["dcl60", "DCL 60 hari berikutnya"], ["four_year", "4-year low berikutnya"],
    ["top", "jendela top siklus (3 tahun ± 3 bulan)"]];
  for (const [k, label] of bands) {
    const win = st.windows[k];
    if (!on[k]) continue;
    if (!win || win.end < first) continue;
    const x1 = xOf(win.start), x2 = xOf(win.end + STEP[view.tf]);
    if (x1 == null || x2 == null || x2 < 0 || x1 > w) continue;
    const left = Math.max(0, x1), right = Math.min(w, x2);
    if (right - left < 1) continue;
    const late = win.late_days > 0 ? ` · terlambat ${win.late_days} hari` : "";
    const cls = k === "four_year" ? "y4" : k;
    if (k === "top" && win.late_days > 0 && st.cycles.length && st.cycles[st.cycles.length - 1].top_ts) {
      // window already passed: the cycle top is known, no "late" note
      host.append(el("div", { class: `cycle-band ${cls}`, style: `left:${left}px;width:${right - left}px` }));
      continue;
    }
    const nearEdge = left > w - 170;  // narrow band at the right edge: put its label inside the plot
    host.append(el("div", { class: `cycle-band ${cls}`, style: `left:${left}px;width:${right - left}px` },
      nearEdge ? null : el("span", { class: "tag", text: label + late })));
    if (nearEdge) host.append(el("span", { class: `cycle-edge-tag ${cls}`, text: label + late }));
  }
  const guesses = [["dcl", "DCL", "55–75 hari dari DCL terakhir", 0], ["wcl", "WCL", "28–32 minggu dari WCL terakhir", 1],
    ["four_year", "4Y", "4 tahun ± 3 bulan dari 4-year low terakhir", 2], ["top", "TOP", "3 tahun ± 3 bulan dari 4-year low terakhir", 2],
    ["dcl60", "DCL60", "60 ± 6 hari dari DCL 60 hari terakhir", 3]];
  guesses.forEach(([k, who, rule, n]) => {
    const win = st.windows[k];
    if (!win || !on[k]) return;
    const mid = Math.round((win.start + win.end) / 2);
    const x = xOf(mid);
    if (x == null || x < 0 || x > w) return;
    const lines = [`tengah jendela ${rule}`, `rentang ${fmtDate(win.start)} – ${fmtDate(win.end)}`,
      "perkiraan teori, bukan prediksi"];
    if (win.late_days > 0 && k !== "top") lines.push(`jendela sudah lewat ${win.late_days} hari tanpa ${who} baru`);
    const cyc = st.cycles[st.cycles.length - 1];
    if (k === "top" && cyc && cyc.top_ts) lines.push(`top sejauh ini: ${fmtDate(cyc.top_ts)} · ${fmtPrice(cyc.top)}`);
    const node = el("div", { class: `cycle-guess ${k === "four_year" ? "y4" : k}`, style: `left:${x}px;bottom:${10 + n * 34}px`, tabindex: "0",
      "aria-label": `${k === "top" ? "Perkiraan top siklus" : `Perkiraan ${who} berikutnya`} sekitar ${fmtDate(mid)}` },
      el("span", { class: "tri" }), el("span", { class: "lbl", text: `≈ ${who}` }));
    const title = k === "four_year" ? "Perkiraan 4-year low berikutnya" : k === "top" ? "Perkiraan top siklus" : `Perkiraan ${who} berikutnya`;
    const show = () => showTip(title, `± ${fmtDate(mid)}`, lines, x, host.clientHeight - 10 - n * 34);
    node.addEventListener("mouseenter", show);
    node.addEventListener("focus", show);
    node.addEventListener("mouseleave", hideTip);
    node.addEventListener("blur", hideTip);
    host.append(node);
  });
  for (const f of on.four_year ? st.four_year : []) {
    if (!f.in_data || f.ts < first) continue;
    const x = xOf(f.ts);
    if (x == null || x < 0 || x > w) continue;
    host.append(el("div", { class: "cycle-vline", style: `left:${x}px` },
      el("span", { class: "tag", text: `4Y low ${f.date.slice(0, 4)} · ${fmtPrice(f.low)}` })));
  }
}

chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
  scheduleOverlay();
  if (view.layers.dcl60 && view.s60Text !== undefined && view.s60Text !== s60Labels()) renderMarkers();
  if (r && r.from < 50) loadOlder();
});
new ResizeObserver(scheduleOverlay).observe($("chart"));

// ---- tooltip ----------------------------------------------------------------------------
const HOVER_PX = 14;  // markers are small: accept the pointer this close (horizontally) to one

// Signal dot whose tooltip is open; a click pins it (as on the Spot page) until the next click.
const sigTip = { key: null, pinned: false, redrawing: false };
const sigDots = new Map();   // key -> { node, render } of the dots now on the chart

function showTip(...args) {
  if (!sigTip.pinned) renderTip(...args);
}

function renderTip(who, when, lines, x, y) {
  const tip = $("tip");
  tip.replaceChildren(
    el("div", { class: "tip-head" }, el("span", { class: "tip-who", text: who }),
      el("span", { class: "tip-time num", text: when })),
    el("div", { class: "tip-body", text: lines.join(" · ") }));
  tip.hidden = false;
  const host = $("chart");
  const left = Math.min(x + 14, host.clientWidth - tip.offsetWidth - 8);
  tip.style.left = `${Math.max(8, left)}px`;
  const above = y - tip.offsetHeight - 14;
  tip.style.top = `${above >= 8 ? above : Math.max(8, Math.min(y + 16, host.clientHeight - tip.offsetHeight - 8))}px`;
}

function hideTip() {
  if (sigTip.pinned) return;
  sigTip.key = null;
  $("tip").hidden = true;
}

function unpinTip() {
  sigTip.pinned = false;
  hideTip();
}

document.addEventListener("click", (ev) => {
  if (sigTip.pinned && !ev.target.closest(".chart-tip")) unpinTip();
});

function nearestMarker(point) {
  // The marker sits under its bar's low: match on x within HOVER_PX, and on y from a little above
  // the low to well below it (where the arrow and its label are drawn).
  let best = null;
  for (const [t, info] of view.markerInfo) {
    const x = chart.timeScale().timeToCoordinate(t + WIB);
    if (x == null) continue;
    const dx = Math.abs(x - point.x);
    if (dx > HOVER_PX) continue;
    const yLow = series.priceToCoordinate(info.barLow);
    if (yLow != null && (point.y < yLow - 24 || point.y > yLow + (info.w ? 110 : 70) + (info.s && info.d ? 50 : 0))) continue;
    if (!best || dx < best.dx) best = { dx, info };
  }
  return best && best.info;
}

chart.subscribeCrosshairMove((p) => {
  const info = p && p.point ? nearestMarker(p.point) : null;
  $("chart").style.cursor = info ? "pointer" : "";
  if (!info) { hideTip(); return; }
  const { d, w, s } = info;
  const sLines = s ? [
    s.gap_days != null ? `${s.gap_days} hari dari DCL 60 hari sebelumnya` : "titik awal jadwal",
    s.mid_ts ? `perkiraan jadwal (mid) ${fmtDate(s.mid_ts)}` : null,
    s.final ? null : "belum final: masih bisa pindah sampai hari ke-80 selesai",
  ].filter(Boolean) : [];
  if (!d) { showTip("DCL 60 hari", fmtDate(s.low_ts), [`Low ${fmtPrice(s.low)}`, ...sLines], p.point.x, p.point.y); return; }
  const lines = [
    `Low ${fmtPrice(d.low)}`,
    d.gap_days != null ? `${d.gap_days} hari dari DCL sebelumnya` : "DCL pertama di data",
    d.confirm_ts ? `terkonfirmasi ${fmtDate(d.confirm_ts)} (close > SMA10)` : "belum terkonfirmasi",
  ];
  if (d.translation) lines.push(`translation ${d.translation}`);
  if (d.failed) lines.push("DCL gagal: close harian di bawah low DCL sebelum DCL berikutnya");
  if (w) lines.push(w.gap_weeks != null ? `WCL · ${fmtNum(w.gap_weeks, 1)} minggu dari WCL sebelumnya` : "WCL pertama di data");
  if (w && !w.confirmed) lines.push("WCL masih kandidat");
  if (w && w.failed) lines.push("WCL gagal: close mingguan di bawah low WCL sebelum WCL berikutnya");
  if (s) lines.push(`DCL 60 hari: ${sLines.join(", ")}`);
  showTip(w ? "DCL + WCL" : "DCL", fmtDate(d.low_ts), lines, p.point.x, p.point.y);
});

// ---- swing signals (spec 2026-12-19-cycle-sinyal): boxes, warning zones -------------------
const MAINT = 0.005;   // maintenance margin, rough: isolated liquidation ~ 1/L - MAINT from entry
const MAX_LEV = 10;
const SIZING_KEY = "btcti.cycle.sizing";
const SIZING_DEFAULT = { balance: 1000, long: 2, short: 1 };   // example values, editable in the card
function loadSizing() {
  try { return { ...SIZING_DEFAULT, ...JSON.parse(localStorage.getItem(SIZING_KEY) || "{}") }; }
  catch { return { ...SIZING_DEFAULT }; }
}
const sizing = loadSizing();

/** Highest leverage whose isolated liquidation still lies beyond the stop (1..10). */
function maxLev(s) {
  const dist = Math.abs(s.entry - s.sl) / s.entry;
  return Math.max(1, Math.min(MAX_LEV, Math.floor(1 / (dist + MAINT))));
}

/** Position for a loss of `risk`% of the balance at the stop, and the isolated margin at max leverage. */
function sizeOf(s) {
  const dist = Math.abs(s.entry - s.sl) / s.entry;
  const risk = sizing.balance * (s.side === "long" ? sizing.long : sizing.short) / 100;
  const lev = maxLev(s);
  const pos = Math.min(risk / dist, sizing.balance * lev);
  return { pos, lev, margin: pos / lev, loss: pos * dist, capped: risk / dist > sizing.balance * lev };
}

function sizeText(s) {
  const z = sizeOf(s);
  const pct = s.side === "long" ? sizing.long : sizing.short;
  return `ukuran (saldo ${fmtNum(sizing.balance, 0)} USDT, risiko ${fmtNum(pct, 1)}%): posisi ${fmtNum(z.pos, 0)} USDT · ` +
    `leverage maks ${z.lev}x → margin isolated ${fmtNum(z.margin, 0)} USDT · rugi di stop ${fmtNum(z.loss, 0)} USDT` +
    (z.capped ? " (dibatasi leverage maks)" : "");
}
function yOf(price, h) {
  const y = series.priceToCoordinate(price);
  return y == null ? null : Math.max(-4, Math.min(h + 4, y));
}

function signalTip(s) {
  const long = s.side === "long";
  const dist = Math.abs(s.entry - s.sl) / s.entry * 100;
  const lines = [`entry ${fmtPrice(s.entry)}`, `stop ${fmtPrice(s.sl)} (${fmtNum(dist, 1)}% dari entry)`];
  if (s.open) {
    const r = liveR(s, view.price);
    lines.push(`masih berjalan · ${view.price == null ? "di close harian terakhir" : `sekarang (${fmtPrice(view.price)})`} ${r >= 0 ? "+" : ""}${fmtNum(r, 2)}R`);
  } else {
    const pct = (s.exit / s.entry - 1) * 100 * (long ? 1 : -1);
    lines.push(`keluar ${fmtDate(s.exit_ts)} (${s.reason}) di ${fmtPrice(s.exit)}`,
      `hasil ${s.r >= 0 ? "+" : ""}${fmtNum(s.r, 2)}R (${pct >= 0 ? "+" : ""}${fmtNum(pct, 1)}%)`);
  }
  lines.push(long ? `keluar: close hari ke-40 siklus${s.open ? ` (${fmtDate(s.dcl_ts + 40 * DAY)})` : ""} atau stop` : "keluar: saat DCL berikutnya terkonfirmasi atau stop");
  const L = maxLev(s);
  const liq = long ? s.entry * (1 - (1 / L - MAINT)) : s.entry * (1 + (1 / L - MAINT));
  lines.push(`leverage maks ${L}x: likuidasi isolated sekitar ${fmtPrice(liq)}, masih di luar stop (maintenance margin 0.5%, perkiraan)`);
  lines.push(sizeText(s));
  lines.push("info, bukan saran investasi");
  return lines;
}

function drawSignals(host, st, w) {
  const h = host.clientHeight;
  const last = view.bars[view.bars.length - 1].time;
  for (const s of st.signals || []) {
    if (!view.layers[s.side]) continue;
    const end = s.exit_ts ?? last;
    if (end < view.bars[0].time) continue;
    const x1 = xOf(s.entry_ts), x2 = xOf(end + STEP[view.tf]);
    if (x1 == null || x2 == null || x2 < 0 || x1 > w) continue;
    const left = Math.max(0, x1), right = Math.min(w, x2);
    if (right - left < 1) continue;
    const ye = yOf(s.entry, h), ys = yOf(s.sl, h), yb = yOf(s.best, h);
    if (ye == null || ys == null || yb == null) continue;
    const box = (cls, a, b) => el("div", { class: `cycle-sig ${cls}`,
      style: `left:${left}px;width:${right - left}px;top:${Math.min(a, b)}px;height:${Math.max(1, Math.abs(a - b))}px` });
    host.append(box("risk", ye, ys), box("reward", ye, yb),
      el("div", { class: "cycle-sig-entry", style: `left:${left}px;width:${right - left}px;top:${ye}px` }));
    if (s.open && s.side === "long") drawPlan(host, s, right, w, ye, ys, yb);
    drawSignalDot(host, s, x1, w, h);
  }
}

// Ring at the entry candle and price, same look as the Spot page; details on hover, focus or click.
function drawSignalDot(host, s, x, w, h) {
  const y = series.priceToCoordinate(s.entry);
  if (barTime(s.entry_ts, view.tf) < view.bars[0].time || x < 0 || x > w || y == null || y < 0 || y > h) return;
  const key = `${s.side}:${s.entry_ts}`;
  const title = `${s.side.toUpperCase()} swing${s.open ? " (berjalan)" : ""}`;
  const lines = signalTip(s);
  const node = el("button", { type: "button", "data-sig": key,
    class: `chart-dot ${s.open ? "dot-entry" : s.r > 0 ? "dot-exit-up" : "dot-exit-down"}`,
    style: `left:${x}px;top:${y}px`, "aria-label": `${title}, ${fmtDate(s.entry_ts)}. ${lines.join(". ")}` });
  const render = () => { sigTip.key = key; renderTip(title, fmtDate(s.entry_ts), lines, x, y); };
  const show = () => { if (!sigTip.pinned && !sigTip.redrawing) render(); };
  const hide = () => { if (!sigTip.redrawing) hideTip(); };
  node.addEventListener("mouseenter", show);
  node.addEventListener("focus", show);
  node.addEventListener("mouseleave", hide);
  node.addEventListener("blur", hide);
  node.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (sigTip.pinned && sigTip.key === key) { unpinTip(); return; }
    sigTip.pinned = true;
    render();
  });
  sigDots.set(key, { node, render });
  host.append(node);
}

// Running long: dashed box from today to the planned exit (close of day 40 after the DCL low).
function drawPlan(host, s, from, w, ye, ys, yb) {
  const exitTs = s.dcl_ts + 40 * DAY;
  const x2 = xOf(exitTs + DAY);
  if (x2 == null || x2 <= from) return;
  const right = Math.min(w, x2);
  const top = Math.min(ye, ys, yb), bottom = Math.max(ye, ys, yb);
  host.append(
    el("div", { class: "cycle-sig-plan", style: `left:${from}px;width:${right - from}px;top:${top}px;height:${Math.max(1, bottom - top)}px` }),
    el("div", { class: "cycle-sig-entry plan", style: `left:${from}px;width:${right - from}px;top:${ye}px` }));
}

function drawZones(host, st, w) {
  const last = view.bars[view.bars.length - 1].time;
  for (const z of st.zones || []) {
    const end = z.end ?? last + STEP[view.tf];
    if (end < view.bars[0].time) continue;
    const x1 = xOf(z.start), x2 = xOf(end);
    if (x1 == null || x2 == null || x2 < 0 || x1 > w) continue;
    const left = Math.max(0, x1), right = Math.min(w, x2);
    if (right - left < 1) continue;
    host.append(el("div", { class: `cycle-zone${z.kind === "jendela WCL" ? " wcl" : ""}${right - left < 8 ? " thin" : ""}`,
      style: `left:${left}px;width:${right - left}px`, title: `zona waspada · ${z.kind}` }));
  }
}


// ---- 4-year phases: ~3 years bull (low → top), ~1 year bear (top → next low) ----------------
const MONTH = 30.44 * 86400;
function fitLabel(px, ...texts) {
  // the longest text that fits the segment (about 6.5 px per character at --fs-xs, plus padding)
  const t = texts.find((x) => x && x.length * 6.5 + 12 <= px);
  return t ? el("span", { class: "lbl", text: t }) : null;
}

function drawPhases(host, st, w) {
  const strip = el("div", { class: "cycle-phase-strip" });
  const y4 = st.windows.four_year;
  const guessLow = y4 ? Math.round((y4.start + y4.end) / 2) : null;
  const last = view.bars[view.bars.length - 1].time;
  const seg = (cls, from, to, label, tip, short) => {
    const x1 = xOf(from), x2 = xOf(to);
    if (x1 == null || x2 == null || x2 < 0 || x1 > w) return;
    const left = Math.max(0, x1), right = Math.min(w, x2);
    if (right - left < 2) return;
    const node = el("div", { class: `cycle-phase ${cls}`, style: `left:${left}px;width:${right - left}px`, tabindex: "0", "aria-label": `${label}. ${tip.join(". ")}` },
      fitLabel(right - left, label, short));
    const show = (e) => showTip(label, `${fmtDate(from)} – ${fmtDate(to)}`, tip, e && e.offsetX != null ? left + e.offsetX : (left + right) / 2, 30);
    node.addEventListener("mousemove", show);
    node.addEventListener("focus", show);
    node.addEventListener("mouseleave", hideTip);
    node.addEventListener("blur", hideTip);
    strip.append(node);
  };
  const nowBar = shownBars()[shownBars().length - 1];
  for (const c of st.cycles) {
    if (!c.top_ts) continue;
    if (!c.final && st.now.phase === "bull") {
      // still inside the ~3-year bull: the bull runs up to today
      const m = Math.round((last - c.low_ts) / MONTH);
      seg("bull", c.low_ts, last + STEP[view.tf], `Bull berjalan · ${m} bln · top sejauh ini ${fmtPrice(c.top)}`,
        [`sejak 4-year low ${fmtPrice(c.low)}`, `top sejauh ini ${fmtDate(c.top_ts)} · ${fmtPrice(c.top)}`, "teori: ± 3 tahun naik"],
        `Bull ${m} bln`);
      continue;
    }
    const bullM = Math.round((c.top_ts - c.low_ts) / MONTH);
    seg("bull", c.low_ts, c.top_ts, `Bull · ${bullM} bln · ×${fmtNum(c.top / c.low, 1)}`,
      [`dari 4-year low ${fmtPrice(c.low)} ke top ${fmtPrice(c.top)}`, "teori: ± 3 tahun naik", c.final ? "top final" : "top sejauh ini, bisa berubah"],
      `Bull ${bullM} bln`);
    const next = st.cycles.find((x) => x.low_ts === c.end_ts);
    if (next) {
      const bearM = Math.round((c.end_ts - c.top_ts) / MONTH);
      seg("bear", c.top_ts, c.end_ts, `Bear · ${bearM} bln · −${fmtNum((1 - next.low / c.top) * 100, 0)}%`,
        [`dari top ${fmtPrice(c.top)} ke 4-year low ${fmtPrice(next.low)}`, "teori: ± 1 tahun turun"], `Bear ${bearM} bln`);
      continue;
    }
    // last cycle: the bear runs from the top up to today, then the estimate runs to the end of the
    // 4-year window (the next 4-year low is expected inside it)
    if (last <= c.top_ts) continue;
    const runM = Math.round((last - c.top_ts) / MONTH);
    const down = fmtNum((1 - nowBar.close / c.top) * 100, 0);
    seg("bear", c.top_ts, last + STEP[view.tf], `Bear berjalan · ${runM} bln · −${down}%`,
      [`dari top ${fmtPrice(c.top)} sampai hari ini`, `harga sekarang ${fmtPrice(nowBar.close)}, ${down}% di bawah top`,
       "teori: ± 1 tahun turun sampai 4-year low"], `Bear ${runM} bln`);
    if (y4 && y4.end > last) {
      seg("bear guess", last + STEP[view.tf], y4.end + STEP[view.tf], "perkiraan 4-year low",
        [`jendela 4-year low ${fmtDate(y4.start)} – ${fmtDate(y4.end)}`, `tengah jendela ± ${fmtDate(guessLow)}`,
         "bear selesai saat 4-year low baru terbentuk"], "perkiraan");
    }
  }
  host.append(strip);
  for (const c of st.cycles) {
    if (!c.top_ts) continue;
    const x = xOf(c.top_ts);
    if (x == null || x < 0 || x > w || c.top_ts < view.bars[0].time) continue;
    host.append(el("div", { class: `cycle-topline${x > w - 300 ? " flip" : ""}`, style: `left:${x}px` },
      el("span", { class: "tag", text: `Top ${fmtDate(c.top_ts).slice(-4)} · ${fmtPrice(c.top)}${c.final ? "" : " (sejauh ini)"}` })));
  }
}

// ---- data -----------------------------------------------------------------------------
async function loadBars() {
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
    setPrice(null);   // no bars = no polling: do not keep an old price in the R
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

async function pollLive() {
  // Running candle (and any closed ones the 5-minute sync has not stored yet) straight from Binance.
  const token = view.token;
  if (!view.bars.length || document.hidden) return;
  try {
    const r = await api(`/api/cycle/live?tf=${view.tf}`);
    if (token !== view.token) return;
    if (!r.candles.length) {
      setPrice(null);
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
    setPrice(run.close);
    $("live-note").textContent = `live · ${fmtPrice(run.close)} · diperbarui tiap 10 detik`;
  } catch {
    // keep the chart; the next poll retries. The R falls back to the last daily close.
    if (token !== view.token) return;
    setPrice(null);
    $("live-note").textContent = "live terputus, menampilkan data tersimpan";
  }
}

function setTf(tf) {
  view.tf = tf;
  localStorage.setItem(TF_KEY, tf);
  for (const b of $("tf").querySelectorAll("button")) b.classList.toggle("on", b.dataset.tf === tf);
  loadBars();
}

// ---- card -------------------------------------------------------------------------------



function sizingInputs() {
  const num = (key, step, label, unit) => {
    const input = el("input", { type: "number", class: "cyc-num", min: "0", step, value: String(sizing[key]), "aria-label": label });
    input.addEventListener("change", () => {
      const v = Number(input.value);
      if (!(v > 0)) { input.value = String(sizing[key]); return; }
      sizing[key] = v;
      localStorage.setItem(SIZING_KEY, JSON.stringify(sizing));
      renderCard();
      scheduleOverlay();
    });
    return el("label", { class: "cyc-field" }, el("span", { text: label }),
      el("span", { class: "cyc-field-in" }, input, el("span", { class: "cyc-unit", text: unit })));
  };
  return el("div", { class: "cyc-calc" },
    num("balance", "10", "Saldo", "USDT"),
    num("long", "0.5", "Risiko long", "%"),
    num("short", "0.5", "Risiko short", "%"));
}

function openSignalBlock(st) {
  const open = (st.signals || []).filter((s) => s.open);
  const cell = (label, value, sub, cls = "") => el("div", { class: "cyc-calc-cell" },
    el("span", { class: "cyc-calc-lbl", text: label }), el("b", { class: cls, text: value }), sub ? el("span", { class: "cyc-calc-sub", text: sub }) : null);
  const blocks = open.map((s) => {
    const dist = Math.abs(s.entry - s.sl) / s.entry * 100;
    const z = sizeOf(s);
    const risk = s.side === "long" ? sizing.long : sizing.short;
    const long = s.side === "long";
    return el("div", { class: "cyc-pos" },
      el("div", { class: "cyc-pos-head" },
        el("span", { class: `cyc-badge ${long ? "up" : "down"}`, text: `${s.side.toUpperCase()} sejak ${fmtDate(s.entry_ts)}` }),
        el("span", {}, `entry ${fmtPrice(s.entry)} · stop ${fmtPrice(s.sl)} `, el("span", { class: "muted", text: `(${fmtNum(dist, 1)}% dari entry)` }))),
      el("div", { class: "cyc-calc-cells" },
        cell("Ukuran posisi", `${fmtNum(z.pos, 0)} USDT`, z.capped ? "dibatasi leverage maks" : `${fmtNum(z.pos / sizing.balance * 100, 0)}% saldo`),
        cell("Leverage maks", `${z.lev}x`, "likuidasi di luar stop"),
        cell("Margin isolated", `${fmtNum(z.margin, 0)} USDT`, `${fmtNum(z.margin / sizing.balance * 100, 1)}% saldo`),
        cell("Rugi kalau kena stop", `−${fmtNum(z.loss, 0)} USDT`, `${fmtNum(risk, 1)}% saldo`, "down")));
  });
  if (!blocks.length) blocks.push(el("div", { class: "cyc-pos-empty muted", text: "Tidak ada sinyal berjalan. Ukuran dihitung saat sinyal berikutnya muncul." }));
  const running = open.map((s) => `${s.side}${s.entry_ts}`).join();
  if (running !== view.calcFor) { view.calcFor = running; view.calcOpen = null; }   // a new signal opens it again
  const box = el("details", { class: "cyc-signal", open: view.calcOpen ?? open.length > 0 },
    el("summary", { class: "cyc-signal-title" }, el("span", { text: "Kalkulator posisi" }),
      el("span", { class: "muted", text: open.length ? "isi saldo terbaru tiap ada sinyal baru · contoh, bukan saran" : "terbuka otomatis saat ada sinyal" })),
    el("div", { class: "cyc-signal-body" }, ...blocks, sizingInputs()));
  box.firstChild.addEventListener("click", () => { view.calcOpen = !box.open; });
  return box;
}

function tile(label, main, sub, cls = "") {
  return el("div", { class: "cyc-tile" }, el("span", { class: "cyc-tile-lbl", text: label }),
    el("span", { class: `cyc-tile-main ${cls}`, text: main }), el("span", { class: "cyc-tile-sub" }, ...[].concat(sub)));
}

function shortWin(win) {
  return win ? `${fmtDate(win.start, false)} – ${fmtDate(win.end)}` : "—";
}

function openText(open) {
  return open.map((s) => {
    const r = liveR(s, view.price);
    return `${s.side.toUpperCase()} ${r >= 0 ? "+" : "−"}${fmtNum(Math.abs(r), 2)}R`;
  }).join(" · ");
}

// Latest live price (null = none): refresh only the R text, so the calculator inputs keep focus.
function setPrice(price) {
  view.price = price;
  const open = ((view.st && view.st.signals) || []).filter((s) => s.open);
  const node = $("card").querySelector(".sig-now .cyc-tile-main");
  if (node && open.length) node.textContent = openText(open);
  scheduleOverlay();
}

function renderCard() {
  const st = view.st;
  const card = $("card");
  const data = st.data || {};
  const lastDay = data.last && data.last["1d"];
  $("data-note").textContent = "BTCUSDT spot Binance" + (lastDay ? ` · candle harian terakhir ${fmtDate(lastDay)}` : "");
  if (!st.ready) {
    const msg = data.error
      ? `Gagal mengambil data dari Binance (${data.error}). Dicoba lagi otomatis.`
      : data.filling ? "Data sedang dimuat dari Binance (sekali saja, beberapa menit)…" : "Data belum cukup untuk menghitung siklus.";
    card.replaceChildren(el("div", { class: `empty${data.error ? " down" : ""}`, text: msg }));
    return;
  }
  const n = st.now;
  const lastDcl = st.dcl[st.dcl.length - 1];
  const done = st.wcl.filter((w) => w.confirmed);
  const lastWcl = done[done.length - 1];
  const cand = st.wcl.length && !st.wcl[st.wcl.length - 1].confirmed ? st.wcl[st.wcl.length - 1] : null;
  const f = st.four_year[st.four_year.length - 1];
  const open = (st.signals || []).filter((s) => s.open);
  const zone = activeZone(st.zones, Date.now() / 1000);

  const phase = n.phase;
  const part = (text, cls = "") => el("span", { class: cls, text });
  const lead = el("p", { class: "cyc-lead" },
    el("b", {}, ...(open.length ? open.flatMap((s, i) => [i ? " dan " : "Sinyal ", part(s.side.toUpperCase(), s.side === "long" ? "up" : "down")]).concat(" berjalan.") : ["Tidak ada sinyal berjalan."])),
    " ", phase ? part(`Fase ${phase}`, phase === "bear" ? "down" : "up") : part("Fase belum diketahui", "warn"),
    `, hari ke-${n.dcl_day} sejak DCL`, n.failed ? part(" (DCL gagal)", "down") : null, ", ",
    zone ? part(`zona waspada (${zone.kind})`, "warn") : "bukan zona waspada", ".");
  const tiles = el("div", { class: "cyc-tiles" },
    tile("Fase 4-year", phase ? phase : "belum diketahui", `bulan ke-${n.four_year_month} · 4-year low ${shortWin(st.windows.four_year)}`,
      phase === "bear" ? "down" : phase === "bull" ? "up" : "warn"),
    tile("DCL", n.failed ? `hari ke-${n.dcl_day} · gagal` : `hari ke-${n.dcl_day}`,
      `low ${fmtPrice(lastDcl.low)} · berikutnya ${shortWin(st.windows.dcl)}`, n.failed ? "down" : ""),
    tile("WCL", lastWcl ? `minggu ke-${n.wcl_week}` : "—",
      lastWcl ? `berikutnya ${shortWin(st.windows.wcl)}${lastWcl.failed ? " · terakhir gagal" : ""}` : "belum ada WCL terkonfirmasi"),
    open.length
      ? tile("Sinyal", openText(open),
          [`muncul ${fmtDate(open[0].entry_ts)} · `, open[0].side === "long" ? `keluar ${fmtDate(open[0].dcl_ts + 40 * DAY)} atau stop` : "keluar saat DCL berikutnya atau stop",
            zone ? el("span", { class: "warn", text: " · zona waspada" }) : null], open[0].side === "long" ? "up" : "down")
      : tile("Sinyal", "tidak ada", zone ? el("span", { class: "warn", text: `zona waspada (${zone.kind})` }) : "menunggu DCL terkonfirmasi"));

  if (open.length) tiles.lastElementChild.classList.add("sig-now");
  const y4 = st.windows.four_year, nowTs = Date.now() / 1000, y4c = st.four_year_candidate;
  const remind = nowTs < y4.start ? null : el("p", { class: "cyc-remind" },
    nowTs < y4.end ? `Jendela 4-year low berjalan sampai ${fmtDate(y4.end)} (${Math.ceil((y4.end - nowTs) / DAY)} hari lagi). ` : `Jendela 4-year low sudah berakhir ${fmtDate(y4.end)}. `,
    y4c ? `Low terendah sejauh ini ${fmtPrice(y4c.low)} (${fmtDate(y4c.ts)}), masih bisa berubah. ` : "",
    el("a", { href: "/settings#four-year", text: "Masukkan di Setting" }), " kalau sudah jelas.");

  const ss = st.signal_stats;
  const kv = (k, ...v) => [el("dt", { text: k }), el("dd", {}, ...v)];
  const badge = (text, cls) => el("span", { class: `cyc-badge ${cls}`, text });
  const winBits = (win, unit) => win
    ? [`${fmtDate(win.start, false)} – ${fmtDate(win.end)} `, el("span", { class: "muted", text: `(${unit})` }),
       win.late_days > 0 ? badge(`terlambat ${win.late_days} hari`, "late") : null]
    : ["—"];
  const dcard = (title, status, ...rows) => el("div", { class: "cyc-dcard" },
    el("div", { class: "cyc-dcard-head" }, el("span", { text: title }), status), el("dl", {}, ...rows.flat()));
  const c4 = st.cycles && st.cycles[st.cycles.length - 1];
  const ph = n.phase;
  const cycleCards = el("div", { class: "cyc-dgrid" },
    dcard("DCL", n.failed ? badge("gagal", "down") : badge("aman", "up"),
      kv("Terakhir", `${fmtDate(lastDcl.low_ts)} · low ${fmtPrice(lastDcl.low)}`),
      kv("Sekarang", `hari ke-${n.dcl_day}`, n.translation_so_far ? el("span", { class: "muted", text: ` · translation ${n.translation_so_far}` }) : null),
      kv("Berikutnya", ...winBits(st.windows.dcl, "55–75 hari"))),
    dcard("WCL", lastWcl ? (lastWcl.failed ? badge("gagal", "down") : badge("aman", "up")) : null,
      ...(lastWcl ? [kv("Terakhir", `${fmtDate(lastWcl.low_ts)} · low ${fmtPrice(lastWcl.low)}`), kv("Sekarang", `minggu ke-${n.wcl_week}`),
        kv("Berikutnya", ...winBits(st.windows.wcl, "28–32 minggu"))] : [kv("Status", "belum ada WCL terkonfirmasi")]),
      cand ? kv("Kandidat", `${fmtDate(cand.low_ts)} · ${fmtPrice(cand.low)}`, el("span", { class: "muted", text: " · belum terkonfirmasi" })) : []),
    dcard("4-year", ph ? badge(ph, ph === "bear" ? "down" : "up") : badge("fase belum diketahui", "late"),
      kv("Low terakhir", `${fmtDate(f.ts)} · ${fmtPrice(f.low)}`),
      kv("Sekarang", `bulan ke-${n.four_year_month}`, el("span", { class: "muted", text: " · teori 3 tahun naik + 1 tahun turun" })),
      kv("Low berikutnya", ...winBits(st.windows.four_year, "48 ± 3 bulan")),
      c4 && c4.top_ts ? kv("Top sejauh ini", `${fmtDate(c4.top_ts)} · ${fmtPrice(c4.top)}`) : [],
      ph ? [] : kv("Catatan", el("span", { class: "warn", text: "4-year low baru belum dimasukkan di Setting; sinyal short mati sampai diisi" }))));
  const statCard = (k) => {
    const x = ss && ss[k];
    const cls = k === "long" ? "up" : "down";
    if (!x || !x.n) return el("div", { class: "cyc-stat" }, el("span", { class: `cyc-stat-side ${cls}`, text: k.toUpperCase() }), el("span", { class: "muted", text: "belum ada sinyal" }));
    const cell = (v, l) => el("div", {}, el("b", { text: v }), el("span", { text: l }));
    return el("div", { class: "cyc-stat" }, el("span", { class: `cyc-stat-side ${cls}`, text: k.toUpperCase() }),
      el("div", { class: "cyc-stat-cells" }, cell(String(x.n), "sinyal"), cell(`${x.win_pct}%`, "win"),
        cell(`${x.avg_r >= 0 ? "+" : "−"}${fmtNum(Math.abs(x.avg_r), 2)}R`, "rata-rata"), cell(x.pf == null ? "-" : fmtNum(x.pf, 2), "PF")));
  };
  const details = el("details", { class: "cyc-details" }, el("summary", { text: "Detail siklus dan riwayat sinyal" }),
    el("h4", { class: "cyc-dtitle", text: "Siklus sekarang" }), cycleCards,
    el("h4", { class: "cyc-dtitle", text: "Riwayat sinyal" }, el("span", { class: "muted", text: " · sejak 2017, fee 0.1%" })),
    el("div", { class: "cyc-stats" }, statCard("long"), statCard("short")));
  const rows = [remind, lead, tiles, openSignalBlock(st), details].filter(Boolean);
  if (data.error) rows.push(el("div", { class: "note down", text: `Gagal mengambil data terbaru dari Binance (${data.error}); yang tampil data tersimpan terakhir.` }));
  const wasOpen = card.querySelector("details.cyc-details")?.open;
  card.replaceChildren(...rows);
  if (wasOpen) card.querySelector("details.cyc-details").open = true;
}

async function loadState() {
  try {
    view.st = await api("/api/cycle/state");
    renderCard();
    render({ added: 0 });
    if ((!view.st.ready || view.st.data.filling || view.st.data.error) && !view.polling) {
      view.polling = true;
      setTimeout(async () => { view.polling = false; await loadState(); if (!view.bars.length) loadBars(); }, 10000);
    }
  } catch (e) {
    $("card").replaceChildren(el("div", { class: "empty", text: `Gagal memuat data siklus: ${e.message || e}` }));
  }
}

// ---- layer toggles ------------------------------------------------------------------------
function renderToggles() {
  for (const b of document.querySelectorAll("[data-layer]")) {
    const on = !!view.layers[b.dataset.layer];
    b.classList.toggle("off", !on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.disabled = view.mode !== "custom";   // in the presets the buttons are only the legend of what is drawn
    b.hidden = b.disabled && !on;
  }
  for (const g of document.querySelectorAll(".cycle-layers .cyc-group")) g.hidden = ![...g.querySelectorAll("[data-layer]")].some((b) => !b.hidden);
  for (const b of $("layer-mode").querySelectorAll("button")) {
    b.classList.toggle("on", b.dataset.mode === view.mode);
    b.setAttribute("aria-pressed", String(b.dataset.mode === view.mode));
  }
  const l = view.layers;
  $("guess-note").hidden = !(l.wdcl || l.wwcl || l.dcl60 || l.y4 || l.phase);
}

$("layer-mode").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]");
  if (!b || b.dataset.mode === view.mode) return;
  view.mode = b.dataset.mode;
  localStorage.setItem(MODE_KEY, view.mode);
  // the first "Atur sendiri" starts from what is on the chart now
  view.layers = { ...(LAYER_MODES[view.mode] || customLayers() || view.layers) };
  renderToggles();
  renderMarkers();
  scheduleOverlay();
});

$("layers").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-layer]");
  if (!b) return;
  view.layers[b.dataset.layer] = !view.layers[b.dataset.layer];
  localStorage.setItem(LAYERS_KEY, JSON.stringify(view.layers));
  renderToggles();
  renderMarkers();
  scheduleOverlay();
});

// ---- boot -------------------------------------------------------------------------------
$("fit").addEventListener("click", () => {
  chart.priceScale("right").applyOptions({ autoScale: true });
  chart.timeScale().fitContent();
});
$("tf").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tf]");
  if (b && b.dataset.tf !== view.tf) setTf(b.dataset.tf);
});
initShell();
connectWs(() => {});  // nav price and status only
view.stateLoaded = loadState();
setTf(view.tf);
setInterval(loadState, 5 * 60 * 1000);
setInterval(pollLive, LIVE_MS);
renderToggles();
