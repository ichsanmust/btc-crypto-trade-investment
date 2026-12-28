// Spot: catatan BTC spot Indodax (manual). Harga rata-rata beli, PNL, chart dengan penanda beli/jual,
// simulasi DCA dan riwayat transaksi. Info saja: aplikasi ini tidak pernah memasang order.
// Berkas ini memuat data dan menyatukan bagiannya: spot-chart, spot-lots, spot-plan, spot-history, spot-form.
import { fitAll } from "/static/chart-base.js";
import { infoIcon } from "/static/info.js";
import { menuOpen, openMenu } from "/static/menu.js";
import { modalOpen } from "/static/modal.js";
import { api, connectWs, el, fmtNum, fmtWib, initShell } from "/static/shell.js";
import { $, btc, KEY, money, page, pct, rp, rpSigned, sign, st, TF_MORE } from "/static/spot-base.js";
import { buildSeries, chart, clearChart, renderChart, renderCycleInfo, setLoader, setSimAvg, unpin, updateChart } from "/static/spot-chart.js";
import { openForm } from "/static/spot-form.js";
import { loadTxs, renderTable } from "/static/spot-history.js";
import { renderLots, targetsHit } from "/static/spot-lots.js";
import { ageText, mergeTail, STALE_S } from "/static/spot-math.js";
import { fundsShort, levelsHit, renderDca, renderPlan, whenSim } from "/static/spot-plan.js";
import { setTiles } from "/static/ui.js";

const LIVE_MS = 10000;   // same cadence as the Cycle page

// ---- figures ------------------------------------------------------------------------------
const PAIR_INFO = "Hasil jual dibanding harga BUY yang dipilih, setelah fee. Info saja: Realized PNL memakai rata-rata semua pembelian, dan Total PNL tidak menambahkan angka ini.";

// Profit of the SELLs against the BUYs chosen for them. Extra information: never added to the total PNL.
function pairTile(s) {
  const open = s.sell_count - (s.pair_count || 0);
  const sub = s.pair_count
    ? `${s.pair_profit_pct == null ? "" : `${pct(s.pair_profit_pct)}, `}${s.pair_win_count} dari ${s.pair_count} jual untung${open ? `, ${open} belum dipasangkan` : ""}`
    : "pilih BUY yang dijual lewat Edit di transaksi SELL";
  return ["Realized PNL jual beli pendek", rpSigned(s.pair_profit_idr), sub, sign(s.pair_profit_idr), PAIR_INFO];
}

function renderKpis() {
  const s = st.summary, noPrice = s.live_idr == null && s.held_qty > 0;
  setTiles($("kpis"), [
    ["Nilai sekarang", rp(s.current_value_idr), `${btc(s.held_qty)} BTC dipegang`],
    ["Floating PNL", rpSigned(s.floating_pnl_idr), noPrice ? "harga live belum ada" : s.floating_pnl_pct == null ? "belum ada posisi" : pct(s.floating_pnl_pct), sign(s.floating_pnl_idr)],
    ["Harga rata-rata beli", rp(s.avg_buy_idr), s.avg_buy_usdt == null ? "" : `sekitar ${fmtNum(s.avg_buy_usdt, 2)} USDT`],
    ["Total PNL", rpSigned(s.total_pnl_idr),
      noPrice ? "harga live belum ada" : s.total_pnl_pct == null ? "belum ada pembelian" : `${pct(s.total_pnl_pct)} dari total pembelian`, sign(s.total_pnl_idr)]]);
  setTiles($("kpis-more"), [
    ["Modal aktif", rp(s.cost_basis_idr), s.usdt_idr ? `kurs 1 USDT = ${rp(s.usdt_idr)}` : "kurs USDT belum ada"],
    ["Total buy", rp(s.invested_idr), `${s.buy_count} transaksi, termasuk fee`],
    ["Total sell", rp(s.total_sold_idr), `${s.sell_count} transaksi, setelah fee`],
    ["Realized PNL", rpSigned(s.realized_pnl_idr), `total fee ${rp(s.total_fee_idr)}`, sign(s.realized_pnl_idr)],
    pairTile(s)]);
}

