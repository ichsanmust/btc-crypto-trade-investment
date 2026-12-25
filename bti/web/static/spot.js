// Spot: catatan BTC spot Indodax (manual). Harga rata-rata beli, PNL, chart dengan penanda beli/jual,
// simulasi DCA dan riwayat transaksi. Info saja: aplikasi ini tidak pernah memasang order.
import { api, busy, connectWs, el, fmtNum, fmtWib, initShell, PALETTE } from "/static/shell.js";

const C = PALETTE;
const WIB = 7 * 3600;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const STEP = { "1": 60, "15": 900, "30": 1800, "60": 3600, "240": 14400, "1D": 86400, "3D": 259200, "1W": 604800 };
const KEY = { tf: "btcti.spot.tf", mode: "btcti.spot.mode", quote: "btcti.spot.quote", per: "btcti.spot.per", tab: "btcti.spot.tab" };
const TF_MORE = { "1": "1m", "15": "15m", "30": "30m", "3D": "3D" };   // behind the "Lainnya" button
const LIVE_MS = 10000;   // same cadence as the Cycle page
const VISIBLE_BARS = 150;

const $ = (id) => document.getElementById(id);
const stored = (k, ok, d) => { const v = localStorage.getItem(KEY[k]); return ok.includes(v) ? v : d; };
const st = {
  tf: stored("tf", Object.keys(STEP), "1D"), mode: stored("mode", ["candle", "line"], "candle"),
  quote: stored("quote", ["IDR", "USDT"], "IDR"), per: Number(stored("per", ["10", "25", "50"], "10")),
  tab: stored("tab", ["lots", "plan", "sim"], "lots"),
  side: "", page: 1, summary: null, chart: null, txs: [], token: 0, series: null, avgLine: null, simLine: null, simAvg: null,
  groups: [], pinned: null, dcaPrice: false,
};

// ---- formatters ---------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
function fmtDT(ts) {
  const d = new Date((ts + WIB) * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
const rp = (v) => (v == null ? "—" : `Rp ${fmtNum(v, 0)}`);
const rpSigned = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${rp(v)}`);
const pct = (v) => (v == null ? "" : `${v > 0 ? "+" : ""}${fmtNum(v, 2)}%`);
const btc = (v) => (v == null ? "—" : fmtNum(v, 8));
const sign = (v) => (v == null || v === 0 ? "" : v > 0 ? "up" : "down");
const money = (v) => (st.quote === "USDT" ? `${fmtNum(v, 2)} USDT` : rp(v));

// ---- formatted number inputs (thousand separators, caret kept) ------------------------
function fmtTyped(raw, dec) {
  let s = raw.replace(/[^0-9.]/g, "");
  if (dec === 0) s = s.replace(/\./g, "");
  const i = s.indexOf(".");
  let int = i < 0 ? s : s.slice(0, i);
  const frac = i < 0 ? null : s.slice(i + 1).replace(/\./g, "").slice(0, dec);
  int = int.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac == null ? int : `${int || "0"}.${frac}`;
}
const num = (s) => Number(String(s).replace(/,/g, "")) || 0;
function toField(x, dec) {
  if (!Number.isFinite(x) || x <= 0) return "";
  let s = x.toFixed(dec);
  if (dec > 0) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return fmtTyped(s, dec);
}
function bindMoney(input, dec, onTyped) {
  input.addEventListener("input", () => {
    const caret = input.selectionStart ?? input.value.length;
    const sig = input.value.slice(0, caret).replace(/[^0-9.]/g, "").length;
    const f = fmtTyped(input.value, dec);
    input.value = f;
    let pos = 0;
    for (let n = 0; sig > 0 && pos < f.length;) {
      if (/[0-9.]/.test(f[pos++]) && ++n === sig) break;
    }
    input.setSelectionRange(pos, pos);
    if (onTyped) onTyped();
  });
}

// ---- KPI tiles and meta -----------------------------------------------------------------
function tile(label, main, sub, cls = "") {
  return el("div", { class: "cyc-tile" }, el("span", { class: "cyc-tile-lbl", text: label }),
    el("span", { class: `cyc-tile-main ${cls}`, text: main }), el("span", { class: "cyc-tile-sub", text: sub }));
}

// Profit of the SELLs against the BUYs chosen for them. Extra information: never added to the total PNL.
function pairTile(s) {
  const open = s.sell_count - (s.pair_count || 0);
  const sub = s.pair_count
    ? `${s.pair_profit_pct == null ? "" : `${pct(s.pair_profit_pct)} · `}${s.pair_win_count} dari ${s.pair_count} jual untung${open ? ` · ${open} belum dipasangkan` : ""}`
    : "pilih BUY yang dijual lewat Edit di transaksi SELL";
  const t = tile("Realized PNL jual beli pendek", rpSigned(s.pair_profit_idr), sub, sign(s.pair_profit_idr));
  t.title = "Hasil jual dibanding harga BUY yang dipilih, setelah fee. Info saja: Realized PNL memakai rata-rata semua pembelian, dan Total PNL tidak menambahkan angka ini.";
  return t;
}

const SAT = 5e-9;   // less BTC than this shows as 0.00000000, so it is not worth mentioning
function pairText(p) {
  return `jual dari ${p.buys.map((b) => `#${b.id}`).join(", ")}${p.unmatched_qty >= SAT ? ` · ${btc(p.unmatched_qty)} BTC tanpa pasangan` : ""}`;
}

function renderKpis() {
  const s = st.summary;
  if (!s) return;
  $("kpis").replaceChildren(
    tile("Nilai sekarang", rp(s.current_value_idr), `${btc(s.held_qty)} BTC dipegang`),
    tile("Floating PNL", rpSigned(s.floating_pnl_idr), s.floating_pnl_pct == null ? "belum ada posisi" : pct(s.floating_pnl_pct), sign(s.floating_pnl_idr)),
    tile("Harga rata-rata beli", rp(s.avg_buy_idr), s.avg_buy_usdt == null ? "" : `sekitar ${fmtNum(s.avg_buy_usdt, 2)} USDT`),
    tile("Total PNL", rpSigned(s.total_pnl_idr),
      s.total_pnl_pct == null ? "belum ada pembelian" : `${pct(s.total_pnl_pct)} dari total pembelian`, sign(s.total_pnl_idr)));
  $("kpis-more").replaceChildren(
    tile("Modal aktif", rp(s.cost_basis_idr), s.usdt_idr ? `kurs 1 USDT = ${rp(s.usdt_idr)}` : "kurs USDT belum ada"),
    tile("Total buy", rp(s.invested_idr), `${s.buy_count} transaksi · termasuk fee`),
    tile("Total sell", rp(s.total_sold_idr), `${s.sell_count} transaksi · setelah fee`),
    tile("Realized PNL", rpSigned(s.realized_pnl_idr), `total fee ${rp(s.total_fee_idr)}`, sign(s.realized_pnl_idr)),
    pairTile(s));
}

function renderMeta() {
  if (!st.chart) return;
  $("meta").replaceChildren(el("span", { class: "k", text: "Harga live" }),
    el("b", { text: st.chart.live_price == null ? "—" : money(st.chart.live_price) }));
}

// ---- small menu (timeframe "Lainnya", row actions) and tabs --------------------------------
// One popover in the top layer: the tables and the pill bar scroll sideways and would clip a normal dropdown.
let menuBtn = null, pressedOpen = null;
document.addEventListener("pointerdown", () => { pressedOpen = menuBtn; }, true);   // before light dismiss closes it

function openMenu(ev, items) {
  const btn = ev.currentTarget, menu = $("menu");
  if (ev.detail && pressedOpen === btn) return;   // second click on the same button only closes
  menu.replaceChildren(...items.map(([text, run, cls]) => el("button", { type: "button", class: cls || "", text,
    onclick: () => { menu.hidePopover(); run(btn); } })));
  menu.showPopover();
  menuBtn = btn;
  btn.setAttribute("aria-expanded", "true");
  const r = btn.getBoundingClientRect(), below = r.bottom + 4 + menu.offsetHeight <= innerHeight;
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - menu.offsetHeight)}px`;
  menu.querySelector("button").focus({ preventScroll: true });
}
$("menu").addEventListener("beforetoggle", (ev) => {
  if (ev.newState !== "closed" || !menuBtn) return;
  menuBtn.setAttribute("aria-expanded", "false");
  menuBtn = null;
});
addEventListener("scroll", () => { if (menuBtn) $("menu").hidePopover(); }, true);

function setTab(tab, focus) {
  st.tab = tab;
  localStorage.setItem(KEY.tab, tab);
  for (const b of $("tabs").querySelectorAll("[data-tab]")) {
    const on = b.dataset.tab === tab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
    $(`panel-${b.dataset.tab}`).hidden = !on;
  }
}
$("tabs").addEventListener("click", (ev) => { const b = ev.target.closest("[data-tab]"); if (b) setTab(b.dataset.tab); });
$("tabs").addEventListener("keydown", (ev) => {
  const all = ["lots", "plan", "sim"], step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
  if (!step) return;
  ev.preventDefault();
  setTab(all[(all.indexOf(st.tab) + step + all.length) % all.length], true);
});

// What needs attention stays visible on the tab itself, also while another tab is open.
function setTag(id, text, cls = "") {
  const t = $(id);
  t.hidden = !text;
  t.textContent = text;
  t.className = `spot-tag ${cls}`.trim();
}

// ---- chart --------------------------------------------------------------------------------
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
  localization: { priceFormatter: (p) => fmtNum(p, st.quote === "USDT" ? 2 : 0) },
});

