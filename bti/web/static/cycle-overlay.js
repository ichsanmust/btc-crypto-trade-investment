// Cycle page: everything drawn over the chart (windows, signals, warning zones, phases) and its tooltip.
import { fitLayer, placeTip } from "/static/chart-base.js";
import { $, barTime, chart, fmtPrice, rNow, series, shownBars, STEP, touched, view, xOf, yOf } from "/static/cycle-base.js";
import { sizeOf } from "/static/cycle-math.js";
import { prefs } from "/static/cycle-prefs.js";
import { DAY, el, fmtDay as fmtDate, fmtNum, fmtSigned, WIB } from "/static/shell.js";

let raf = 0;
export function scheduleOverlay() {
  if (!raf) raf = requestAnimationFrame(drawOverlay);
}

function drawOverlay() {
  raf = 0;
  const host = $("overlay");
  fitLayer(chart, host);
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
  const on = { dcl: prefs.layers.wdcl, wcl: prefs.layers.wwcl, dcl60: prefs.layers.dcl60, four_year: prefs.layers.y4, top: prefs.layers.phase };
  if (prefs.layers.zone) drawZones(host, st, w);
  if (prefs.layers.long || prefs.layers.short) drawSignals(host, st, w);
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
    const late = win.late_days > 0 ? `, terlambat ${win.late_days} hari` : "";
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
  const R = st.rules;
  const guesses = [["dcl", "DCL", `${R.dcl_days.join("–")} hari dari DCL terakhir`, 0], ["wcl", "WCL", `${R.wcl_weeks.join("–")} minggu dari WCL terakhir`, 1],
    ["four_year", "4Y", `${R.four_year_months.join(" ± ")} bulan dari 4-year low terakhir`, 2], ["top", "TOP", "3 tahun ± 3 bulan dari 4-year low terakhir", 2],
    ["dcl60", "DCL60", `${R.dcl60.join(" ± ")} hari dari DCL 60 hari terakhir`, 3]];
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
    if (k === "top" && cyc && cyc.top_ts) lines.push(`top sejauh ini: ${fmtDate(cyc.top_ts)}, ${fmtPrice(cyc.top)}`);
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
      el("span", { class: "tag", text: `4Y low ${f.date.slice(0, 4)}, ${fmtPrice(f.low)}` })));
  }
}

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
    el("div", { class: "tip-body" }, lines.map((t) => el("span", { class: "line", text: t }))));
  tip.hidden = false;
  placeTip(tip, $("chart"), x, y);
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
  if (w) lines.push(w.gap_weeks != null ? `WCL ${fmtNum(w.gap_weeks, 1)} minggu dari WCL sebelumnya` : "WCL pertama di data");
  if (w && !w.confirmed) lines.push("WCL masih kandidat");
  if (w && w.failed) lines.push("WCL gagal: close mingguan di bawah low WCL sebelum WCL berikutnya");
  if (s) lines.push(`DCL 60 hari: ${sLines.join(", ")}`);
  showTip(w ? "DCL + WCL" : "DCL", fmtDate(d.low_ts), lines, p.point.x, p.point.y);
});

// ---- swing signals (spec 2026-12-19-cycle-sinyal): boxes, warning zones -------------------
function sizeText(s) {
  const { sizing } = prefs, z = sizeOf(s, sizing), pct = sizing[s.side];
  return `ukuran (saldo ${fmtNum(sizing.balance, 0)} USDT, risiko ${fmtNum(pct, 1)}%): posisi ${fmtNum(z.pos, 0)} USDT, ` +
    `leverage maks ${z.lev}x, margin isolated ${fmtNum(z.margin, 0)} USDT, rugi di stop ${fmtNum(z.loss, 0)} USDT` +
    (z.capped ? " (dibatasi leverage maks)" : "");
}

function signalTip(s) {
  const long = s.side === "long";
  const dist = Math.abs(s.entry - s.sl) / s.entry * 100;
  const lines = [`entry ${fmtPrice(s.entry)}`, `stop ${fmtPrice(s.sl)} (${fmtNum(dist, 1)}% dari entry)`];
  if (s.open) {
    const r = rNow(s);
    if (touched(s)) lines.push(`stop tersentuh hari ini: selesai ${fmtSigned(r)}R, tercatat setelah candle harian tutup`);
    else lines.push(`masih berjalan, ${view.price == null ? "di close harian terakhir" : `sekarang (${fmtPrice(view.price)})`} ${fmtSigned(r)}R`);
  } else {
    const pct = (s.exit / s.entry - 1) * 100 * (long ? 1 : -1);
    lines.push(`keluar ${fmtDate(s.exit_ts)} (${s.reason}) di ${fmtPrice(s.exit)}`,
      `hasil ${fmtSigned(s.r)}R (${fmtSigned(pct, 1)}%)`);
  }
  lines.push(long ? `keluar: close hari ke-${view.st.rules.exit_day} siklus${s.open ? ` (${fmtDate(s.plan_exit_ts)})` : ""} atau stop` : "keluar: saat DCL berikutnya terkonfirmasi atau stop");
  lines.push(`leverage maks ${s.max_lev}x: likuidasi isolated sekitar ${fmtPrice(s.liq)}, masih di luar stop (maintenance margin 0.5%, perkiraan)`);
  lines.push(sizeText(s));
  lines.push("info, bukan saran investasi");
  return lines;
}