/** What asks for a look, at the top of the page; each one opens its tab. */
function renderAttention() {
  const hit = targetsHit(), levels = levelsHit(), short = fundsShort();
  const list = [hit ? ["lots", `${hit} target jual tersentuh`] : null, levels ? ["plan", `${levels} level DCA tersentuh`] : null,
    short ? ["plan", `Dana rencana kurang ${rp(short)}`] : null].filter(Boolean);
  const host = $("attention"), key = list.join("|");
  if (host.dataset.key === key) return;   // same as before: keep the focus
  host.dataset.key = key;
  host.hidden = !list.length;
  host.replaceChildren(el("span", { class: "k", text: "Perlu dilihat" }), ...list.map(([tab, text]) =>
    el("button", { type: "button", class: "textbtn", text, onclick: () => { setTab(tab, true); $("tabs").scrollIntoView({ block: "start" }); } })));
}

/** The price and its age. Indodax's last price can sit still for a while, so the page says how old it is. */
function renderPrice() {
  const at = st.priceAt, age = at == null ? null : Date.now() / 1000 + st.skew - at, old = age != null && age > STALE_S;
  const live = st.chart && st.chart.live_price;
  $("meta").replaceChildren(el("span", { class: "k", text: old ? "Harga terakhir" : "Harga live" }), el("b", { text: live == null ? "—" : money(live) }));
  const text = at == null ? "harga live belum ada" : old ? `harga ${fmtWib(at)} WIB, sudah ${ageText(age)}` : `harga ${fmtWib(at, false, true)} WIB`;
  $("kpi-note").textContent = `Indodax BTC/IDR, ${text}`;
  $("kpi-note").classList.toggle("warn", old);
  $("live-note").textContent = st.offline ? "Live terputus, menampilkan data terakhir. Dicoba lagi otomatis." : `Harga live dicek tiap ${LIVE_MS / 1000} detik.`;
}