function priceFmt() {
  return st.quote === "USDT" ? { precision: 2, minMove: 0.01 } : { precision: 0, minMove: 1 };
}

function buildSeries() {
  if (st.series) chart.removeSeries(st.series);
  st.avgLine = null;
  st.simLine = null;
  const pf = { type: "price", ...priceFmt() };
  st.series = st.mode === "line"
    ? chart.addLineSeries({ color: C.accent, lineWidth: 2, priceFormat: pf })
    : chart.addCandlestickSeries({
      upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down,
      wickUpColor: C.up, wickDownColor: C.down, priceFormat: pf,
    });
}

function setLoader(text, spin) {
  $("loader-text").textContent = text;
  $("chart-loader").querySelector(".spinner").hidden = !spin;
  $("chart-loader").hidden = text == null;
}

function renderChart(keep) {
  const c = st.chart;
  const cs = c.candles;
  const range = keep ? chart.timeScale().getVisibleLogicalRange() : null;
  if (!st.series) buildSeries();
  st.series.setData(cs.map((x) => (st.mode === "line"
    ? { time: x.time + WIB, value: x.close }
    : { time: x.time + WIB, open: x.open, high: x.high, low: x.low, close: x.close })));
  if (st.avgLine) { st.series.removePriceLine(st.avgLine); st.avgLine = null; }
  if (c.avg_buy_price) {
    st.avgLine = st.series.createPriceLine({ price: c.avg_buy_price, color: C.action, lineWidth: 1,
      lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: true, title: "Avg buy" });
  }
  drawSimLine();
  if (range) chart.timeScale().setVisibleLogicalRange(range);
  else if (cs.length) {
    const n = cs.length;
    requestAnimationFrame(() => requestAnimationFrame(() =>
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - VISIBLE_BARS), to: n + 4 })));
  }
  $("chart-note").textContent = `BTC/${st.quote} Indodax${c.live_price ? "" : " · harga live belum ada"}`;
  buildRings();
  renderMeta();
}

// ---- buy/sell rings --------------------------------------------------------------------------
function candleTime(ts) {
  // the candle that contains ts: the last one starting at or before it (none if before the data)
  const cs = st.chart.candles;
  if (!cs.length || ts < cs[0].time) return null;
  let lo = 0, hi = cs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cs[mid].time <= ts) lo = mid; else hi = mid - 1;
  }
  const t = cs[lo].time;
  return ts >= t + (STEP[st.tf] || 86400) * 2 && lo === cs.length - 1 ? null : t;
}

// How much of these BUYs is sold through paired SELLs: "sold", "part" or "" (none). Under 5e-9 BTC left
// counts as sold, like SAT in bti/spot/lots.py.
function soldState(txs) {
  const left = (x) => (x.pair_left == null ? x.quantity : x.pair_left);
  if (txs.every((x) => left(x) < 5e-9)) return "sold";
  return txs.some((x) => x.quantity - left(x) >= 5e-9) ? "part" : "";
}

const SOLD_TEXT = { sold: "sudah dijual", part: "dijual sebagian" };

function buildRings() {
  const host = $("rings");
  host.replaceChildren();
  st.groups = [];
  const rate = st.chart.usdt_idr;
  if (st.quote === "USDT" && !rate) return;
  const by = new Map();
  for (const tx of st.chart.transactions) {
    const t = candleTime(tx.executed_ts);
    if (t == null) continue;
    const key = `${t}:${tx.side}`;
    if (!by.has(key)) by.set(key, { key, time: t, side: tx.side, txs: [] });
    by.get(key).txs.push(tx);
  }
  for (const g of by.values()) {
    const sum = g.txs.reduce((a, x) => a + x.price_idr, 0) / g.txs.length;
    g.price = st.quote === "USDT" ? sum / rate : sum;
    const sold = g.side === "BUY" ? soldState(g.txs) : "";
    g.node = el("button", { type: "button",
      class: `chart-dot ${g.side === "BUY" ? "dot-entry" : "dot-manage"}${sold ? ` dot-${sold}` : ""}`,
      "aria-label": `${g.side} ${g.txs.length} transaksi${sold ? ` (${SOLD_TEXT[sold]})` : ""}, ${fmtDT(g.txs[0].executed_ts)}` });
    g.node.addEventListener("mouseenter", () => { if (!st.pinned) showTip(g); });
    g.node.addEventListener("focus", () => { if (!st.pinned) showTip(g); });
    g.node.addEventListener("mouseleave", () => { if (!st.pinned) hideTip(); });
    g.node.addEventListener("blur", () => { if (!st.pinned) hideTip(); });
    g.node.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (st.pinned === g.key) { st.pinned = null; hideTip(); return; }
      st.pinned = g.key;
      showTip(g);
    });
    host.append(g.node);
    st.groups.push(g);
  }
  positionRings();
}

let raf = 0;
function schedule() {
  if (!raf) raf = requestAnimationFrame(positionRings);
}

function positionRings() {
  raf = 0;
  if (!st.series) return;
  const host = $("rings");
  host.style.right = `${chart.priceScale("right").width()}px`;
  host.style.bottom = `${chart.timeScale().height()}px`;
  const w = host.clientWidth, h = host.clientHeight;
  drawZones(w);
  for (const g of st.groups) {
    const x = chart.timeScale().timeToCoordinate(g.time + WIB);
    const y = st.series.priceToCoordinate(g.price);
    const out = x == null || y == null || x < 0 || x > w || y < 0 || y > h;
    g.node.hidden = out;
    g.x = x; g.y = y;
    if (!out) { g.node.style.left = `${x}px`; g.node.style.top = `${y}px`; }
    if (out && st.pinned === g.key) { st.pinned = null; hideTip(); }
  }
  if (st.pinned) { const g = st.groups.find((q) => q.key === st.pinned); if (g && !g.node.hidden) placeTip(g); }
}

