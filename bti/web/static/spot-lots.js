// Spot page: BUYs that still hold BTC, and their sell targets.
import { closeModal, openModal } from "/static/modal.js";
import { api, busy, el, fmtDT, fmtNum } from "/static/shell.js";
import { $, bindMoney, btc, field, page, pct, rp, rpSigned, setTag, sign, st, textInput, th } from "/static/spot-base.js";
import { num, toField } from "/static/spot-math.js";
import { keepFocus } from "/static/ui.js";

let all = false;   // phone: every BUY instead of the first five

function targetCell(x) {
  if (x.target_idr == null) return [el("span", { class: "sub", text: "belum diisi" })];
  const state = x.target_reached ? "tersentuh sekarang" : x.target_hit_ts ? `alert terkirim ${fmtDT(x.target_hit_ts)}`
    : st.lots.live_idr ? `${pct((x.target_idr / st.lots.live_idr - 1) * 100)} dari harga live` : "";
  return [el("span", { class: "num", text: rp(x.target_idr) }),
    el("span", { class: `sub ${x.target_reached ? "spot-hit" : ""}`, text: `${rpSigned(x.target_pnl_idr)} (${pct(x.target_pnl_pct)})` }),
    el("span", { class: `sub ${x.target_reached ? "spot-hit" : ""}`, text: state })];
}

export const targetsHit = () => (st.lots ? st.lots.lots.filter((x) => x.target_reached).length : 0);

export function renderLots() {
  const d = st.lots, hit = targetsHit();
  setTag("tag-lots", d.lots.length ? String(d.lots.length) : "", hit ? `BUY, ${hit} target tersentuh` : "BUY", hit ? "hit" : "");
  $("lots-foot").textContent = d.lots.length
    ? `Impas dan hasil sudah dikurangi fee beli dan fee jual ${fmtNum(d.sell_fee_pct, 2)}%. Alert target dinyalakan di Setting.`
      + (d.unpaired_sells ? ` ${d.unpaired_sells} SELL belum dipasangkan penuh, jadi sisa BTC di sini lebih besar dari yang sebenarnya.` : "")
    : "";
  if (!d.lots.length) { $("lots").replaceChildren(el("div", { class: "empty", text: "Tidak ada BUY yang masih memegang BTC." })); return; }
  const table = el("table", { class: `spot-table t-lots${all ? " all" : ""}` },
    el("thead", {}, el("tr", {}, th("BUY"), th("Harga beli", 1), th("Sisa BTC", 1), th("Hasil kalau dijual", 1), th("Target", 1), th("", 1))),
    el("tbody", {}, d.lots.map((x) => el("tr", { class: x.target_reached ? "hit" : null },
      el("td", { class: "c-buy" }, el("b", { class: "num", text: `#${x.id}` }), el("span", { class: "sub nw", text: fmtDT(x.executed_ts) })),
      el("td", { class: "r num c-price", "data-label": "Harga beli" }, rp(x.price_idr), el("span", { class: "sub", text: `impas ${rp(x.breakeven_idr)}` })),
      el("td", { class: "r num c-left", "data-label": "Sisa BTC", text: btc(x.left) }),
      el("td", { class: "r c-pnl" }, el("span", { class: `num spot-pnl ${sign(x.pnl_idr)}`, text: rpSigned(x.pnl_idr) }),
        el("span", { class: "sub", text: pct(x.pnl_pct) })),
      el("td", { class: "r c-target", "data-label": "Target" }, ...targetCell(x)),
      el("td", { class: "r spot-act" }, el("button", { type: "button", class: "pill", "data-key": `lot${x.id}`, text: x.target_idr == null ? "Isi target" : "Ubah",
        "aria-label": `Target BUY ${x.id}`, onclick: (e) => openTarget(x, e.currentTarget) }))))));
  // HP: lima BUY teratas dan yang targetnya tersentuh; sisanya lewat tombol (disembunyikan app.css)
  const more = d.lots.some((x, k) => k > 4 && !x.target_reached) && !all
    ? el("button", { type: "button", class: "pill phone-all", text: `Tampilkan semua ${d.lots.length} BUY`, onclick: () => { all = true; renderLots(); } }) : null;
  keepFocus($("lots"), () => $("lots").replaceChildren(table, ...(more ? [more] : [])));
}

function openTarget(x, opener) {
  const price = textInput("g-price", x.target_idr == null ? "" : toField(x.target_idr, 4), "Rp per 1 BTC");
  const pc = textInput("g-pct", "", "mis. 5");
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
      page.refresh();
    } catch (e) { err.textContent = e.message || String(e); }
  });
  const clear = x.target_idr == null ? null : el("button", { type: "button", class: "btn", text: "Hapus target", onclick: (ev) => send(ev.currentTarget, "Menghapus…", {}) });
  const form = el("form", { class: "sec-body spot-form", novalidate: true },
    el("div", { class: "form-grid" }, field("g-price", "Harga target (Rp)", price), field("g-pct", "atau untung bersih (%)", pc)),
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
