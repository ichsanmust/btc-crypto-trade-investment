// Spot page: DCA plan (funds and price levels) and the DCA simulation.
import { menuOpen, rowMenu } from "/static/menu.js";
import { closeModal, openModal } from "/static/modal.js";
import { api, busy, el, fmtDayWib, fmtDT } from "/static/shell.js";
import { $, bindMoney, btc, field, moneyField, nowTs, page, pct, rp, setTag, st, th, wibInput } from "/static/spot-base.js";
import { num, simulate, toField } from "/static/spot-math.js";
import { keepFocus, setTiles, tile } from "/static/ui.js";

export const levelsHit = () => (st.plan ? st.plan.levels.filter((x) => x.reached && !x.filled).length : 0);
/** Rupiah the plan is short of, 0 when the funds are enough. */
export const fundsShort = () => (st.plan ? Math.max(st.plan.short_idr || 0, -(st.plan.left_idr || 0), 0) : 0);

function status(x) {
  const buys = x.buys.map((i) => `#${i}`).join(", ");
  if (x.filled) return [el("span", { class: "spot-hit", text: "terisi" }), el("span", { class: "sub", text: `${buys}, ${rp(x.filled_idr)}` })];
  const part = x.buys.length > 0;
  return [el("span", { class: x.reached ? "spot-warn" : "", text: x.reached ? `tersentuh, ${part ? "terisi sebagian" : "belum terisi"}` : part ? "terisi sebagian" : "menunggu" }),
    part ? el("span", { class: "sub", text: `${buys}, sisa ${rp(x.rest_idr)}` }) : null,
    x.hit_ts ? el("span", { class: "sub", text: `alert terkirim ${fmtDT(x.hit_ts)}` }) : null];
}

export function renderPlan() {
  const d = st.plan, p = d.plan;
  setTiles($("plan-tiles"), [
    ["Total dana", p ? rp(p.total_idr) : "—", p ? `mulai ${fmtDayWib(p.start_ts)}` : "klik Atur dana untuk mengisi"],
    ["Sisa dana", rp(d.left_idr), p ? `terpakai ${rp(d.spent_idr)}, masuk dari jual ${rp(d.received_idr)}` : "dihitung setelah dana diisi", d.left_idr < 0 ? "down" : ""],
    ["Level belum terisi", rp(d.open_need_idr), d.short_idr > 0 ? `kurang ${rp(d.short_idr)} dari sisa dana` : p ? "cukup dari sisa dana" : "", d.short_idr > 0 ? "warn" : ""]]);
  const hit = levelsHit(), short = fundsShort() > 0;
  setTag("tag-plan", hit ? String(hit) : short ? "•" : "", [hit ? "level tersentuh" : "", short ? "dana kurang" : ""].filter(Boolean).join(", "), "warn");
  $("plan-foot").textContent = d.levels.length ? "Level terisi kalau dipilih di form BUY. Alert level dinyalakan di Setting. Info saja, bukan saran beli." : "";
  if (menuOpen()) return;   // the open menu belongs to a button in this table: the next refresh draws it
  if (!d.levels.length) { $("plan").replaceChildren(el("div", { class: "empty", text: "Belum ada level. Tambahkan harga dan nominal yang direncanakan." })); return; }
  keepFocus($("plan"), () => $("plan").replaceChildren(el("table", { class: "spot-table t-plan" },
    el("thead", {}, el("tr", {}, th("Harga level"), th("Nominal", 1), th("Dari harga live", 1), th("Status", 1), th("", 1))),
    el("tbody", {}, d.levels.map((x) => el("tr", {},
      el("td", { class: "num c-level", text: rp(x.price_idr) }),
      el("td", { class: "r num c-amount", text: rp(x.amount_idr) }),
      el("td", { class: "r num c-dist", text: d.live_idr ? pct((x.price_idr / d.live_idr - 1) * 100) : "—" }),
      el("td", { class: "r c-status" }, ...status(x)),
      el("td", { class: "r spot-act" }, rowMenu(`level${x.id}`, `Aksi level ${rp(x.price_idr)}`,
        [["Edit", (b) => openLevel(x, b)], ["Hapus", (b) => openLevelDelete(x, b), "danger"]]))))))));
}

// One modal for the plan's small forms: `read` returns the request body, or a text to show as the error.
function planForm(title, opener, fields, label, read, method, path) {
  const err = el("p", { class: "error", role: "alert" }), del = method === "DELETE";
  const save = el("button", { type: "submit", class: del ? "btn danger" : "btn primary", text: label });
  const form = el("form", { class: "sec-body spot-form", novalidate: true }, ...fields, err,
    el("div", { class: "actions" }, save, el("button", { type: "button", class: "btn", text: "Batal", onclick: closeModal })));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const body = read();
    err.textContent = typeof body === "string" ? body : "";
    if (err.textContent) return;
    await busy(save, del ? "Menghapus…" : "Menyimpan…", async () => {
      try {
        st.plan = await api(`/api/spot/plan${path}`, { method, body });
        closeModal();
        renderPlan();
        page.refresh();
      } catch (e) { err.textContent = e.message || String(e); }
    });
  });
  openModal(title, form, opener, { cls: "spot-modal-sm" });
}

function openFunds(opener) {
  const p = st.plan && st.plan.plan;
  const [total, tf] = moneyField("p-total", "Total dana (Rp)", p && p.total_idr, 2, "mis. 50,000,000");
  const day = el("input", { id: "p-start", type: "date", min: "2010-01-01", max: "2100-01-01", value: wibInput(p ? p.start_ts : nowTs()).slice(0, 10) });
  planForm("Dana rencana DCA", opener, [tf, field("p-start", "Dihitung mulai (WIB)", day),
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

// ---- simulation --------------------------------------------------------------------------------
let typedPrice = false;            // the price field follows the live price until it is typed in
let onSim = () => {};              // (simulated average in IDR, or null)
export const whenSim = (fn) => { onSim = fn; };

export function renderDca() {
  const s = st.summary;
  if (!s) return;
  if (!typedPrice) $("dca-price").value = toField(s.live_idr, 0);
  const r = simulate(s, num($("dca-nominal").value), num($("dca-price").value)), out = $("dca-out");
  if (r) {
    setTiles(out, [["Avg buy baru", rp(r.avg), s.avg_buy_idr ? `sebelumnya ${rp(s.avg_buy_idr)}` : "belum ada posisi"],
      ["BTC total setelah beli", btc(r.total), `+${btc(r.add)} BTC`],
      ["Perubahan avg", r.change == null ? "—" : pct(r.change), r.change == null ? "" : r.change < 0 ? "avg turun" : "avg naik", !r.change ? "" : r.change < 0 ? "up" : "down"]]);
  } else {
    delete out.dataset.tiles;
    out.replaceChildren(tile("Avg buy sekarang", rp(s.avg_buy_idr), `${btc(s.held_qty)} BTC dipegang`),
      el("div", { class: "spot-dca-hint", text: "Isi nominal dan harga untuk melihat avg buy baru." }));
  }
  onSim(r ? r.avg : null);
}

bindMoney($("dca-nominal"), 0, renderDca);
bindMoney($("dca-price"), 4, () => { typedPrice = true; renderDca(); });
$("dca-reset").addEventListener("click", () => {
  typedPrice = false;
  $("dca-nominal").value = "";
  renderDca();
});