function tipBody(g) {
  const out = [];
  for (const tx of g.txs) {
    const sold = tx.side === "BUY" ? soldState([tx]) : "";
    out.push(el("div", { class: "spot-tip-tx" },
      el("div", { class: "tip-head" }, el("span", { class: `tip-who ${tx.side === "BUY" ? "buy" : "sell"}`, text: `${tx.side} #${tx.id}` }),
        el("span", { class: "tip-time num", text: `${fmtDT(tx.executed_ts)} WIB` })),
      el("div", { class: "tip-body" },
        `Harga ${rp(tx.price_idr)} · ${btc(tx.quantity)} BTC · nominal ${rp(tx.total_idr)} · fee ${rp(tx.fee_idr)}`
        + (st.quote === "USDT" && st.chart.usdt_idr ? ` · ≈ ${fmtNum(tx.price_idr / st.chart.usdt_idr, 2)} USDT/BTC` : "")
        + (tx.notes ? ` · ${tx.notes}` : "")),
      sold ? el("div", { class: "tip-body" }, el("b", { text: sold === "sold" ? "Sudah dijual semua" : "Dijual sebagian" }),
        sold === "part" ? ` · sisa ${btc(tx.pair_left)} BTC` : "") : null,
      tx.pair ? el("div", { class: "tip-body" }, "Profit pasangan ",
        el("b", { class: `spot-pnl ${sign(tx.pair.profit_idr)}`, text: `${rpSigned(tx.pair.profit_idr)} (${pct(tx.pair.profit_pct)})` }),
        ` · ${pairText(tx.pair)}`) : null));
  }
  return out;
}

function placeTip(g) {
  const tip = $("tip");
  const host = $("chart");
  const left = Math.min(g.x + 14, host.clientWidth - tip.offsetWidth - 8);
  tip.style.left = `${Math.max(8, left)}px`;
  const above = g.y - tip.offsetHeight - 14;
  tip.style.top = `${above >= 8 ? above : Math.min(g.y + 16, host.clientHeight - tip.offsetHeight - 8)}px`;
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
  if (st.pinned && !ev.target.closest(".chart-tip")) { st.pinned = null; hideTip(); }
});

chart.timeScale().subscribeVisibleLogicalRangeChange(schedule);
chart.subscribeCrosshairMove(schedule);
new ResizeObserver(schedule).observe($("chart"));

// ---- data loading ------------------------------------------------------------------------------
const nowWib = () => `${fmtWib(Math.floor(Date.now() / 1000), false, true)} WIB`;

function setLiveNote(r) {
  // Same wording as the Cycle page legend, plus the time of the last successful refresh: Indodax's BTC/IDR
  // last price can sit still for 10-40 s (thin market, 30 s CDN cache), so the clock shows the page is alive.
  const p = r && r.live_price;
  $("live-note").textContent = r == null ? `live terputus, menampilkan data terakhir (cek ${nowWib()})`
    : p ? `live · ${st.quote === "USDT" ? `${fmtNum(p, 2)} USDT` : rp(p)} · tiap ${LIVE_MS / 1000} detik · diperbarui ${nowWib()}` : "";
}

async function loadChart(keep) {
  const token = ++st.token;
  if (!keep) setLoader("Memuat chart…", true);
  try {
    const r = await api(`/api/spot/chart?tf=${encodeURIComponent(st.tf)}&quote=${st.quote}`);
    if (token !== st.token) return;
    st.chart = r;
    setLiveNote(r);
    if (r.candles.length) { setLoader(null); renderChart(keep); }
    else {
      if (st.series) st.series.setData([]);
      buildRings();
      renderMeta();
      setLoader("Data candle Indodax belum tersedia. Coba lagi sebentar.", false);
    }
  } catch (e) {
    if (token !== st.token) return;
    if (st.chart) setLiveNote(null);
    if (!keep) setLoader(`Gagal memuat chart: ${e.message || e}`, false);
  }
}

async function loadSummary() {
  try {
    st.summary = await api("/api/spot/summary");
    $("kpi-note").textContent = `Indodax · BTC/IDR · diperbarui ${nowWib()}`;
    renderKpis();
    renderMeta();
    renderDca();
  } catch (e) {
    if (!st.summary) $("kpis").replaceChildren(el("div", { class: "empty down", text: `Gagal memuat ringkasan: ${e.message || e}` }));
  }
}

async function loadTxs(showLoading) {
  if (showLoading || !st.txs.length) {
    st.txsOk = false;
    $("table").replaceChildren(el("div", { class: "table-loading", role: "status" },
      el("span", { class: "spinner", "aria-hidden": "true" }), "Memuat riwayat…"));
    $("pager").replaceChildren();
  }
  try {
    st.txs = await api(`/api/spot/transactions${st.side ? `?side=${st.side}` : ""}`);
    st.txsOk = true;
    renderTable();
  } catch (e) {
    st.txsOk = false;
    $("table").replaceChildren(el("div", { class: "empty down", text: `Gagal memuat riwayat: ${e.message || e}` }));
  }
}

// ---- position in the daily cycle (from the Cycle page data) ------------------------------------
const cycleText = (c) => [
  c.day == null ? "DCL belum terkonfirmasi" : `hari ke-${c.day} sejak DCL ${fmtDT(c.dcl_ts).slice(0, -6)}`,
  c.zone.length ? `zona waspada (${c.zone.map((k) => (k === "hari ke-40" ? "lewat hari ke-40" : k)).join(", ")})` : "bukan zona waspada",
  c.phase ? `fase ${c.phase}` : "fase belum diketahui"];

async function loadCycle() {
  try { st.cycle = await api("/api/spot/cycle"); } catch { return; }   // extra info: keep the page as it is
  const c = st.cycle;
  $("leg-zone").hidden = !c.ready;
  if (!c.ready) { $("cycle-info").replaceChildren(); return; }
  const [day, zone, phase] = cycleText(c);
  $("cycle-info").replaceChildren(el("span", { class: "k", text: "Siklus BTC" }), el("span", { text: day }),
    el("span", { class: c.zone.length ? "spot-warn" : "", text: zone }), el("span", { text: phase }));
  if (st.txsOk) renderTable();   // keep the spinner or the error of the history
  schedule();
}

function dayCell(tx) {
  const d = st.cycle && st.cycle.ready && tx.side === "BUY" ? st.cycle.tx[tx.id] : null;
  return d ? el("span", { class: `spot-pair-sub ${d.zone ? "spot-warn" : ""}`, title: d.zone ? "Saat itu zona waspada: sudah lewat hari ke-40 tanpa DCL baru" : "Hari sejak DCL yang berlaku saat itu",
    text: `siklus hari ke-${d.day}` }) : null;
}

function drawZones(w) {
  const host = $("zones"), cs = st.chart ? st.chart.candles : [];
  host.style.right = $("rings").style.right;
  host.style.bottom = $("rings").style.bottom;
  host.replaceChildren();
  if (!st.cycle || !st.cycle.ready || !cs.length) return;
  const at = (ts) => {   // x of the candle holding ts, clamped to the loaded data
    let lo = 0, hi = cs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cs[mid].time <= ts) lo = mid; else hi = mid - 1; }
    return chart.timeScale().logicalToCoordinate(lo);
  };
  for (const z of st.cycle.zones) {
    const end = z.end ?? Infinity;
    if (end < cs[0].time || z.start > cs[cs.length - 1].time + (STEP[st.tf] || 86400)) continue;
    const a = at(z.start), b = at(end);
    if (a == null || b == null || b < 0 || a > w) continue;
    const left = Math.max(0, a), right = Math.min(w, b);
    if (right - left < 1) continue;
    host.append(el("div", { class: `cycle-zone${z.kind === "jendela WCL" ? " wcl" : ""}${right - left < 8 ? " thin" : ""}`, style: `left:${left}px;width:${right - left}px` }));
  }
}

