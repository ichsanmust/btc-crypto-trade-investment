// Cycle page: position card, calculator, signal history and cycle details.
import { $, fmtPrice, view } from "/static/cycle-base.js";
import { activeZones, liveR, sizeOf, stopTouched } from "/static/cycle-math.js";
import { scheduleOverlay } from "/static/cycle-overlay.js";
import { prefs, setSizing } from "/static/cycle-prefs.js";
import { DAY, el, fmtDay as fmtDate, fmtNum, fmtSigned } from "/static/shell.js";
import { tile } from "/static/ui.js";

const openSignals = () => ((view.st && view.st.signals) || []).filter((s) => s.open);
const touched = (s) => stopTouched(s, view.day);
const zoneNames = (zones) => zones.map((z) => z.kind).join(" dan ");

// ---- calculator: built once, so typing in it survives every refresh of the numbers -----------------------
const calc = { box: null, blocks: null, aside: null, note: null, inputs: {}, open: null, forWhat: "" };   // open: null = only while a signal runs

function sizingInput(key, step, label) {
  const input = el("input", { type: "number", class: "cyc-num", inputmode: "decimal", min: "0", step, value: String(prefs.sizing[key]) });
  input.addEventListener("change", async () => {
    const v = Number(input.value);
    if (!(v > 0) || (key !== "balance" && v > 100)) { input.value = String(prefs.sizing[key]); return; }
    const saving = setSizing(key, v);
    renderCalc();
    scheduleOverlay();
    calc.note.hidden = await saving;
  });
  calc.inputs[key] = input;
  return el("label", { class: "cyc-field" }, label, input);
}

function buildCalc() {
  calc.blocks = el("div");
  calc.aside = el("span", { class: "aside", text: "terbuka saat ada sinyal" });
  calc.note = el("p", { class: "note warn", role: "alert", hidden: true, text: "Belum tersimpan di server. Angka ini baru berlaku di perangkat ini." });
  calc.box = el("details", { class: "fold cyc-signal" },
    el("summary", { class: "section-head" }, el("h2", { text: "Kalkulator posisi" }), calc.aside),
    el("div", { class: "sec-body" }, calc.blocks,
      el("div", { class: "cyc-calc" }, sizingInput("balance", "10", "Saldo (USDT)"), sizingInput("long", "0.5", "Risiko long (%)"),
        sizingInput("short", "0.5", "Risiko short (%)")),
      calc.note,
      el("p", { class: "note", text: "Isi saldo terbaru setiap ada sinyal baru. Dipakai di semua perangkat dan alert Telegram. Contoh hitungan, bukan saran." })));
  calc.box.firstChild.addEventListener("click", () => { calc.open = !calc.box.open; });
  $("calc").replaceChildren(calc.box);
}

function calcBlock(s) {
  const { sizing } = prefs, z = sizeOf(s, sizing), share = (v, d) => `${fmtNum(v / sizing.balance * 100, d)}% saldo`;
  return el("div", { class: "cyc-pos" },
    el("div", { class: "cyc-pos-head" },
      el("span", { class: `badge ${s.side === "long" ? "up" : "down"}`, text: `${s.side.toUpperCase()} sejak ${fmtDate(s.entry_ts)}` }),
      el("span", {}, "Entry ", el("b", { text: fmtPrice(s.entry) })),
      el("span", {}, "Stop ", el("b", { text: fmtPrice(s.sl) }), ` (${fmtNum(Math.abs(s.entry - s.sl) / s.entry * 100, 1)}%)`)),
    el("div", { class: "cyc-cells tiles small" },
      tile("Ukuran posisi", `${fmtNum(z.pos, 0)} USDT`, z.capped ? "dibatasi leverage maks" : share(z.pos, 0)),
      tile("Leverage maks", `${z.lev}x`, "likuidasi di luar stop"),
      tile("Margin isolated", `${fmtNum(z.margin, 0)} USDT`, share(z.margin, 1)),
      tile("Rugi kalau kena stop", `−${fmtNum(z.loss, 0)} USDT`, share(z.loss, 1), "down")));
}

export function renderCalc() {
  if (!calc.box) buildCalc();
  const open = openSignals().filter((s) => !touched(s));
  calc.blocks.replaceChildren(...(open.length ? open.map(calcBlock)
    : [el("div", { class: "note", text: "Tidak ada sinyal berjalan. Ukuran dihitung saat sinyal berikutnya muncul." })]));
  for (const [k, input] of Object.entries(calc.inputs)) if (document.activeElement !== input) input.value = String(prefs.sizing[k]);
  const running = open.map((s) => `${s.side}${s.entry_ts}`).join();
  if (running !== calc.forWhat) { calc.forWhat = running; calc.open = null; }   // a new signal opens it again
  calc.box.open = calc.open ?? open.length > 0;
  calc.aside.hidden = open.length > 0;
}