function drawSignals(host, st, w) {
  const h = host.clientHeight;
  const last = view.bars[view.bars.length - 1].time;
  for (const s of st.signals || []) {
    if (!prefs.layers[s.side]) continue;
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
    if (s.open && s.side === "long" && !touched(s)) drawPlan(host, s, right, w, ye, ys, yb);
    drawSignalDot(host, s, x1, w, h);
  }
}

// Ring at the entry candle and price, same look as the Spot page; details on hover, focus or click.
function drawSignalDot(host, s, x, w, h) {
  const y = series.priceToCoordinate(s.entry);
  if (barTime(s.entry_ts, view.tf) < view.bars[0].time || x < 0 || x > w || y == null || y < 0 || y > h) return;
  const key = `${s.side}:${s.entry_ts}`;
  const stopped = touched(s);
  const title = `${s.side.toUpperCase()} swing${stopped ? " (kena stop hari ini)" : s.open ? " (berjalan)" : ""}`;
  const lines = signalTip(s);
  const node = el("button", { type: "button", "data-sig": key,
    class: `chart-dot ${stopped ? "dot-exit-down" : s.open ? "dot-entry" : s.r > 0 ? "dot-exit-up" : "dot-exit-down"}`,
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
  const x2 = xOf(s.plan_exit_ts + DAY);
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
      style: `left:${left}px;width:${right - left}px` }));
  }
}


// ---- 4-year phases: ~3 years bull (low ke top), ~1 year bear (top ke low berikutnya) ----------------
const MONTH = 30.44 * DAY;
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
      seg("bull", c.low_ts, last + STEP[view.tf], `Bull berjalan ${m} bln, top sejauh ini ${fmtPrice(c.top)}`,
        [`sejak 4-year low ${fmtPrice(c.low)}`, `top sejauh ini ${fmtDate(c.top_ts)}, ${fmtPrice(c.top)}`, "teori: ± 3 tahun naik"],
        `Bull ${m} bln`);
      continue;
    }
    const bullM = Math.round((c.top_ts - c.low_ts) / MONTH);
    seg("bull", c.low_ts, c.top_ts, `Bull ${bullM} bln, ×${fmtNum(c.top / c.low, 1)}`,
      [`dari 4-year low ${fmtPrice(c.low)} ke top ${fmtPrice(c.top)}`, "teori: ± 3 tahun naik", c.final ? "top final" : "top sejauh ini, bisa berubah"],
      `Bull ${bullM} bln`);
    const next = st.cycles.find((x) => x.low_ts === c.end_ts);
    if (next) {
      const bearM = Math.round((c.end_ts - c.top_ts) / MONTH);
      seg("bear", c.top_ts, c.end_ts, `Bear ${bearM} bln, −${fmtNum((1 - next.low / c.top) * 100, 0)}%`,
        [`dari top ${fmtPrice(c.top)} ke 4-year low ${fmtPrice(next.low)}`, "teori: ± 1 tahun turun"], `Bear ${bearM} bln`);
      continue;
    }
    // last cycle: the bear runs from the top up to today, then the estimate runs to the end of the
    // 4-year window (the next 4-year low is expected inside it)
    if (last <= c.top_ts) continue;
    const runM = Math.round((last - c.top_ts) / MONTH);
    const down = fmtNum((1 - nowBar.close / c.top) * 100, 0);
    seg("bear", c.top_ts, last + STEP[view.tf], `Bear berjalan ${runM} bln, −${down}%`,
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
      el("span", { class: "tag", text: `Top ${fmtDate(c.top_ts).slice(-4)}, ${fmtPrice(c.top)}${c.final ? "" : " (sejauh ini)"}` })));
  }
}

new ResizeObserver(scheduleOverlay).observe($("chart"));
// Dragging the price scale has no event of its own: follow the pointer, as BTC AI Bot does.
for (const type of ["pointermove", "pointerup", "wheel", "touchmove", "dblclick"]) {
  $("chart").addEventListener(type, (ev) => { if (type !== "pointermove" || ev.buttons) scheduleOverlay(); }, { passive: true, capture: true });
}