// ---- open BUYs and sell targets -----------------------------------------------------------------
async function loadLots() {
  try {
    st.lots = await api("/api/spot/lots");
    renderLots();
  } catch (e) {
    if (!st.lots) $("lots").replaceChildren(el("div", { class: "empty down", text: `Gagal memuat BUY terbuka: ${e.message || e}` }));
  }
}

function targetCell(x) {
  if (x.target_idr == null) return [el("span", { class: "spot-pair-sub", text: "belum diisi" })];
  const state = x.target_reached ? "tersentuh sekarang" : x.target_hit_ts ? `alert terkirim ${fmtDT(x.target_hit_ts)}`
    : st.lots.live_idr ? `${pct((x.target_idr / st.lots.live_idr - 1) * 100)} dari harga live` : "";
  return [el("span", { class: "num", text: rp(x.target_idr) }),
    el("span", { class: `spot-pair-sub ${x.target_reached ? "spot-hit" : ""}`, text: `hasil ${rpSigned(x.target_pnl_idr)} (${pct(x.target_pnl_pct)})` }),
    el("span", { class: `spot-pair-sub ${x.target_reached ? "spot-hit" : ""}`, text: state })];
}

function renderLots() {
  const d = st.lots, th = (t, r) => el("th", { class: r ? "r" : "", text: t });
  const hit = d.lots.filter((x) => x.target_reached).length;
  setTag("tag-lots", hit ? `${hit} target tersentuh` : d.lots.length ? String(d.lots.length) : "", hit ? "hit" : "");
  $("lots-foot").textContent = d.lots.length
    ? `Impas dan hasil sudah dikurangi fee beli dan fee jual ${fmtNum(d.sell_fee_pct, 2)}%. Alert target dinyalakan di Setting.`
      + (d.unpaired_sells ? ` ${d.unpaired_sells} SELL belum dipasangkan penuh, jadi sisa BTC di sini lebih besar dari yang sebenarnya.` : "")
    : "";
  if (!d.lots.length) { $("lots").replaceChildren(el("div", { class: "empty", text: "Tidak ada BUY yang masih memegang BTC." })); return; }
  // keep keyboard focus on the same button across the 10 s refresh
  const focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.lot : null;
  $("lots").replaceChildren(el("table", { class: "table-blocks spot-table" },
    el("thead", {}, el("tr", {}, th("BUY"), th("Harga beli", 1), th("Sisa BTC", 1), th("Impas jual", 1), th("Hasil kalau dijual", 1), th("Target", 1), th("Aksi", 1))),
    el("tbody", {}, d.lots.map((x) => el("tr", {},
      el("td", { "data-label": "BUY" }, el("span", { class: "num", text: `#${x.id}` }), el("span", { class: "spot-pair-sub", text: fmtDT(x.executed_ts) })),
      el("td", { class: "r num", "data-label": "Harga beli", text: rp(x.price_idr) }),
      el("td", { class: "r num", "data-label": "Sisa BTC", text: btc(x.left) }),
      el("td", { class: "r num", "data-label": "Impas jual", text: rp(x.breakeven_idr) }),
      el("td", { class: "r", "data-label": "Hasil kalau dijual" }, el("span", { class: `num spot-pnl ${sign(x.pnl_idr)}`, text: rpSigned(x.pnl_idr) }),
        el("span", { class: "spot-pair-sub", text: pct(x.pnl_pct) })),
      el("td", { class: "r", "data-label": "Target" }, ...targetCell(x)),
      el("td", { class: "r spot-act" }, el("button", { type: "button", class: "pill", "data-lot": x.id, text: x.target_idr == null ? "Isi target" : "Ubah target",
        "aria-label": `Target BUY ${x.id}`, onclick: (e) => openTarget(x, e.currentTarget) })))))));
  if (focus) { const b = $("lots").querySelector(`[data-lot="${focus}"]`); if (b) b.focus(); }
}

function openTarget(x, opener) {
  const price = el("input", { id: "g-price", type: "text", inputmode: "decimal", autocomplete: "off", value: x.target_idr == null ? "" : toField(x.target_idr, 4), placeholder: "Rp per 1 BTC" });
  const pc = el("input", { id: "g-pct", type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "mis. 5" });
  const hint = el("p", { class: "hint spot-hint", "aria-live": "polite" });
  const err = el("p", { class: "error", role: "alert" });
  let last = null;
  const show = () => {
    const p = last === "pct" ? x.breakeven_idr * (1 + num(pc.value) / 100) : num(price.value);
    hint.textContent = p > 0 ? `Jual di ${rp(p)}: hasil bersih sekitar ${rpSigned((p / x.breakeven_idr - 1) * x.cost_idr)} (${pct((p / x.breakeven_idr - 1) * 100)}).`
      : `Harga impas BUY ini ${rp(x.breakeven_idr)}.`;
  };
  bindMoney(price, 4, () => { last = "price"; pc.value = ""; show(); });
  bindMoney(pc, 2, () => { last = "pct"; price.value = num(pc.value) > 0 ? toField(x.breakeven_idr * (1 + num(pc.value) / 100), 0) : ""; show(); });
  const save = el("button", { type: "submit", class: "btn primary", text: "Simpan target" });
  const send = (btn, label, body) => busy(btn, label, async () => {
    try {
      await api(`/api/spot/transactions/${x.id}/target`, { method: "PUT", body });
      closeModal();
      loadLots();
    } catch (e) { err.textContent = e.message || String(e); }
  });
  const clear = x.target_idr == null ? null : el("button", { type: "button", class: "btn", text: "Hapus target", onclick: (ev) => send(ev.currentTarget, "Menghapus…", {}) });
  const form = el("form", { class: "sec-body spot-form", novalidate: true },
    el("div", { class: "form-grid" },
      el("div", { class: "field" }, el("label", { for: "g-price", text: "Harga target (Rp)" }), price),
      el("div", { class: "field" }, el("label", { for: "g-pct", text: "atau untung bersih (%)" }), pc)),
    hint, err, el("div", { class: "actions" }, save, clear, el("button", { type: "button", class: "btn", text: "Batal", onclick: closeModal })));
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    err.textContent = "";
    const v = last === "pct" ? num(pc.value) : num(price.value);
    if (!(v > 0)) { err.textContent = "Isi harga target atau persen untung, lebih dari 0."; return; }
    send(save, "Menyimpan…", last === "pct" ? { target_pct: v } : { target_idr: v });
  });
  show();
  openModal(`Target jual BUY #${x.id}`, form, opener, { cls: "spot-modal-sm" });
}

// ---- DCA plan: funds and price levels -----------------------------------------------------------
async function loadPlan() {
  try {
    st.plan = await api("/api/spot/plan");
    renderPlan();
  } catch (e) {
    if (!st.plan) $("plan").replaceChildren(el("div", { class: "empty down", text: `Gagal memuat rencana: ${e.message || e}` }));
  }
}

const wibDay = (ts) => fmtDT(ts).slice(0, -6);

