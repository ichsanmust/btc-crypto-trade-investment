// Spot page: shared state, number formats, and the money inputs.
import { el, fmtNum, fmtRp, pad, WIB } from "/static/shell.js";
import { fmtTyped, toField } from "/static/spot-math.js";

export const STEP = { "1": 60, "15": 900, "30": 1800, "60": 3600, "240": 14400, "1D": 86400, "3D": 259200, "1W": 604800 };
export const TF_MORE = { "1": "1m", "15": "15m", "30": "30m", "3D": "3D" };   // behind the "Lainnya" button
export const KEY = { tf: "btcti.spot.tf", mode: "btcti.spot.mode", quote: "btcti.spot.quote", per: "btcti.spot.per", tab: "btcti.spot.tab" };
export const SAT = 5e-9;   // less BTC than this shows as 0.00000000, so it is not worth mentioning (SAT in bti/spot/lots.py)

export const $ = (id) => document.getElementById(id);
const stored = (k, ok, d) => { const v = localStorage.getItem(KEY[k]); return ok.includes(v) ? v : d; };
export const st = {
  tf: stored("tf", Object.keys(STEP), "1D"), mode: stored("mode", ["candle", "line"], "candle"),
  quote: stored("quote", ["IDR", "USDT"], "IDR"), per: Number(stored("per", ["10", "25", "50"], "10")),
  tab: stored("tab", ["lots", "plan", "sim"], "lots"),
  summary: null, chart: null, lots: null, plan: null, cycle: null, simAvg: null, priceAt: null, skew: 0,
};
/** What the parts ask of the page; spot.js fills it in. */
export const page = { changed() {}, refresh() {} };

export const rp = (v) => fmtRp(v);
export const rpSigned = (v) => fmtRp(v, true);
export const pct = (v) => (v == null ? "" : `${v > 0 ? "+" : ""}${fmtNum(v, 2)}%`);
export const btc = (v) => (v == null ? "—" : fmtNum(v, 8));
export const sign = (v) => (v == null || v === 0 ? "" : v > 0 ? "up" : "down");
export const money = (v) => (st.quote === "USDT" ? `${fmtNum(v, 2)} USDT` : rp(v));
export const th = (text, right) => el("th", { class: right ? "r" : "", text });
export const sideBadge = (side) => el("span", { class: `spot-side ${side === "BUY" ? "buy" : "sell"}`, text: side });

export function pairText(p) {
  return `jual dari ${p.buys.map((b) => `#${b.id}`).join(", ")}${p.unmatched_qty >= SAT ? `, ${btc(p.unmatched_qty)} BTC tanpa pasangan` : ""}`;
}

/** Value for a datetime-local input, in WIB. */
export function wibInput(ts) {
  const d = new Date((ts + WIB) * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export const nowTs = () => Math.floor(Date.now() / 1000);

/** Marks on a tab stay visible while another tab is open: a number, or a dot when `text` is "•". `label` is read aloud. */
export function setTag(id, text, label = "", cls = "") {
  const t = $(id);
  t.hidden = !text;
  t.className = `spot-tag ${text === "•" ? "dot " : ""}${cls}`.trim();
  t.replaceChildren(el("span", { "aria-hidden": "true", text: text === "•" ? "" : text }), el("span", { class: "sr-only", text: ` ${label}` }));
}

// ---- formatted number inputs (thousand separators, caret kept) ------------------------
export function bindMoney(input, dec, onTyped) {
  input.addEventListener("input", () => {
    const caret = input.selectionStart ?? input.value.length;
    const sig = input.value.slice(0, caret).replace(/[^0-9.]/g, "").length;
    const f = fmtTyped(input.value, dec);
    input.value = f;
    let pos = 0;
    for (let n = 0; sig > 0 && pos < f.length;) {
      if (/[0-9.]/.test(f[pos++]) && ++n === sig) break;
    }
    if (document.activeElement === input) input.setSelectionRange(pos, pos);
    if (onTyped) onTyped();
  });
}

export const field = (id, label, input, hint, wide) => el("div", { class: `field${wide ? " wide" : ""}` }, el("label", { for: id, text: label }), input, hint);
export const textInput = (id, value, placeholder = "", mode = "decimal") =>
  el("input", { id, type: "text", inputmode: mode, autocomplete: "off", value: value || "", placeholder });

export function moneyField(id, label, v, dec, ph) {
  const input = textInput(id, v == null ? "" : toField(v, dec), ph);
  bindMoney(input, dec);
  return [input, field(id, label, input)];
}
