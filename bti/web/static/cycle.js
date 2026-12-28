// Cycle (spec 2026-12-19-menu-cycle): spot Binance BTCUSDT chart W/D/4H/1H with DCL/WCL markers, 4-year lows, and
// shaded windows for the next DCL/WCL/4-year low. Info only, not a trading signal. This file loads and wires the parts:
// cycle-base (state, chart), cycle-chart (candles, markers), cycle-overlay (drawings), cycle-card (texts), cycle-prefs.
import { fitAll } from "/static/chart-base.js";
import { $, chart, view } from "/static/cycle-base.js";
import { renderCard, setPrice } from "/static/cycle-card.js";
import { loadBars, pollLive, render, renderMarkers, setTf, whenPrice } from "/static/cycle-chart.js";
import { dayMissing } from "/static/cycle-math.js";
import { scheduleOverlay } from "/static/cycle-overlay.js";
import { prefs, setMode, syncPrefs, toggleLayer } from "/static/cycle-prefs.js";
import { infoIcon } from "/static/info.js";
import { api, connectWs, el, initShell } from "/static/shell.js";

const LIVE_MS = 10000;
const STATE_MS = 5 * 60 * 1000;
const RETRY_MS = 10000;

/** The daily candle closed, but the state is still from before: its signals and stops are a day old. */
const behind = () => !!view.st && dayMissing(view.day, view.st.data);

let retry = 0;
async function loadState() {
  clearTimeout(retry);
  try {
    view.st = await api("/api/cycle/state");
    view.stateError = null;
    renderCard();
    render({ added: 0 });
  } catch (e) {
    view.stateError = e.message || String(e);
    if (view.st) renderCard();   // what was loaded before stays, with a note
    else $("card").replaceChildren(el("div", { class: "empty down", text: `Gagal memuat data siklus: ${view.stateError}. Dicoba lagi otomatis.` }));
  }
  const again = view.stateError || !view.st.ready || view.st.data.filling || view.st.data.error || behind();
  retry = setTimeout(async () => { await loadState(); if (!view.bars.length) loadBars(); }, again ? RETRY_MS : STATE_MS);
}

// ---- layer toggles ------------------------------------------------------------------------
function renderToggles() {
  for (const b of document.querySelectorAll("[data-layer]")) {
    const on = !!prefs.layers[b.dataset.layer];
    b.classList.toggle("off", !on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.disabled = prefs.mode !== "custom";   // in the presets the buttons are only the legend of what is drawn
    b.hidden = b.disabled && !on;
  }
  for (const g of document.querySelectorAll(".cycle-layers .cyc-group")) g.hidden = ![...g.querySelectorAll("[data-layer]")].some((b) => !b.hidden);
  for (const b of $("layer-mode").querySelectorAll("button")) {
    b.classList.toggle("on", b.dataset.mode === prefs.mode);
    b.setAttribute("aria-pressed", String(b.dataset.mode === prefs.mode));
  }
  const l = prefs.layers;
  $("guess-note").hidden = !(l.wdcl || l.wwcl || l.dcl60 || l.y4 || l.phase);
}

$("layer-mode").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]");
  if (!b || b.dataset.mode === prefs.mode) return;
  setMode(b.dataset.mode);
  redrawLayers();
});

$("layers").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-layer]");
  if (!b) return;
  toggleLayer(b.dataset.layer);
  redrawLayers();
});

function redrawLayers() {
  renderToggles();
  renderMarkers();
  scheduleOverlay();
}

// What each choice and layer means: the buttons carry it in data-help, the i icon lists it (a touch screen has no hover).
$("layer-mode").append(infoIcon("isi chart", [...$("layer-mode").querySelectorAll("[data-help]")].map((b) => [b.textContent.trim(), b.dataset.help])));
for (const g of document.querySelectorAll(".cycle-layers .cyc-group")) {
  g.firstElementChild.after(infoIcon(`layer ${g.firstElementChild.textContent}`, [...g.querySelectorAll("[data-help]")].map((b) => [b.textContent.trim().replace(/\s+/g, " "), b.dataset.help])));
}

// ---- boot -------------------------------------------------------------------------------
$("fit").addEventListener("click", () => fitAll(chart));
$("tf").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tf]");
  if (b && b.dataset.tf !== view.tf) setTf(b.dataset.tf);
});
whenPrice((price, day) => {
  const was = behind();
  setPrice(price, day);
  if (!was && behind()) loadState();
});
initShell();
connectWs(() => {});  // nav price and status only
renderToggles();
view.stateLoaded = loadState();
setTf(view.tf);
async function takePrefs() {
  if (!await syncPrefs()) return;
  redrawLayers();
  if (view.st && view.st.ready) renderCard();
}
takePrefs();
document.addEventListener("visibilitychange", () => { if (!document.hidden) takePrefs(); });   // changed on another device meanwhile
setInterval(pollLive, LIVE_MS);