// ---- card ------------------------------------------------------------------------------------------------
function shortWin(win) {
  return win ? `${fmtDate(win.start, false)} – ${fmtDate(win.end)}` : "—";
}

const openText = (open) => open.map((s) => `${s.side.toUpperCase()} ${fmtSigned(liveR(s, view.price, view.day))}R`).join(", ");

/** Latest live price (null = none) and today's daily candle. Only the R text changes, unless a stop was just touched. */
export function setPrice(price, day) {
  const open = openSignals(), before = open.map(touched).join();
  view.price = price;
  view.day = day;
  if (open.map(touched).join() !== before) { renderCard(); return; }
  const node = $("card").querySelector(".sig-now .tile-main");
  if (node && open.length) node.textContent = openText(open);
  scheduleOverlay();
}

function signalLead(open) {
  if (!open.length) return ["Tidak ada sinyal berjalan."];
  const name = (s) => el("span", { class: s.side === "long" ? "up" : "down", text: s.side.toUpperCase() });
  return open.flatMap((s, i) => [i ? " " : "", "Sinyal ", name(s), touched(s) ? " kena stop hari ini." : " berjalan."]);
}

function signalTile(open, zones) {
  const warn = zones.length ? el("span", { class: "warn", text: `zona waspada (${zoneNames(zones)})` }) : null;
  if (!open.length) return tile("Sinyal", "tidak ada", warn || "menunggu DCL terkonfirmasi");
  const s = open[0];
  const node = tile("Sinyal", openText(open), [`muncul ${fmtDate(s.entry_ts)}`,
    touched(s) ? el("span", { class: "down", text: `stop ${fmtPrice(s.sl)} tersentuh hari ini` })
      : s.side === "long" ? `keluar ${fmtDate(s.plan_exit_ts)} atau stop` : "keluar saat DCL berikutnya atau stop", warn],
  s.side === "long" && !touched(s) ? "up" : "down");
  node.classList.add("sig-now");
  return node;
}

function ruleStats(ss, lastDay) {
  const one = (k) => (ss && ss[k] && ss[k].n ? `${k} ${ss[k].n} sinyal, win ${ss[k].win_pct}%, PF ${ss[k].pf == null ? "—" : fmtNum(ss[k].pf, 2)}` : `${k} belum ada sinyal selesai`);
  return `Riwayat 2017 sampai ${fmtDate(lastDay)} (fee 0.1%): ${one("long")}; ${one("short")}. Untung long datang dari sedikit tren besar; sebagian besar long kena stop.`;
}