function renderPlan() {
  const d = st.plan, p = d.plan, th = (t, r) => el("th", { class: r ? "r" : "", text: t });
  $("plan-tiles").replaceChildren(
    tile("Total dana", p ? rp(p.total_idr) : "—", p ? `mulai ${wibDay(p.start_ts)}` : "klik Atur dana untuk mengisi"),
    tile("Sisa dana", rp(d.left_idr), p ? `terpakai ${rp(d.spent_idr)} · masuk dari jual ${rp(d.received_idr)}` : "dihitung setelah dana diisi", d.left_idr < 0 ? "down" : ""),
    tile("Level belum terisi", rp(d.open_need_idr), d.short_idr > 0 ? `kurang ${rp(d.short_idr)} dari sisa dana` : p ? "cukup dari sisa dana" : "", d.short_idr > 0 ? "warn" : ""));
  const touched = d.levels.filter((x) => x.reached && !x.buys.length).length;
  setTag("tag-plan", [touched ? `${touched} level tersentuh` : "", d.short_idr > 0 || d.left_idr < 0 ? "dana kurang" : ""].filter(Boolean).join(" · "), "warn");
  $("plan-foot").textContent = d.levels.length ? "Level terisi kalau dipilih di form BUY. Alert level dinyalakan di Setting. Info saja, bukan saran beli." : "";
  if (!d.levels.length) { $("plan").replaceChildren(el("div", { class: "empty", text: "Belum ada level. Tambahkan harga dan nominal yang direncanakan." })); return; }
  const status = (x) => x.buys.length ? [el("span", { class: "spot-hit", text: "terisi" }), el("span", { class: "spot-pair-sub", text: `${x.buys.map((i) => `#${i}`).join(", ")} · ${rp(x.filled_idr)}` })]
    : [el("span", { class: x.reached ? "spot-warn" : "", text: x.reached ? "tersentuh, belum terisi" : "menunggu" }),
      x.hit_ts ? el("span", { class: "spot-pair-sub", text: `alert terkirim ${fmtDT(x.hit_ts)}` }) : null];
  $("plan").replaceChildren(el("table", { class: "table-blocks spot-table" },
    el("thead", {}, el("tr", {}, th("Harga level"), th("Nominal", 1), th("Dari harga live", 1), th("Status", 1), th("Aksi", 1))),
    el("tbody", {}, d.levels.map((x) => el("tr", {},
      el("td", { class: "num", "data-label": "Harga level", text: rp(x.price_idr) }),
      el("td", { class: "r num", "data-label": "Nominal", text: rp(x.amount_idr) }),
      el("td", { class: "r num", "data-label": "Dari harga live", text: d.live_idr ? pct((x.price_idr / d.live_idr - 1) * 100) : "—" }),
      el("td", { class: "r", "data-label": "Status" }, ...status(x)),
      el("td", { class: "r spot-act" },
        el("button", { type: "button", class: "pill", text: "Edit", "aria-label": `Edit level ${rp(x.price_idr)}`, onclick: (e) => openLevel(x, e.currentTarget) }),
        el("button", { type: "button", class: "pill pill-danger", text: "Hapus", "aria-label": `Hapus level ${rp(x.price_idr)}`, onclick: (e) => openLevelDelete(x, e.currentTarget) })))))));
}

// One modal for the plan's small forms: `read` returns the request body, or a text to show as the error.
function planForm(title, opener, fields, label, read, method, path) {
  const err = el("p", { class: "error", role: "alert" });
  const save = el("button", { type: "submit", class: label === "Ya, hapus" ? "btn danger" : "btn primary", text: label });
  const form = el("form", { class: "sec-body spot-form", novalidate: true }, ...fields, err,
    el("div", { class: "actions" }, save, el("button", { type: "button", class: "btn", text: "Batal", onclick: closeModal })));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const body = read();
    err.textContent = typeof body === "string" ? body : "";
    if (err.textContent) return;
    await busy(save, "Menyimpan…", async () => {
      try {
        st.plan = await api(`/api/spot/plan${path}`, { method, body });
        closeModal();
        renderPlan();
      } catch (e) { err.textContent = e.message || String(e); }
    });
  });
  openModal(title, form, opener, { cls: "spot-modal-sm" });
}

const moneyField = (id, label, v, dec, ph) => {
  const input = el("input", { id, type: "text", inputmode: "decimal", autocomplete: "off", value: v == null ? "" : toField(v, dec), placeholder: ph });
  bindMoney(input, dec);
  return [input, el("div", { class: "field" }, el("label", { for: id, text: label }), input)];
};

function openFunds(opener) {
  const p = st.plan && st.plan.plan;
  const [total, tf] = moneyField("p-total", "Total dana (Rp)", p && p.total_idr, 2, "mis. 50,000,000");
  const day = el("input", { id: "p-start", type: "date", value: wibInput(p ? p.start_ts : Math.floor(Date.now() / 1000)).slice(0, 10) });
  planForm("Dana rencana DCA", opener, [tf, el("div", { class: "field" }, el("label", { for: "p-start", text: "Dihitung mulai (WIB)" }), day),
    el("p", { class: "hint spot-hint", text: "Sisa dana = total dana, dikurangi BUY, ditambah hasil SELL sejak tanggal ini." })],
  "Simpan", () => (!(num(total.value) > 0) ? "Isi total dana." : !day.value ? "Isi tanggal mulai." : { total_idr: num(total.value), start_date: day.value }), "PUT", "");
}

function openLevel(x, opener) {
  const [price, pf] = moneyField("p-price", "Harga level (Rp per BTC)", x && x.price_idr, 4, "mis. 800,000,000");
  const [amount, af] = moneyField("p-amount", "Nominal beli (Rp)", x && x.amount_idr, 2, "mis. 5,000,000");
  planForm(x ? "Edit level" : "Tambah level", opener, [pf, af], "Simpan",
    () => (num(price.value) > 0 && num(amount.value) > 0 ? { price_idr: num(price.value), amount_idr: num(amount.value) } : "Isi harga level dan nominal."),
    x ? "PUT" : "POST", x ? `/levels/${x.id}` : "/levels");
}

function openLevelDelete(x, opener) {
  planForm("Hapus level ini?", opener, [el("p", { text: `Level ${rp(x.price_idr)} dengan nominal ${rp(x.amount_idr)}. Transaksi BUY yang memilihnya tetap ada, tanpa level.` })],
    "Ya, hapus", () => ({}), "DELETE", `/levels/${x.id}`);
}

$("plan-funds").addEventListener("click", (ev) => openFunds(ev.currentTarget));
$("plan-add").addEventListener("click", (ev) => openLevel(null, ev.currentTarget));

function reloadAll() {
  loadPlan();
  loadLots();
  loadCycle();
  loadSummary();
  loadChart(true);
  loadTxs();
}

// ---- DCA simulation ------------------------------------------------------------------------------
function drawSimLine() {
  // Simulated avg buy (IDR, from renderDca) as a dotted line on the chart, in the chart's quote.
  if (st.simLine && st.series) st.series.removePriceLine(st.simLine);
  st.simLine = null;
  const rate = st.chart && st.chart.usdt_idr;
  const p = st.simAvg == null ? null : st.quote === "USDT" ? (rate ? st.simAvg / rate : null) : st.simAvg;
  if (p && st.series) {
    st.simLine = st.series.createPriceLine({ price: p, color: C.accent, lineWidth: 1,
      lineStyle: LWC.LineStyle.Dotted, axisLabelVisible: true, title: "Avg simulasi" });
  }
  $("leg-sim").hidden = !st.simLine;
}

function setSimAvg(v) {
  if (v === st.simAvg) return;
  st.simAvg = v;
  drawSimLine();
}

function renderDca() {
  const s = st.summary;
  if (!s) return;
  const priceIn = $("dca-price");
  if (!st.dcaPrice) priceIn.value = toField(s.live_idr, 0);
  const nominal = num($("dca-nominal").value), price = num(priceIn.value);
  const cell = (k, v, sub, cls = "") => tile(k, v, sub, cls);
  const out = $("dca-out");
  if (!(nominal > 0 && price > 0)) {
    out.replaceChildren(cell("Avg buy sekarang", rp(s.avg_buy_idr), `${btc(s.held_qty)} BTC dipegang`),
      el("div", { class: "spot-dca-hint", text: "Isi nominal dan harga untuk melihat avg buy baru." }));
    setSimAvg(null);
    return;
  }
  const addQty = nominal / price;
  const total = s.held_qty + addQty;
  const avg = (s.cost_basis_idr + nominal) / total;
  const chg = s.avg_buy_idr ? (avg / s.avg_buy_idr - 1) * 100 : null;
  setSimAvg(avg);
  out.replaceChildren(
    cell("Avg buy baru", rp(avg), s.avg_buy_idr ? `sebelumnya ${rp(s.avg_buy_idr)}` : "belum ada posisi"),
    cell("BTC total setelah beli", btc(total), `+${btc(addQty)} BTC`),
    cell("Perubahan avg", chg == null ? "—" : pct(chg), chg == null ? "" : chg < 0 ? "avg turun" : "avg naik", chg == null || chg === 0 ? "" : chg < 0 ? "up" : "down"));
}

bindMoney($("dca-nominal"), 0, renderDca);
bindMoney($("dca-price"), 4, () => { st.dcaPrice = true; renderDca(); });
$("dca-reset").addEventListener("click", () => {
  st.dcaPrice = false;
  $("dca-nominal").value = "";
  renderDca();
});

// ---- table ---------------------------------------------------------------------------------------
function sideBadge(side) {
  return el("span", { class: `spot-side ${side === "BUY" ? "buy" : "sell"}`, text: side });
}

function whenCell(ts) {
  // "19 Des 2026" over "08:51 WIB": two short lines keep the table inside the card
  const s = fmtDT(ts), cut = s.lastIndexOf(" ");
  return [el("span", { class: "num", text: s.slice(0, cut) }), el("span", { class: "num spot-when-t", text: `${s.slice(cut + 1)} WIB` })];
}

function pairCell(tx) {
  if (tx.side !== "SELL") return [];
  if (!tx.pair) return [el("span", { class: "spot-pair-sub", text: "belum dipasangkan" })];
  return [el("span", { class: `num spot-pnl ${sign(tx.pair.profit_idr)}`, text: rpSigned(tx.pair.profit_idr) }),
    el("span", { class: "spot-pair-sub", text: `${pct(tx.pair.profit_pct)} · ${pairText(tx.pair)}` })];
}

function renderTable() {
  const rows = st.txs;
  const pages = Math.max(1, Math.ceil(rows.length / st.per));
  st.page = Math.min(st.page, pages);
  if (!rows.length) {
    $("table").replaceChildren(el("div", { class: "empty",
      text: st.side ? `Belum ada transaksi ${st.side}.` : "Belum ada transaksi. Klik “Catat transaksi” untuk mulai mencatat beli atau jual BTC di Indodax." }));
    $("pager").replaceChildren();
    return;
  }
  const slice = rows.slice((st.page - 1) * st.per, st.page * st.per);
  const th = (t, r) => el("th", { class: r ? "r" : "", text: t });
  const body = slice.map((tx) => el("tr", {},
    el("td", { class: "spot-when", "data-label": "Waktu" }, ...whenCell(tx.executed_ts), dayCell(tx)),
    el("td", { "data-label": "Jenis" }, sideBadge(tx.side), el("span", { class: "num spot-id", text: `#${tx.id}` })),
    el("td", { class: "r num", "data-label": "Harga", text: rp(tx.price_idr) }),
    el("td", { class: "r num", "data-label": "BTC", text: btc(tx.quantity) }),
    el("td", { class: "r num", "data-label": "Nominal" }, rp(tx.total_idr), el("span", { class: "spot-pair-sub", text: `fee ${rp(tx.fee_idr)}` })),
    el("td", { class: "r spot-pair", "data-label": "Profit pasangan" }, ...pairCell(tx)),
    el("td", { class: "spot-notes", "data-label": "Catatan", text: tx.notes || "" }),
    el("td", { class: "r spot-act" },
      el("button", { type: "button", class: "pill spot-menu-btn", text: "⋯", "aria-label": `Aksi transaksi ${tx.id}`, "aria-expanded": "false",
        onclick: (e) => openMenu(e, [["Edit", (b) => openForm(tx, b)], ["Hapus", (b) => openDelete(tx, b), "danger"]]) }))));
  $("table").replaceChildren(el("table", { class: "table-blocks spot-table" },
    el("thead", {}, el("tr", {}, th("Waktu (WIB)"), th("Jenis · ID"), th("Harga", 1), th("Jumlah BTC", 1), th("Nominal · Fee", 1), th("Profit pasangan", 1), th("Catatan"), th("Aksi", 1))),
    el("tbody", {}, body)));
  const go = (p) => { st.page = p; renderTable(); };
  $("pager").replaceChildren(
    el("span", { class: "note", text: `${rows.length} transaksi · halaman ${st.page} dari ${pages}` }),
    el("span", { class: "actions" },
      el("button", { type: "button", class: "btn", text: "Sebelumnya", disabled: st.page <= 1, onclick: () => go(st.page - 1) }),
      el("button", { type: "button", class: "btn", text: "Berikutnya", disabled: st.page >= pages, onclick: () => go(st.page + 1) })));
}

// ---- modal ----------------------------------------------------------------------------------------
let modal = null;

function closeModal() {
  if (!modal) return;
  const { backdrop, opener } = modal;
  modal = null;
  backdrop.remove();
  document.body.classList.remove("modal-open");
  if (opener && document.contains(opener)) opener.focus();
}

function openModal(title, content, opener, opts = {}) {
  closeModal();
  const box = el("div", { class: `spot-modal ${opts.cls || ""}`.trim(), role: "dialog", "aria-modal": "true", "aria-label": title },
    el("div", { class: "section-head" }, el("h3", { text: title }),
      el("button", { type: "button", class: "spot-close", "aria-label": "Tutup", title: "Tutup", onclick: closeModal })),
    content);
  const backdrop = el("div", { class: "spot-backdrop" }, box);
  backdrop.addEventListener("mousedown", (ev) => { if (ev.target === backdrop) closeModal(); });
  $("modal-root").append(backdrop);
  document.body.classList.add("modal-open");
  modal = { backdrop, box, opener };
  const first = opts.focus || box.querySelector("input, select, button.btn");
  if (first) first.focus();
}

document.addEventListener("keydown", (ev) => {
  if (!modal) return;
  if (ev.key === "Escape") { ev.preventDefault(); closeModal(); return; }
  if (ev.key !== "Tab") return;
  const f = [...modal.box.querySelectorAll("input, select, button, a[href]")].filter((n) => !n.disabled && !n.hidden);
  if (!f.length) return;
  const a = f[0], z = f[f.length - 1];
  if (ev.shiftKey && document.activeElement === a) { ev.preventDefault(); z.focus(); }
  else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus(); }
});