// ---- tabs -----------------------------------------------------------------------------------
function setTab(tab, focus) {
  st.tab = tab;
  localStorage.setItem(KEY.tab, tab);
  for (const b of $("tabs").querySelectorAll("[data-tab]")) {
    const on = b.dataset.tab === tab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus({ preventScroll: true });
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

// ---- data loading ------------------------------------------------------------------------------
let chartAsked = 0, chartBusy = false, liveAsked = 0, livePending = 0;

/** The whole chart: every candle and transaction. On load, another timeframe or currency, a changed ledger, a gap. */
async function loadChart(keep) {
  const id = ++chartAsked;
  chartBusy = true;
  if (!keep) setLoader("Memuat chart…", true);
  try {
    const r = await api(`/api/spot/chart?tf=${encodeURIComponent(st.tf)}&quote=${st.quote}`);
    if (id !== chartAsked) return;
    st.chart = r;
    if (r.candles.length) { setLoader(null); renderChart(keep); }
    else {
      clearChart();
      setLoader("Data candle Indodax belum tersedia. Dicoba lagi otomatis.", false);
    }
    renderPrice();
  } catch (e) {
    if (id === chartAsked && !keep) { st.chart = null; setLoader(`Gagal memuat chart: ${e.message || e}. Dicoba lagi otomatis.`, false); }
  } finally {
    if (id === chartAsked) chartBusy = false;
  }
}

function followChart(c, rev) {
  if (chartBusy || c.tf !== st.tf || c.quote !== st.quote) return;
  if (!st.chart || !st.chart.candles.length) { loadChart(false); return; }
  if (rev !== st.chart.rev) {   // changed here or on another device
    loadChart(true);
    loadTxs();
    loadCycle();
    return;
  }
  Object.assign(st.chart, { live_price: c.live_price, avg_buy_price: c.avg_buy_price, usdt_idr: c.usdt_idr || st.chart.usdt_idr });
  const fresh = mergeTail(st.chart.candles, c.candles);
  if (fresh) updateChart(fresh); else loadChart(true);
}

/** Everything that follows the price, in one light call. */
async function loadLive() {
  const id = ++liveAsked;
  livePending++;
  try {
    const r = await api(`/api/spot/live?tf=${encodeURIComponent(st.tf)}&quote=${st.quote}`);
    if (id !== liveAsked) return;
    st.offline = false;
    st.priceAt = r.price_at;
    st.skew = r.now - Date.now() / 1000;
    st.summary = r.summary;
    st.lots = r.lots;
    st.plan = r.plan;
    followChart(r.chart, r.rev);
    renderKpis();
    renderLots();
    renderPlan();
    renderDca();
    renderAttention();
  } catch (e) {
    if (id !== liveAsked) return;
    st.offline = true;
    if (!st.summary) {
      const why = `${e.message || e}. Dicoba lagi otomatis.`;
      $("kpis").replaceChildren(el("div", { class: "empty down", text: `Gagal memuat ringkasan: ${why}` }));
      for (const host of ["lots", "plan"]) $(host).replaceChildren(el("div", { class: "empty down", text: `Gagal memuat: ${why}` }));
    }
  } finally {
    livePending--;
  }
  renderPrice();
}

async function loadCycle() {
  try { st.cycle = await api("/api/spot/cycle"); } catch { return; }   // extra info: keep the page as it is
  renderCycleInfo();
  if (!menuOpen()) renderTable();   // the open menu belongs to a row
}

page.refresh = loadLive;
page.changed = () => {
  loadLive();
  loadChart(true);
  loadTxs();
  loadCycle();
};

// ---- controls and boot -------------------------------------------------------------------------------
function markOn() {
  const mark = (group, attr, value) => {
    for (const b of $(group).querySelectorAll(`button[data-${attr}]`)) {
      b.classList.toggle("on", b.dataset[attr] === value);
      b.setAttribute("aria-pressed", String(b.dataset[attr] === value));
    }
  };
  mark("tf", "tf", st.tf);
  mark("mode", "mode", st.mode);
  mark("quote", "quote", st.quote);
  $("tf-more").textContent = TF_MORE[st.tf] || "Lainnya";
  $("tf-more").classList.toggle("on", st.tf in TF_MORE);
  $("tf-more").setAttribute("aria-label", TF_MORE[st.tf] ? `Timeframe lainnya, sekarang ${TF_MORE[st.tf]}` : "Timeframe lainnya");
}

function pick(group, attr, apply) {
  $(group).addEventListener("click", (ev) => {
    const b = ev.target.closest(`button[data-${attr}]`);
    if (b) set(attr, b.dataset[attr], apply);
  });
}
function set(attr, v, apply) {
  if (v === st[attr]) return;
  st[attr] = v;
  localStorage.setItem(KEY[attr], v);
  markOn();
  apply();
}
const newTf = () => { unpin(); loadChart(false); };

$("fit").addEventListener("click", () => fitAll(chart));
pick("tf", "tf", newTf);
$("tf-more").addEventListener("click", (ev) => openMenu(ev, Object.entries(TF_MORE).map(([v, text]) =>
  [text, () => set("tf", v, newTf), v === st.tf ? "on" : ""])));
pick("mode", "mode", () => {
  buildSeries();
  if (st.chart && st.chart.candles.length) renderChart(true);
});
pick("quote", "quote", () => {
  unpin();
  buildSeries();
  loadChart(false);
});
$("add").addEventListener("click", (ev) => openForm(null, ev.currentTarget));
$("leg-zone").append(infoIcon("zona waspada", "Hari ke-40 siklus DCL sampai DCL berikutnya, dan jendela WCL yang sudah dimulai. Diambil dari halaman Cycle."));

markOn();
setTab(st.tab);
buildSeries();
whenSim(setSimAvg);
initShell();
connectWs(() => {});  // nav price and status only
loadChart(false);
loadLive();
loadTxs();
loadCycle();
const idle = () => document.hidden || modalOpen();
setInterval(() => { if (!idle()) loadCycle(); }, 300000);   // changes once a day
setInterval(() => {
  if (document.hidden) return;
  renderPrice();   // its age grows even when no answer comes
  // One poll at a time: when Indodax hangs, a newer one would make the page throw away every slow answer.
  if (!idle() && !livePending) loadLive();
}, LIVE_MS);
document.addEventListener("visibilitychange", () => { if (!idle()) loadLive(); });