export function renderCard() {
  const st = view.st;
  const card = $("card");
  const data = st.data || {};
  for (const id of ["side", "detail"]) $(id).hidden = !st.ready;
  const lastDay = data.last && data.last["1d"];
  $("data-note").textContent = "BTCUSDT spot Binance" + (lastDay ? `, data sampai ${fmtDate(lastDay)}` : "");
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
  const open = openSignals(), R = st.rules;
  const zones = activeZones(st.zones, Date.now() / 1000);

  const { phase } = n;
  const part = (text, cls = "") => el("span", { class: cls, text });
  const lead = el("p", { class: "cyc-lead" },
    el("b", {}, ...signalLead(open)),
    " ", phase ? part(`Fase ${phase}`, phase === "bear" ? "down" : "up") : part("Fase belum diketahui", "warn"),
    `, hari ke-${n.dcl_day} sejak DCL`, n.failed ? part(" (DCL gagal)", "down") : null, ", ",
    zones.length ? part(`zona waspada (${zoneNames(zones)})`, "warn") : "bukan zona waspada", ".");
  const tiles = el("div", { class: "tiles" },
    tile("Fase 4-year", phase ? phase : "belum diketahui", [`bulan ke-${n.four_year_month}`, `4-year low ${shortWin(st.windows.four_year)}`],
      phase === "bear" ? "down" : phase === "bull" ? "up" : "warn"),
    tile("DCL", n.failed ? `hari ke-${n.dcl_day}, gagal` : `hari ke-${n.dcl_day}`,
      [`low ${fmtPrice(lastDcl.low)}`, `berikutnya ${shortWin(st.windows.dcl)}`], n.failed ? "down" : ""),
    tile("WCL", lastWcl ? `minggu ke-${n.wcl_week}` : "—",
      lastWcl ? [`berikutnya ${shortWin(st.windows.wcl)}`, lastWcl.failed ? "terakhir gagal" : null] : "belum ada WCL terkonfirmasi"),
    signalTile(open, zones));

  const y4 = st.windows.four_year, nowTs = Date.now() / 1000, y4c = st.four_year_candidate;
  const remind = nowTs < y4.start ? null : el("p", { class: "cyc-remind" },
    nowTs < y4.end ? `Jendela 4-year low berjalan sampai ${fmtDate(y4.end)} (${Math.ceil((y4.end - nowTs) / DAY)} hari lagi). ` : `Jendela 4-year low sudah berakhir ${fmtDate(y4.end)}. `,
    y4c ? `Low terendah sejauh ini ${fmtPrice(y4c.low)} (${fmtDate(y4c.ts)}), masih bisa berubah. ` : "",
    el("a", { href: "/settings#four-year", text: "Masukkan di Setting" }), " kalau sudah jelas.");

  const ss = st.signal_stats;
  const kv = (k, ...v) => [el("dt", { text: k }), el("dd", {}, ...v)];
  const badge = (text, cls) => el("span", { class: `badge ${cls}`, text });
  const winBits = (win, unit) => win
    ? [`${fmtDate(win.start, false)} – ${fmtDate(win.end)}`, el("span", { class: "muted", text: unit }),
       win.late_days > 0 ? badge(`terlambat ${win.late_days} hari`, "late") : null]
    : ["—"];
  const dcard = (title, status, ...rows) => el("div", { class: "cyc-dcard" },
    el("div", { class: "cyc-dcard-head" }, el("span", { text: title }), status), el("dl", {}, ...rows.flat()));
  const c4 = st.cycles && st.cycles[st.cycles.length - 1];
  const cycleCards = el("div", { class: "cyc-dgrid" },
    dcard("DCL", n.failed ? badge("gagal", "down") : badge("aman", "up"),
      kv("Terakhir", `${fmtDate(lastDcl.low_ts)}, low ${fmtPrice(lastDcl.low)}`),
      kv("Sekarang", `hari ke-${n.dcl_day}`, n.translation_so_far ? el("span", { class: "muted", text: `translation ${n.translation_so_far}` }) : null),
      kv("Berikutnya", ...winBits(st.windows.dcl, `${R.dcl_days.join("–")} hari`))),
    dcard("WCL", lastWcl ? (lastWcl.failed ? badge("gagal", "down") : badge("aman", "up")) : null,
      ...(lastWcl ? [kv("Terakhir", `${fmtDate(lastWcl.low_ts)}, low ${fmtPrice(lastWcl.low)}`), kv("Sekarang", `minggu ke-${n.wcl_week}`),
        kv("Berikutnya", ...winBits(st.windows.wcl, `${R.wcl_weeks.join("–")} minggu`))] : [kv("Status", "belum ada WCL terkonfirmasi")]),
      cand ? kv("Kandidat", `${fmtDate(cand.low_ts)}, low ${fmtPrice(cand.low)}`, el("span", { class: "muted", text: "belum terkonfirmasi" })) : []),
    dcard("4-year", phase ? badge(phase, phase === "bear" ? "down" : "up") : badge("fase belum diketahui", "late"),
      kv("Low terakhir", `${fmtDate(f.ts)}, low ${fmtPrice(f.low)}`),
      kv("Sekarang", `bulan ke-${n.four_year_month}`, el("span", { class: "muted", text: "teori 3 tahun naik + 1 tahun turun" })),
      kv("Low berikutnya", ...winBits(st.windows.four_year, `${R.four_year_months.join(" ± ")} bulan`)),
      c4 && c4.top_ts ? kv("Top sejauh ini", `${fmtDate(c4.top_ts)}, ${fmtPrice(c4.top)}`) : [],
      phase ? [] : kv("Catatan", el("span", { class: "warn", text: "4-year low baru belum dimasukkan di Setting; sinyal short mati sampai diisi" }))));
  const statCard = (k) => {
    const x = ss && ss[k];
    const cls = k === "long" ? "up" : "down";
    if (!x || !x.n) return el("div", { class: "cyc-stat" }, el("span", { class: `cyc-stat-side ${cls}`, text: k.toUpperCase() }), el("span", { class: "muted", text: "belum ada sinyal" }));
    const cell = (v, l) => el("div", {}, el("b", { text: v }), el("span", { text: l }));
    return el("div", { class: "cyc-stat" }, el("span", { class: `cyc-stat-side ${cls}`, text: k.toUpperCase() }),
      cell(String(x.n), "sinyal"), cell(`${x.win_pct}%`, "win"),
        cell(`${fmtSigned(x.avg_r)}R`, "rata-rata"), cell(x.pf == null ? "—" : fmtNum(x.pf, 2), "PF"));
  };
  card.replaceChildren(lead, tiles, ...[remind,
    data.error ? el("p", { class: "cycle-err", text: `Gagal mengambil data terbaru dari Binance (${data.error}); yang tampil data tersimpan terakhir.` }) : null,
    view.stateError ? el("p", { class: "cycle-err", role: "alert", text: `Gagal memperbarui data siklus (${view.stateError}). Dicoba lagi otomatis.` }) : null].filter(Boolean));
  scheduleOverlay();
  renderCalc();
  $("rule-stats").textContent = ruleStats(ss, lastDay);
  $("stats").replaceChildren(statCard("long"), statCard("short"));
  $("detail-body").replaceChildren(cycleCards);
}
