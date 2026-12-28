// Spot page: the form that records or edits a transaction, and the delete confirmation.
import { closeModal, openModal } from "/static/modal.js";
import { api, busy, el, fmtDT, fmtWib } from "/static/shell.js";
import { bindMoney, btc, field, nowTs, page, rp, SAT, sideBadge, st, textInput, wibInput } from "/static/spot-base.js";
import { cycleText } from "/static/spot-chart.js";
import { num, toField } from "/static/spot-math.js";
import { askAgain } from "/static/ui.js";

export function openForm(tx, opener) {
  const edit = !!tx;
  const f = {};
  f.side = el("select", { id: "f-side" }, el("option", { value: "BUY", text: "BUY (beli)" }), el("option", { value: "SELL", text: "SELL (jual)" }));
  f.side.value = tx ? tx.side : "BUY";
  f.time = el("input", { id: "f-time", type: "datetime-local", required: true, min: "2010-01-01T00:00",
    max: wibInput(nowTs()), value: wibInput(tx ? tx.executed_ts : nowTs()) });
  f.price = textInput("f-price", tx ? toField(tx.price_idr, 4) : "", "Rp per 1 BTC");
  f.total = textInput("f-total", tx ? toField(tx.total_idr, 2) : "", "mis. 1,000,000");
  f.qty = textInput("f-qty", tx ? toField(tx.quantity, 10) : "", "mis. 0.00055");
  f.fee = textInput("f-fee", tx ? toField(tx.fee_idr, 2) || "0" : "0");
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
        el("span", { class: "num" }, el("b", { text: `#${b.id} ${rp(b.price_idr)}` }),
          el("span", { class: "sub", text: `${fmtDT(b.executed_ts)}, sisa ${btc(free(b))} BTC` })));
    }) : [el("span", { class: "sub", text: "Tidak ada BUY yang masih tersisa sebelum waktu ini." })]));
    pairNote();
  };
  const syncPairs = async () => {
    pairBox.hidden = f.side.value !== "SELL";
    if (pairBox.hidden) return;
    if (buys) { renderPairs(); return; }
    pairList.replaceChildren(el("span", { class: "sub", text: "Memuat daftar BUY…" }));
    try {
      buys = await api("/api/spot/transactions?side=BUY");
      renderPairs();
    } catch (e) {
      pairList.replaceChildren(el("span", { class: "sub", text: `Gagal memuat daftar BUY: ${e.message || e}` }));
    }
  };
  // BUY only: the plan level it fills. Optional, nothing is picked for the user.
  const levels = (st.plan && st.plan.levels) || [];
  f.level = el("select", { id: "f-level" }, el("option", { value: "0", text: "Tidak memakai level" }),
    ...levels.map((x) => el("option", { value: x.id, text: `${rp(x.price_idr)}, ${rp(x.amount_idr)}${x.filled ? ", terisi" : x.buys.length ? `, sisa ${rp(x.rest_idr)}` : ""}` })));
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
      cycleLine.textContent = c.ready ? `Siklus saat itu: ${cycleText(c).join(", ")}. Info saja.` : "";
      cycleLine.classList.toggle("spot-warn", !!(c.ready && c.zone.length));
    } catch { if (id === cycleReq) cycleLine.textContent = ""; }
  };
  f.side.addEventListener("change", syncCycle);
  f.time.addEventListener("change", syncCycle);
  f.side.addEventListener("change", syncPairs);
  f.time.addEventListener("change", () => { if (buys) renderPairs(); });
  for (const i of [f.price, f.total, f.qty, f.fee]) i.addEventListener("input", pairNote);

  const liveNote = el("span", { class: "hint", "aria-live": "polite" });
  const live = el("button", { type: "button", class: "linkbtn spot-live", text: "Pakai harga live", onclick: (ev) => busy(ev.currentTarget, "Mengambil…", async () => {
    // asked now: the price shown on the page stands still while this form is open
    try {
      const p = await api("/api/spot/price");
      if (!p.btc_idr) throw new Error("Indodax belum menjawab");
      f.price.value = toField(p.btc_idr, 4);
      f.price.dispatchEvent(new Event("input", { bubbles: true }));
      liveNote.textContent = `harga ${fmtWib(p.at, false, true)} WIB`;
    } catch (e) { liveNote.textContent = `Gagal: ${e.message || e}`; }
  }) });
  const more = el("details", { class: "more spot-more" }, el("summary", { text: "Exchange dan catatan" }),
    el("div", { class: "form-grid" }, field("f-exchange", "Exchange", f.exchange), field("f-notes", "Catatan", f.notes)));
  more.open = !!tx && (!!tx.notes || tx.exchange !== "INDODAX");
  let allowSame = false;   // the owner confirmed that the same transaction happened twice
  const save = el("button", { type: "submit", class: "btn primary", text: edit ? "Simpan perubahan" : "Simpan" });
  const form = el("form", { class: "sec-body spot-form", novalidate: true },
    el("div", { class: "form-grid" },
      field("f-side", "Jenis", f.side, null, true),
      field("f-time", "Waktu (WIB)", f.time, null, true),
      field("f-price", "Harga per BTC (Rp)", f.price, el("span", { class: "spot-live-row" }, live, liveNote)),
      field("f-fee", "Fee (Rp)", f.fee),
      field("f-total", "Nominal (Rp)", f.total),
      field("f-qty", "Jumlah BTC", f.qty)),
    hint,
    cycleLine,
    levelBox,
    pairBox,
    more,
    err,
    el("div", { class: "actions" }, save, el("button", { type: "button", class: "btn", text: "Batal", onclick: closeModal })));

  form.addEventListener("input", () => { allowSame = false; });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    err.textContent = "";
    if (f.time.value > wibInput(nowTs() + 60)) { err.textContent = "Waktu transaksi belum terjadi. Cek lagi tanggalnya."; return; }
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
    if (!edit && allowSame) body.allow_duplicate = true;
    await busy(save, "Menyimpan…", async () => {
      try {
        await api(edit ? `/api/spot/transactions/${tx.id}` : "/api/spot/transactions", { method: edit ? "PUT" : "POST", body });
        closeModal();
        page.changed();
      } catch (e) {
        if (e.status === 409) askAgain(err, e.message, "Tetap simpan", () => { allowSame = true; form.requestSubmit(); });
        else err.textContent = e.message || String(e);
      }
    });
  });
  openModal(edit ? `Edit transaksi #${tx.id}` : "Catat transaksi", form, opener);
  syncPairs();
  syncCycle();
}

export function openDelete(tx, opener) {
  const err = el("p", { class: "error", role: "alert" });
  const cancel = el("button", { type: "button", class: "btn", text: "Batal", onclick: closeModal });
  const del = el("button", { type: "button", class: "btn danger", text: "Ya, hapus" });
  del.addEventListener("click", async () => {
    cancel.disabled = true;
    await busy(del, "Menghapus…", async () => {
      try {
        await api(`/api/spot/transactions/${tx.id}`, { method: "DELETE" });
        closeModal();
        page.changed();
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