function wibInput(ts) {
  const d = new Date((ts + WIB) * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function openForm(tx, opener) {
  const edit = !!tx;
  const f = {};
  const field = (id, label, input, hint) => el("div", { class: "field" }, el("label", { for: id, text: label }), input, hint);
  const text = (id, mode, val, ph) => el("input", { id, type: "text", inputmode: mode, autocomplete: "off", value: val || "", placeholder: ph || "" });
  f.side = el("select", { id: "f-side" }, el("option", { value: "BUY", text: "BUY (beli)" }), el("option", { value: "SELL", text: "SELL (jual)" }));
  f.side.value = tx ? tx.side : "BUY";
  f.time = el("input", { id: "f-time", type: "datetime-local", required: true, value: wibInput(tx ? tx.executed_ts : Math.floor(Date.now() / 1000)) });
  f.price = text("f-price", "decimal", tx ? toField(tx.price_idr, 4) : "", "Rp per 1 BTC");
  f.total = text("f-total", "decimal", tx ? toField(tx.total_idr, 2) : "", "mis. 1,000,000");
  f.qty = text("f-qty", "decimal", tx ? toField(tx.quantity, 10) : "", "mis. 0.00055");
  f.fee = text("f-fee", "decimal", tx ? toField(tx.fee_idr, 2) || "0" : "0");
  f.exchange = el("input", { id: "f-exchange", type: "text", maxlength: "32", autocomplete: "off", value: tx ? tx.exchange : "INDODAX" });
  f.notes = el("input", { id: "f-notes", type: "text", maxlength: "1000", autocomplete: "off", value: tx && tx.notes ? tx.notes : "", placeholder: "opsional" });
  const err = el("p", { class: "error", role: "alert" });
  let last = null;  // which amount the user typed last: only that one is sent, the API derives the other

  const HINT = {
    BUY: "Isi salah satu sesuai Received Amount di Indodax: BTC yang diterima, atau nilai rupiahnya (setelah fee). Yang lain dihitung otomatis.",
    SELL: "Isi salah satu: jumlah BTC yang dijual, atau rupiah yang diterima (setelah fee). Yang lain dihitung otomatis.",
  };
  const hint = el("p", { class: "hint spot-hint", text: HINT[f.side.value] });
  const preview = () => {
    // same rule as the API: BUY nominal = price x BTC received, SELL nominal = price x BTC - fee;
    // without a typed amount an edit keeps its BTC
    const price = num(f.price.value), fee = f.side.value === "SELL" ? num(f.fee.value) : 0;
    hint.textContent = HINT[f.side.value];
    if (!(price > 0)) return;
    if (last === "total") { if (f.total.value) f.qty.value = toField((num(f.total.value) + fee) / price, 10); }
    else if (f.qty.value) f.total.value = toField(num(f.qty.value) * price - fee, 2);
  };
  bindMoney(f.price, 4, preview);
  bindMoney(f.total, 2, () => { last = "total"; if (!f.total.value) f.qty.value = ""; preview(); });
  bindMoney(f.qty, 10, () => { last = "qty"; if (!f.qty.value) f.total.value = ""; preview(); });
  bindMoney(f.fee, 2, preview);
  f.side.addEventListener("change", preview);

  const was = { side: f.side.value, time: f.time.value, price: f.price.value, fee: f.fee.value };

  // SELL only: which BUYs are being sold. Optional; nothing is picked for the user.
  const picked = new Set(tx && tx.pair_buy_ids ? tx.pair_buy_ids : []);
  const own = new Map(tx && tx.pair ? tx.pair.buys.map((b) => [b.id, b.quantity]) : []);
  let buys = null;   // null until loaded: then the pair is not sent, so an edit keeps it
  const pairList = el("div", { class: "spot-pick", role: "group", "aria-label": "BUY yang dijual" });
  const pairSum = el("p", { class: "hint spot-pick-sum", "aria-live": "polite" });
  const pairBox = el("div", { class: "field" }, el("span", { class: "spot-pick-lbl", text: "Menjual BUY yang mana? (opsional)" }), pairList, pairSum);
  const free = (b) => (b.pair_left || 0) + (own.get(b.id) || 0);   // on edit, this SELL's own share counts as free
  const pairNote = () => {
    if (!buys) { pairSum.textContent = ""; return; }
    if (!picked.size) { pairSum.textContent = "Kosong = tidak dihitung di Realized PNL jual beli pendek."; return; }
    const sum = buys.filter((b) => picked.has(b.id)).reduce((a, b) => a + free(b), 0), qty = num(f.qty.value);
    pairSum.textContent = `Sisa BTC di BUY terpilih: ${btc(sum)}.`
      + (qty - sum >= SAT ? ` Jumlah jual lebih banyak ${btc(qty - sum)} BTC; kelebihannya tidak dihitung.` : "");
  };
  const renderPairs = () => {
    // same order as the API: time, then id (a new SELL comes last)
    const at = edit && f.time.value === was.time ? tx.executed_ts : f.time.value ? Date.parse(`${f.time.value}:00+07:00`) / 1000 : Infinity;
    const before = (b) => b.executed_ts < at || (b.executed_ts === at && (!edit || b.id < tx.id));
    const rows = buys.filter((b) => !(edit && b.id === tx.id) && (picked.has(b.id) || (before(b) && free(b) >= SAT)));
    pairList.replaceChildren(...(rows.length ? rows.map((b) => {
      const box = el("input", { type: "checkbox", checked: picked.has(b.id) });
      box.addEventListener("change", () => { if (box.checked) picked.add(b.id); else picked.delete(b.id); pairNote(); });
      return el("label", { class: "spot-pick-row" }, box,
        el("span", { class: "num" }, el("b", { text: `#${b.id} · ${rp(b.price_idr)}` }),
          el("span", { class: "spot-pair-sub", text: `${fmtDT(b.executed_ts)} · sisa ${btc(free(b))} BTC` })));
    }) : [el("span", { class: "spot-pair-sub", text: "Tidak ada BUY yang masih tersisa sebelum waktu ini." })]));
    pairNote();
  };
  const syncPairs = async () => {
    pairBox.hidden = f.side.value !== "SELL";
    if (pairBox.hidden) return;
    if (buys) { renderPairs(); return; }
    pairList.replaceChildren(el("span", { class: "spot-pair-sub", text: "Memuat daftar BUY…" }));
    try {
      buys = await api("/api/spot/transactions?side=BUY");
      renderPairs();
    } catch (e) {
      pairList.replaceChildren(el("span", { class: "spot-pair-sub", text: `Gagal memuat daftar BUY: ${e.message || e}` }));
    }
  };
  // BUY only: the plan level it fills. Optional, nothing is picked for the user.
  const levels = (st.plan && st.plan.levels) || [];
  f.level = el("select", { id: "f-level" }, el("option", { value: "0", text: "Tidak memakai level" }),
    ...levels.map((x) => el("option", { value: x.id, text: `${rp(x.price_idr)} · ${rp(x.amount_idr)}${x.buys.length ? " · terisi" : ""}` })));
  f.level.value = String((tx && tx.plan_level_id) || 0);
  const levelBox = field("f-level", "Untuk level rencana mana? (opsional)", f.level);
  const syncLevel = () => { levelBox.hidden = f.side.value !== "BUY" || !levels.length; };
  f.side.addEventListener("change", syncLevel);
  syncLevel();
  const cycleLine = el("p", { class: "hint spot-hint spot-cycle-line", "aria-live": "polite" });
  let cycleReq = 0;
  const syncCycle = async () => {
    const id = ++cycleReq;
    cycleLine.hidden = f.side.value !== "BUY";
    const at = Date.parse(`${f.time.value}:00+07:00`) / 1000;
    if (cycleLine.hidden || !(at > 0)) { cycleLine.textContent = ""; return; }
    try {
      const c = await api(`/api/spot/cycle?at=${at}`);
      if (id !== cycleReq) return;   // a newer time was picked meanwhile
      cycleLine.textContent = c.ready ? `Siklus saat itu: ${cycleText(c).join(" · ")}. Info saja.` : "";
      cycleLine.classList.toggle("spot-warn", !!(c.ready && c.zone.length));
    } catch { if (id === cycleReq) cycleLine.textContent = ""; }
  };
  f.side.addEventListener("change", syncCycle);
  f.time.addEventListener("change", syncCycle);
  f.side.addEventListener("change", syncPairs);
  f.time.addEventListener("change", () => { if (buys) renderPairs(); });
  for (const i of [f.price, f.total, f.qty, f.fee]) i.addEventListener("input", pairNote);

  const live = el("button", { type: "button", class: "linkbtn spot-live", text: "Pakai harga live", onclick: () => {
    const p = st.summary && st.summary.live_idr;
    if (p) { f.price.value = toField(p, 4); preview(); f.price.focus(); }
  } });
  const save = el("button", { type: "submit", class: "btn primary", text: edit ? "Simpan perubahan" : "Simpan" });
  const form = el("form", { class: "sec-body spot-form", novalidate: true },
    el("div", { class: "form-grid" },
      field("f-side", "Jenis", f.side),
      field("f-time", "Waktu (WIB)", f.time),
      field("f-price", "Harga per BTC (Rp)", f.price, live),
      field("f-fee", "Fee (Rp)", f.fee),
      field("f-total", "Nominal (Rp)", f.total),
      field("f-qty", "Jumlah BTC", f.qty)),
    hint,
    cycleLine,
    levelBox,
    pairBox,
    el("div", { class: "form-grid" },
      field("f-exchange", "Exchange", f.exchange),
      field("f-notes", "Catatan", f.notes)),
    err,
    el("div", { class: "actions" }, save, el("button", { type: "button", class: "btn", text: "Batal", onclick: closeModal })));

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    err.textContent = "";
    const price = num(f.price.value);
    if (!f.time.value) { err.textContent = "Isi waktu transaksi."; return; }
    if (!(price > 0)) { err.textContent = "Harga per BTC harus lebih dari 0."; return; }
    if (!edit && !last) { err.textContent = "Isi salah satu: nominal Rp atau jumlah BTC."; return; }
    const body = { side: f.side.value, executed_at: `${f.time.value}:00+07:00`, price_idr: price, fee_idr: num(f.fee.value),
      exchange: f.exchange.value.trim() || "INDODAX", notes: f.notes.value.trim() };
    if (edit) {
      // send only what changed: resending price or fee makes the API recompute the nominal, time would lose its seconds
      if (f.side.value === was.side) delete body.side;
      if (f.time.value === was.time) delete body.executed_at;
      if (f.price.value === was.price) delete body.price_idr;
      if (f.fee.value === was.fee) delete body.fee_idr;
    }
    if (f.side.value === "BUY" && levels.length && f.level.value) body.plan_level_id = Number(f.level.value);
    if (f.side.value === "SELL" && buys) body.pair_buy_ids = [...picked];
    if (last === "total") body.total_idr = num(f.total.value);
    if (last === "qty") body.quantity = num(f.qty.value);
    if (last && !(body.total_idr > 0 || body.quantity > 0)) { err.textContent = "Nominal atau jumlah BTC harus lebih dari 0."; return; }
    await busy(save, "Menyimpan…", async () => {
      try {
        await api(edit ? `/api/spot/transactions/${tx.id}` : "/api/spot/transactions", { method: edit ? "PUT" : "POST", body });
        closeModal();
        reloadAll();
      } catch (e) {
        err.textContent = e.message || String(e);
      }
    });
  });
  openModal(edit ? `Edit transaksi #${tx.id}` : "Catat transaksi", form, opener);
  syncPairs();
  syncCycle();
}

