// Spot page: the chart with the average buy line, buy/sell markers, warning zones and the position in the daily cycle.
import { fitLayer, LWC, makeChart, placeTip as putTip } from "/static/chart-base.js";
import { DAY, el, fmtDayWib, fmtDT, fmtNum, PALETTE as C, WIB } from "/static/shell.js";
import { $, btc, pairText, pct, rp, rpSigned, SAT, sign, st, STEP } from "/static/spot-base.js";
import { indexAt } from "/static/spot-math.js";

const VISIBLE_BARS = 150;
const view = { series: null, avgLine: null, simLine: null, groups: [], pinned: null };

export const chart = makeChart($("chart"), (p) => fmtNum(p, st.quote === "USDT" ? 2 : 0), () => STEP[st.tf]);

function priceFmt() {
  return st.quote === "USDT" ? { precision: 2, minMove: 0.01 } : { precision: 0, minMove: 1 };
}

export function buildSeries() {
  if (view.series) chart.removeSeries(view.series);
  view.avgLine = null;
  view.simLine = null;
  const pf = { type: "price", ...priceFmt() };
  view.series = st.mode === "line"
    ? chart.addLineSeries({ color: C.accent, lineWidth: 2, priceFormat: pf })
    : chart.addCandlestickSeries({
      upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down,
      wickUpColor: C.up, wickDownColor: C.down, priceFormat: pf,
    });
}

const bar = (x) => (st.mode === "line" ? { time: x.time + WIB, value: x.close }
  : { time: x.time + WIB, open: x.open, high: x.high, low: x.low, close: x.close });

function drawAvgLine() {
  const price = st.chart.avg_buy_price;
  if (view.avgLine && price) { view.avgLine.applyOptions({ price }); return; }
  if (view.avgLine) view.series.removePriceLine(view.avgLine);
  view.avgLine = price ? view.series.createPriceLine({ price, color: C.text, lineWidth: 1, lineStyle: LWC.LineStyle.Dashed,
    axisLabelVisible: true, title: "Avg buy" }) : null;
}

/** Only the newest candles and the two lines: the view, the markers and an open tooltip stay as they are. */
export function updateChart(fresh) {
  for (const x of fresh) view.series.update(bar(x));
  drawAvgLine();
  drawSimLine();
  schedule();
}

/** No candles to show: empty chart, markers gone. */
export function clearChart() {
  if (view.series) view.series.setData([]);
  buildRings();
}

export function unpin() {
  view.pinned = null;
  hideTip();
}

export function setSimAvg(v) {
  if (v === st.simAvg) return;
  st.simAvg = v;
  drawSimLine();
}

function drawSimLine() {
  // Simulated avg buy (IDR, from renderDca) as a dotted line on the chart, in the chart's quote.
  if (view.simLine && view.series) view.series.removePriceLine(view.simLine);
  view.simLine = null;
  const rate = st.chart && st.chart.usdt_idr;
  const p = st.simAvg == null ? null : st.quote === "USDT" ? (rate ? st.simAvg / rate : null) : st.simAvg;
  if (p && view.series) {
    view.simLine = view.series.createPriceLine({ price: p, color: C.accent, lineWidth: 1,
      lineStyle: LWC.LineStyle.Dotted, axisLabelVisible: true, title: "Avg simulasi" });
  }
  $("leg-sim").hidden = !view.simLine;
}

export function setLoader(text, spin) {
  $("loader-text").textContent = text;
  $("chart-loader").querySelector(".spinner").hidden = !spin;
  $("chart-loader").hidden = text == null;
}

export function renderChart(keep) {
  const c = st.chart;
  const cs = c.candles;
  const range = keep ? chart.timeScale().getVisibleLogicalRange() : null;
  if (!view.series) buildSeries();
  view.series.setData(cs.map(bar));
  drawAvgLine();
  drawSimLine();
  if (range) chart.timeScale().setVisibleLogicalRange(range);
  else if (cs.length) {
    const n = cs.length;
    requestAnimationFrame(() => requestAnimationFrame(() =>
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - VISIBLE_BARS), to: n + 4 })));
  }
  $("chart-note").textContent = `BTC/${st.quote} Indodax`;
  buildRings();
}

