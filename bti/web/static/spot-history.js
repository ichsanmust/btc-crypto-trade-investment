// Spot page: transaction history with its filter, pages, and the CSV export.
import { rowMenu } from "/static/menu.js";
import { api, busy, el, fmtDT } from "/static/shell.js";
import { $, btc, KEY, pairText, pct, rp, rpSigned, sideBadge, sign, st, th } from "/static/spot-base.js";
import { openDelete, openForm } from "/static/spot-form.js";
import { keepFocus } from "/static/ui.js";

const hist = { rows: [], ok: false, side: "", page: 1, all: false, asked: 0 };   // all: phone, the whole page instead of five rows

export async function loadTxs(showLoading) {
  const id = ++hist.asked;
  if (showLoading || !hist.ok) {
    hist.ok = false;
    $("table").replaceChildren(el("div", { class: "table-loading", role: "status" }, el("span", { class: "spinner", "aria-hidden": "true" }), "Memuat riwayat…"));
    $("pager").replaceChildren();
  }
  try {
    const rows = await api(`/api/spot/transactions${hist.side ? `?side=${hist.side}` : ""}`);
    if (id !== hist.asked) return;   // another filter was picked meanwhile
    hist.rows = rows;
    hist.ok = true;
    renderTable();
  } catch (e) {
    if (id !== hist.asked) return;
    hist.ok = false;
    $("table").replaceChildren(el("div", { class: "empty down", text: `Gagal memuat riwayat: ${e.message || e}` }));
  }
}

function whenCell(ts) {
  // "19 Des 2026" over "08:51": two short lines keep the table inside the card
  const s = fmtDT(ts), cut = s.lastIndexOf(" ");
  return [el("span", { class: "num", text: s.slice(0, cut) }), el("span", { class: "sub num", text: s.slice(cut + 1) })];
}

function dayCell(tx) {
  const d = st.cycle && st.cycle.ready && tx.side === "BUY" ? st.cycle.tx[tx.id] : null;
  return d ? el("span", { class: `sub nw ${d.zone ? "spot-warn" : ""}`, text: `siklus hari ke-${d.day}${d.zone ? ", waspada" : ""}` }) : null;
}

function pairCell(tx) {
  if (tx.side !== "SELL") return [];
  if (!tx.pair) return [el("span", { class: "sub", text: "belum dipasangkan" })];
  return [el("span", { class: `num spot-pnl ${sign(tx.pair.profit_idr)}`, text: rpSigned(tx.pair.profit_idr) }),
    el("span", { class: "sub", text: `${pct(tx.pair.profit_pct)}, ${pairText(tx.pair)}` })];
}

export function renderTable() {
  if (!hist.ok) return;   // keep the spinner or the error
  const { rows } = hist, pages = Math.max(1, Math.ceil(rows.length / st.per));
  hist.page = Math.min(hist.page, pages);
  if (!rows.length) {
    $("table").replaceChildren(el("div", { class: "empty",
      text: hist.side ? `Belum ada transaksi ${hist.side}.` : "Belum ada transaksi. Klik “Catat transaksi” untuk mulai mencatat beli atau jual BTC di Indodax." }));
    $("pager").replaceChildren();
    return;
  }
  const slice = rows.slice((hist.page - 1) * st.per, hist.page * st.per);
  const body = slice.map((tx) => el("tr", {},
    el("td", { class: "c-when" }, ...whenCell(tx.executed_ts), dayCell(tx)),
    el("td", { class: "c-side" }, sideBadge(tx.side), el("span", { class: "sub num id", text: `#${tx.id}` })),
    el("td", { class: "r num c-price" }, rp(tx.price_idr), el("span", { class: "sub", text: `${btc(tx.quantity)} BTC` })),
    el("td", { class: "r num c-total" }, rp(tx.total_idr), el("span", { class: "sub", text: `fee ${rp(tx.fee_idr)}` })),
    el("td", { class: "r c-pair" }, ...pairCell(tx)),
    el("td", { class: "spot-notes", text: tx.notes || "" }),
    el("td", { class: "r spot-act" }, rowMenu(`tx${tx.id}`, `Aksi transaksi ${tx.id}`,
      [["Edit", (b) => openForm(tx, b)], ["Hapus", (b) => openDelete(tx, b), "danger"]]))));
  const cut = !hist.all && slice.length > 5;
  const more = cut ? el("button", { type: "button", class: "pill phone-all", text: `Tampilkan ${slice.length - 5} lagi`,
    onclick: () => { hist.all = true; renderTable(); } }) : null;
  keepFocus($("table"), () => $("table").replaceChildren(el("table", { class: `spot-table t-tx${cut ? "" : " all"}` },
    el("thead", {}, el("tr", {}, th("Waktu (WIB)"), th("Jenis"), th("Harga dan jumlah", 1), th("Nominal", 1), th("Profit pasangan", 1), th("Catatan"), th("", 1))),
    el("tbody", {}, body)), ...(more ? [more] : [])));
  const go = (p) => { hist.page = p; renderTable(); };
  $("pager").classList.toggle("later", cut);
  keepFocus($("pager"), () => $("pager").replaceChildren(
    el("span", { class: "note", text: `${rows.length} transaksi, halaman ${hist.page} dari ${pages}` }),
    el("span", { class: "actions" },
      el("button", { type: "button", class: "pill", "data-key": "prev", text: "Sebelumnya", disabled: hist.page <= 1, onclick: () => go(hist.page - 1) }),
      el("button", { type: "button", class: "pill", "data-key": "next", text: "Berikutnya", disabled: hist.page >= pages, onclick: () => go(hist.page + 1) }))));
}

function markSide() {
  for (const b of $("side").querySelectorAll("button")) {
    b.classList.toggle("on", b.dataset.side === hist.side);
    b.setAttribute("aria-pressed", String(b.dataset.side === hist.side));
  }
}
$("side").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-side]");
  if (!b || b.dataset.side === hist.side) return;
  hist.side = b.dataset.side;
  hist.page = 1;
  markSide();
  loadTxs(true);
});
markSide();
$("per").value = String(st.per);
$("per").addEventListener("change", () => {
  st.per = Number($("per").value);
  localStorage.setItem(KEY.per, String(st.per));
  hist.page = 1;
  renderTable();
});

$("export").addEventListener("click", async (ev) => {
  // Fetch the file ourselves so the button can show a spinner until it is ready.
  ev.preventDefault();
  const a = ev.currentTarget, msg = $("export-msg");
  msg.textContent = "";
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
      msg.textContent = `Export CSV gagal: ${e.message || e}. Coba lagi.`;
    }
  });
});