function openDelete(tx, opener) {
  const err = el("p", { class: "error", role: "alert" });
  const cancel = el("button", { type: "button", class: "btn", text: "Batal", onclick: closeModal });
  const del = el("button", { type: "button", class: "btn danger", text: "Ya, hapus" });
  del.addEventListener("click", async () => {
    cancel.disabled = true;
    await busy(del, "Menghapus…", async () => {
      try {
        await api(`/api/spot/transactions/${tx.id}`, { method: "DELETE" });
        closeModal();
        reloadAll();
      } catch (e) {
        err.textContent = e.message || String(e);
      }
    });
    cancel.disabled = false;
  });
  const row = (k, v) => el("div", { class: "spot-confirm-row" }, el("span", { class: "k", text: k }), el("span", { class: "v", text: v }));
  const body = el("div", { class: "sec-body spot-confirm" },
    el("div", { class: "spot-confirm-sum" },
      sideBadge(tx.side),
      el("div", { class: "spot-confirm-amt" },
        el("strong", { class: "num", text: rp(tx.total_idr) }),
        el("span", { class: "num", text: `${btc(tx.quantity)} BTC @ ${rp(tx.price_idr)}` }))),
    el("div", { class: "spot-confirm-list" },
      row("Waktu", `${fmtDT(tx.executed_ts)} WIB`),
      row("Fee", rp(tx.fee_idr)),
      tx.notes ? row("Catatan", tx.notes) : null),
    el("p", { class: "spot-confirm-warn", text: "Avg buy, PNL, dan penanda di chart akan dihitung ulang tanpa transaksi ini. Penghapusan tidak bisa dibatalkan." }),
    err,
    el("div", { class: "spot-confirm-actions" }, cancel, del));
  openModal("Hapus transaksi ini?", body, opener, { cls: "spot-modal-sm", focus: cancel });
}