// ---- buy/sell rings --------------------------------------------------------------------------
function candleTime(ts) {
  // the candle that contains ts: the last one starting at or before it (none if before the data)
  const cs = st.chart.candles;
  if (!cs.length || ts < cs[0].time) return null;
  const lo = indexAt(cs, ts);
  const t = cs[lo].time;
  return ts >= t + (STEP[st.tf] || DAY) * 2 && lo === cs.length - 1 ? null : t;
}

// How much of these BUYs is sold through paired SELLs: "sold", "part" or "" (none).
function soldState(txs) {
  const left = (x) => (x.pair_left == null ? x.quantity : x.pair_left);
  if (txs.every((x) => left(x) < SAT)) return "sold";
  return txs.some((x) => x.quantity - left(x) >= SAT) ? "part" : "";
}

const SOLD_TEXT = { sold: "sudah dijual", part: "dijual sebagian" };

export function buildRings() {
  const host = $("rings");
  host.replaceChildren();
  view.groups = [];
  if (!st.chart || (st.quote === "USDT" && !st.chart.usdt_idr)) return;
  const by = new Map();
  for (const tx of st.chart.transactions) {
    const t = candleTime(tx.executed_ts);
    if (t == null) continue;
    const key = `${t}:${tx.side}`;
    if (!by.has(key)) by.set(key, { key, time: t, side: tx.side, txs: [] });
    by.get(key).txs.push(tx);
  }
  for (const g of by.values()) {
    g.idr = g.txs.reduce((a, x) => a + x.price_idr, 0) / g.txs.length;
    const sold = g.side === "BUY" ? soldState(g.txs) : "";
    g.node = el("button", { type: "button",
      class: `chart-dot ${g.side === "BUY" ? "dot-entry" : "dot-manage"}${sold ? ` dot-${sold}` : ""}`,
      "aria-label": `${g.side} ${g.txs.length} transaksi${sold ? ` (${SOLD_TEXT[sold]})` : ""}, ${fmtDT(g.txs[0].executed_ts)}` });
    g.node.addEventListener("mouseenter", () => { if (!view.pinned) showTip(g); });
    g.node.addEventListener("focus", () => { if (!view.pinned) showTip(g); });
    g.node.addEventListener("mouseleave", () => { if (!view.pinned) hideTip(); });
    g.node.addEventListener("blur", () => { if (!view.pinned) hideTip(); });
    g.node.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (view.pinned === g.key) { view.pinned = null; hideTip(); return; }
      view.pinned = g.key;
      showTip(g);
    });
    host.append(g.node);
    view.groups.push(g);
  }
  positionRings();
}

let raf = 0;
export function schedule() {
  if (!raf) raf = requestAnimationFrame(positionRings);
}

function positionRings() {
  raf = 0;
  if (!view.series) return;
  const host = $("rings"), rate = st.quote === "USDT" && st.chart ? st.chart.usdt_idr : 1;
  fitLayer(chart, host, $("zones"));
  const w = host.clientWidth, h = host.clientHeight;
  drawZones(w);
  for (const g of view.groups) {
    const x = chart.timeScale().timeToCoordinate(g.time + WIB);
    const y = view.series.priceToCoordinate(g.idr / rate);
    const out = x == null || y == null || x < 0 || x > w || y < 0 || y > h;
    g.node.hidden = out;
    g.x = x; g.y = y;
    if (!out) { g.node.style.left = `${x}px`; g.node.style.top = `${y}px`; }
    if (out && view.pinned === g.key) { view.pinned = null; hideTip(); }
  }
  if (view.pinned) { const g = view.groups.find((q) => q.key === view.pinned); if (g && !g.node.hidden) placeTip(g); }
}

function tipBody(g) {
  const out = [];
  for (const tx of g.txs) {
    const sold = tx.side === "BUY" ? soldState([tx]) : "";
    out.push(el("div", { class: "spot-tip-tx" },
      el("div", { class: "tip-head" }, el("span", { class: `tip-who ${tx.side === "BUY" ? "buy" : "sell"}`, text: `${tx.side} #${tx.id}` }),
        el("span", { class: "tip-time num", text: `${fmtDT(tx.executed_ts)} WIB` })),
      el("div", { class: "tip-body" },
        ...[`Harga ${rp(tx.price_idr)}${st.quote === "USDT" && st.chart.usdt_idr ? `, sekitar ${fmtNum(tx.price_idr / st.chart.usdt_idr, 2)} USDT` : ""}`,
          `${btc(tx.quantity)} BTC, nominal ${rp(tx.total_idr)}`, `Fee ${rp(tx.fee_idr)}`, tx.notes].filter(Boolean).map((t) => el("span", { class: "line", text: t }))),
      sold ? el("div", { class: "tip-body" }, el("b", { text: sold === "sold" ? "Sudah dijual semua" : "Dijual sebagian" }),
        sold === "part" ? `, sisa ${btc(tx.pair_left)} BTC` : "") : null,
      tx.pair ? el("div", { class: "tip-body" }, "Profit pasangan ",
        el("b", { class: `spot-pnl ${sign(tx.pair.profit_idr)}`, text: `${rpSigned(tx.pair.profit_idr)} (${pct(tx.pair.profit_pct)})` }),
        `, ${pairText(tx.pair)}`) : null));
  }
  return out;
}

function placeTip(g) {
  putTip($("tip"), $("chart"), g.x, g.y);
}

function showTip(g) {
  const tip = $("tip");
  tip.replaceChildren(...tipBody(g));
  tip.hidden = false;
  placeTip(g);
}

function hideTip() {
  $("tip").hidden = true;
}

document.addEventListener("click", (ev) => {
  if (view.pinned && !ev.target.closest(".chart-tip")) { view.pinned = null; hideTip(); }
});

chart.timeScale().subscribeVisibleLogicalRangeChange(schedule);
chart.subscribeCrosshairMove(schedule);
new ResizeObserver(schedule).observe($("chart"));
// Dragging the price scale has no event of its own: follow the pointer, as BTC AI Bot does.
for (const type of ["pointermove", "pointerup", "wheel", "touchmove", "dblclick"]) {
  $("chart").addEventListener(type, (ev) => { if (type !== "pointermove" || ev.buttons) schedule(); }, { passive: true, capture: true });
}


// ---- position in the daily cycle (from the Cycle page data) ------------------------------------
export const cycleText = (c) => [
  c.day == null ? "DCL belum terkonfirmasi" : `hari ke-${c.day} sejak DCL ${fmtDayWib(c.dcl_ts)}`,
  c.zone.length ? `zona waspada (${c.zone.map((k) => (k === "hari ke-40" ? "lewat hari ke-40" : k)).join(", ")})` : "bukan zona waspada",
  c.phase ? `fase ${c.phase}` : "fase belum diketahui"];

export function renderCycleInfo() {
  const c = st.cycle;
  $("leg-zone").hidden = !c.ready;
  if (!c.ready) { $("cycle-info").replaceChildren(); return; }
  const [day, zone, phase] = cycleText(c);
  $("cycle-info").replaceChildren(el("span", { class: "k", text: "Siklus BTC" }), el("span", { text: day }),
    el("span", { class: c.zone.length ? "spot-warn" : "", text: zone }), el("span", { text: phase }));
  schedule();
}

function drawZones(w) {
  const host = $("zones"), cs = st.chart ? st.chart.candles : [];
  host.replaceChildren();
  if (!st.cycle || !st.cycle.ready || !cs.length) return;
  const at = (ts) => chart.timeScale().logicalToCoordinate(indexAt(cs, ts));   // clamped to the loaded data
  for (const z of st.cycle.zones) {
    const end = z.end ?? Infinity;
    if (end < cs[0].time || z.start > cs[cs.length - 1].time + (STEP[st.tf] || DAY)) continue;
    const a = at(z.start), b = at(end);
    if (a == null || b == null || b < 0 || a > w) continue;
    const left = Math.max(0, a), right = Math.min(w, b);
    if (right - left < 1) continue;
    host.append(el("div", { class: `cycle-zone${z.kind === "jendela WCL" ? " wcl" : ""}${right - left < 8 ? " thin" : ""}`, style: `left:${left}px;width:${right - left}px` }));
  }
}