// ---- CSV export ----------------------------------------------------------------------------------
$("export").addEventListener("click", async (ev) => {
  // Fetch the file ourselves so the button can show a spinner until it is ready.
  ev.preventDefault();
  const a = ev.currentTarget;
  await busy(a, "Mengekspor…", async () => {
    try {
      const res = await fetch(a.href, { credentials: "same-origin" });
      if (res.status === 401) { location.assign("/login"); return; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const m = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "");
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: m ? m[1] : "spot_btc.csv" });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      alert(`Export CSV gagal: ${e.message || e}`);
    }
  });
});

// ---- controls and boot -------------------------------------------------------------------------------
function markOn() {
  for (const b of $("tf").querySelectorAll("button")) b.classList.toggle("on", b.dataset.tf === st.tf);
  $("tf-more").textContent = TF_MORE[st.tf] || "Lainnya";
  $("tf-more").classList.toggle("on", st.tf in TF_MORE);
  $("tf-more").setAttribute("aria-label", TF_MORE[st.tf] ? `Timeframe lainnya, sekarang ${TF_MORE[st.tf]}` : "Timeframe lainnya");
  for (const b of $("mode").querySelectorAll("button")) b.classList.toggle("on", b.dataset.mode === st.mode);
  for (const b of $("quote").querySelectorAll("button")) b.classList.toggle("on", b.dataset.quote === st.quote);
  for (const b of $("side").querySelectorAll("button")) b.classList.toggle("on", b.dataset.side === st.side);
}

function pick(group, attr, apply) {
  $(group).addEventListener("click", (ev) => {
    const b = ev.target.closest(`button[data-${attr}]`);
    if (!b) return;
    apply(b.dataset[attr]);
    markOn();
  });
}

$("fit").addEventListener("click", () => {
  chart.priceScale("right").applyOptions({ autoScale: true });
  chart.timeScale().fitContent();
});
function setTf(v) {
  if (v === st.tf) return;
  st.tf = v; localStorage.setItem(KEY.tf, v);
  st.pinned = null; hideTip();
  loadChart(false);
}
pick("tf", "tf", setTf);
$("tf-more").addEventListener("click", (ev) => openMenu(ev, Object.entries(TF_MORE).map(([v, text]) =>
  [text, () => { setTf(v); markOn(); }, v === st.tf ? "on" : ""])));
pick("mode", "mode", (v) => {
  if (v === st.mode) return;
  st.mode = v; localStorage.setItem(KEY.mode, v);
  buildSeries();
  if (st.chart && st.chart.candles.length) renderChart(true);
});
pick("quote", "quote", (v) => {
  if (v === st.quote) return;
  st.quote = v; localStorage.setItem(KEY.quote, v);
  st.pinned = null; hideTip();
  buildSeries();
  st.series.applyOptions({ priceFormat: { type: "price", ...priceFmt() } });
  loadChart(false);
});
pick("side", "side", (v) => { st.side = v; st.page = 1; loadTxs(true); });
$("per").value = String(st.per);
$("per").addEventListener("change", () => { st.per = Number($("per").value); localStorage.setItem(KEY.per, String(st.per)); st.page = 1; renderTable(); });
$("add").addEventListener("click", (ev) => openForm(null, ev.currentTarget));

markOn();
setTab(st.tab);
buildSeries();
initShell();
connectWs(() => {});  // nav price and status only
loadSummary();
loadChart(false);
loadTxs();
loadLots();
loadPlan();
loadCycle();
setInterval(() => { if (!document.hidden && !modal) loadCycle(); }, 300000);   // changes once a day
setInterval(() => {
  if (document.hidden || modal) return;
  loadSummary();
  loadChart(true);
  loadLots();
  loadPlan();
}, LIVE_MS);
