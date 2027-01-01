// Setting: Telegram bot token + chat id, alert switches, data addresses, sent alerts, Telegram test, 4-year lows, password change.
import { api, busy, connectWs, el, fmtDay as day, fmtDT, fmtNum, initShell } from "/static/shell.js";
import { infoIcon } from "/static/info.js";
import { askAgain, keepFocus } from "/static/ui.js";

const $ = (id) => document.getElementById(id);
const view = { saved: null };

function errorSlot(form, key) {
  return form.querySelector(`[data-error="${key}"]`);
}

function clearErrors(form) {
  for (const p of form.querySelectorAll("[data-error]")) p.textContent = "";
}

/** Shows a "<field>: message" detail next to that field; returns false when no such field exists. */
function showFieldError(form, detail) {
  const i = detail.indexOf(": ");
  const slot = i > 0 ? errorSlot(form, detail.slice(0, i)) : null;
  if (!slot) return false;
  slot.textContent = detail.slice(i + 2);
  const fold = slot.closest("details");
  if (fold) fold.open = true;
  return true;
}

function labelRow(id, label, info) {
  return el("div", { class: "label-row" }, el("label", { for: id, text: label }), infoIcon(label, info));
}

// ---- Telegram settings ----------------------------------------------------------------
const CREDS = [
  { key: "telegram_bot_token", label: "Token bot Telegram", what: "token", type: "password", ph: "123456789:ABC…",
    info: "Kunci bot Telegram yang mengirim alert. Buat bot lewat @BotFather, lalu salin token yang diberikan ke sini. Jangan bagikan token ini: siapa pun yang punya bisa memakai bot-mu.",
    set: (s) => s.telegram_bot_token_set, state: (s) => `Tersimpan, berakhiran ${s.telegram_bot_token_hint}`, empty: "Belum ada token. Buat bot lewat @BotFather." },
  { key: "telegram_chat_id", label: "Chat id Telegram", what: "chat id", type: "text", ph: "contoh -1001234567890 atau @nama_channel",
    info: "Tujuan pengiriman alert: chat pribadi, grup, atau channel. Isi angka (id grup diawali tanda minus) atau @nama_channel. Untuk chat pribadi, kirim /start ke bot dulu; untuk grup atau channel, masukkan bot ke sana dulu.",
    set: (s) => s.telegram_chat_id_set, state: () => "Tersimpan", empty: "Belum ada chat id." },
];
const SWITCHES = [
  { key: "cycle_alert_telegram", label: "Alert Telegram halaman Cycle", note: "Sinyal long/short, keluar posisi, zona waspada, pengingat 4-year low, data Binance macet (info saja)",
    info: "Saklar untuk kiriman Telegram dari halaman Cycle. Kalau dimatikan, sinyal tetap tampil di halaman Cycle. Sinyal yang muncul selama saklar mati tidak dikirim susulan saat dinyalakan lagi." },
  { key: "spot_alert_telegram", label: "Alert Telegram halaman Spot", note: "Target jual BUY, level rencana DCA tersentuh, harga Indodax macet (info saja, dicek tiap 30 detik selama aplikasi hidup)",
    info: "Saklar untuk kiriman Telegram dari halaman Spot. Setiap target jual dan level DCA dikirim satu kali. Target atau level yang sedang tersentuh saat saklar dinyalakan langsung dikirim. Aplikasi tidak membeli atau menjual apa pun." },
];

const ADDRESSES = [
  { key: "binance_base_url", label: "Alamat Binance", host: "data-api.binance.vision",
    info: "Asal harga BTC di atas halaman dan candle halaman Cycle. Biarkan bawaan selama jalan. Kalau server tidak bisa membukanya, isi alamat API spot Binance lain, misalnya https://api.binance.com (di Indonesia juga sering diblokir)." },
  { key: "indodax_base_url", label: "Alamat Indodax", host: "indodax.com",
    info: "Asal harga dan candle BTCIDR di halaman Spot, termasuk alert target jual dan level DCA. Biarkan bawaan selama jalan. Ganti hanya kalau domainnya diblokir dan Indodax punya alamat resmi lain." },
];

/** One saved secret as a line with its state. mode: "" (state), "edit" (input), "delete" (asks first). */
function renderCred(c, mode = "") {
  const host = $(`cred-${c.key}`), saved = c.set(view.saved), id = `s-${c.key}`;
  const button = (text, run, cls = "btn") => el("button", { type: "button", class: cls, text, onclick: run });
  const err = el("p", { class: "error", "data-error": c.key, role: "alert" });
  if (saved && mode !== "edit") {
    const del = mode === "delete";
    host.replaceChildren(
      el("div", { class: "label-row" }, el("span", { class: "label", text: c.label }), infoIcon(c.label, c.info)),
      el("div", { class: "cred-row" },
        el("span", { class: "cred-state", text: del ? `Hapus ${c.what}? Alert Telegram berhenti sampai diisi lagi.` : c.state(view.saved) }),
        el("span", { class: "actions" }, ...(del
          ? [button("Ya, hapus", (ev) => removeCred(c, ev.currentTarget, err), "btn danger"), button("Batal", () => { renderCred(c); host.querySelector("button.btn").focus(); })]
          : [button("Ubah", () => { renderCred(c, "edit"); $(id).focus(); }), button("Hapus", () => { renderCred(c, "delete"); host.querySelectorAll("button.btn")[1].focus(); })]))),
      err);
    return;
  }
  host.replaceChildren(labelRow(id, c.label, c.info),
    el("div", { class: "field" },
      el("input", { id, name: c.key, type: c.type, autocomplete: "off", spellcheck: "false", placeholder: c.ph }),
      el("span", { class: "hint" }, saved ? "Isi yang baru lalu tekan Simpan. " : c.empty,
        saved ? el("button", { type: "button", class: "textbtn", text: "Batal mengubah", onclick: () => { renderCred(c); host.querySelector("button.btn").focus(); } }) : null),
      err));
}

async function removeCred(c, btn, err) {
  await busy(btn, "Menghapus…", async () => {
    try {
      view.saved = await api("/api/settings", { body: { [c.key]: "" } });
      renderCred(c);
      $("settings-msg").textContent = `${c.what[0].toUpperCase()}${c.what.slice(1)} dihapus.`;
    } catch (e) { err.textContent = `Gagal menghapus: ${e.message}`; }
  });
}

function renderSettings() {
  $("settings-fields").replaceChildren(...CREDS.map((c) => el("div", { class: "cred", id: `cred-${c.key}` })),
    ...SWITCHES.flatMap((x) => [
      el("label", { class: "check", for: `s-${x.key}` }, el("input", { id: `s-${x.key}`, name: x.key, type: "checkbox", checked: view.saved[x.key] }),
        el("span", {}, x.label, el("span", { class: "check-note", text: x.note })), infoIcon(x.label, x.info)),
      el("p", { class: "error", "data-error": x.key })]),
    el("details", { class: "more" }, el("summary", { text: "Alamat data Binance dan Indodax" }), ...ADDRESSES.map((a) => el("div", { class: "field" },
      labelRow(`s-${a.key}`, a.label, a.info),
      el("input", { id: `s-${a.key}`, name: a.key, type: "url", inputmode: "url", autocomplete: "off", spellcheck: "false", value: view.saved[a.key] }),
      el("span", { class: "hint", text: `Kosongkan untuk kembali ke ${a.host}.` }),
      el("p", { class: "error", "data-error": a.key, role: "alert" })))));
  for (const c of CREDS) renderCred(c);
  $("settings-save").disabled = false;
}

async function saveSettings(ev) {
  ev.preventDefault();
  const form = ev.currentTarget, msg = $("settings-msg"), changes = {};
  clearErrors(form);
  msg.textContent = "";
  for (const c of CREDS) {
    const input = form.elements[c.key];
    if (input && input.value.trim()) changes[c.key] = input.value.trim();
  }
  for (const x of SWITCHES) if (form.elements[x.key].checked !== view.saved[x.key]) changes[x.key] = form.elements[x.key].checked;
  for (const a of ADDRESSES) if (form.elements[a.key].value.trim() !== view.saved[a.key]) changes[a.key] = form.elements[a.key].value.trim();
  if (!Object.keys(changes).length) {
    msg.textContent = "Tidak ada perubahan.";
    return;
  }
  await busy($("settings-save"), "Menyimpan…", async () => {
    try {
      view.saved = await api("/api/settings", { body: changes });
      for (const c of CREDS) if (c.key in changes) renderCred(c);
      for (const a of ADDRESSES) form.elements[a.key].value = view.saved[a.key];
      msg.textContent = "Tersimpan.";
    } catch (e) {
      if (!(e.status === 422 && showFieldError(form, e.message))) msg.textContent = `Gagal menyimpan: ${e.message}`;
    }
  });
}

async function loadSettings() {
  try {
    view.saved = await api("/api/settings");
    renderSettings();
  } catch (e) {
    $("settings-fields").replaceChildren(el("div", { class: "error", text: e.message }));
  }
}

// ---- sent alerts and data sources ---------------------------------------------------------------
const SHOWN = 5;
let allAlerts = false;

function renderAlerts(d) {
  const when = (ts) => (ts ? `${fmtDT(ts)} WIB` : "belum ada sejak aplikasi dinyalakan");
  const rows = allAlerts ? d.log : d.log.slice(0, SHOWN);
  const row = (r) => el("li", {}, el("span", { text: r.title }),
    el("span", { class: r.ok ? "muted" : "down", text: r.ok ? "terkirim" : r.tries > 1 ? `gagal ${r.tries} kali` : "gagal" }),
    el("span", { class: "sub", text: `${fmtDT(r.ts)} WIB${r.error ? `, ${r.error}` : ""}` }));
  keepFocus($("alerts"), () => $("alerts").replaceChildren(
    el("dl", { class: "data-list" }, el("dt", { text: "Data Binance (Cycle)" }), el("dd", { text: when(d.data.binance) }),
      el("dt", { text: "Harga Indodax (Spot)" }), el("dd", { text: when(d.data.indodax) })),
    d.log.length ? el("ul", { class: "alert-log" }, rows.map(row)) : el("p", { class: "note", text: "Belum ada alert yang dikirim." }),
    ...(d.log.length > SHOWN && !allAlerts ? [el("button", { type: "button", class: "textbtn", "data-key": "all", text: `Tampilkan semua ${d.log.length} alert`,
      onclick: () => { allAlerts = true; renderAlerts(d); } })] : [])));
}

async function loadAlerts() {
  try { renderAlerts(await api("/api/alerts")); } catch (e) {
    if (!$("alerts").querySelector("dl")) $("alerts").replaceChildren(el("p", { class: "error", text: `Gagal memuat: ${e.message}` }));
  }
}

async function testTelegram() {
  const btn = $("test-telegram");
  const msg = $("test-telegram-msg");
  msg.className = "note";
  msg.textContent = "";
  await busy(btn, "Mengirim…", async () => {
    try {
      const r = await api("/api/test/telegram", { body: {} });
      msg.className = r.ok ? "note" : "error";
      msg.textContent = `${r.ok ? "Berhasil" : "Gagal"}: ${r.detail}`;
    } catch (e) {
      msg.className = "error";
      msg.textContent = `Gagal: ${e.message}`;
    }
  });
}

// ---- password --------------------------------------------------------------------------------
async function changePassword(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const msg = $("password-msg");
  clearErrors(form);
  msg.textContent = "";
  const { old, new: next, confirm: again } = form.elements;
  if (!old.value) return void (errorSlot(form, "old").textContent = "wajib diisi");
  if (!next.value) return void (errorSlot(form, "new").textContent = "wajib diisi");
  if (next.value !== again.value) return void (errorSlot(form, "confirm").textContent = "tidak sama dengan password baru");
  await busy(form.querySelector('button[type="submit"]'), "Mengganti…", async () => {
    try {
      await api("/api/password", { body: { old: old.value, new: next.value } });
      form.reset();
      msg.textContent = "Password diganti. Sesi lain sudah dikeluarkan.";
    } catch (e) {
      if (e.status === 400) errorSlot(form, "old").textContent = e.message;
      else if (!(e.status === 422 && showFieldError(form, e.message))) msg.textContent = `Gagal: ${e.message}`;
    }
  });
}

// ---- 4-year lows ---------------------------------------------------------------------------
const usd = (v) => fmtNum(v, 0);

function renderLows(d) {
  $("low-phase").textContent = d.phase ? `fase ${d.phase}` : "fase belum diketahui";
  $("low-list").replaceChildren(el("ul", { class: "low-list" }, d.lows.map((x) => el("li", {},
    el("b", { class: "num", text: day(x.ts) }), el("span", { class: "num", text: usd(x.low) }),
    x.custom ? el("button", { type: "button", class: "pill pill-danger", text: "Hapus", "aria-label": `Hapus 4-year low ${day(x.ts)}`,
      onclick: (ev) => sendLow(ev.currentTarget, "Menghapus…", `/${x.date}`, { method: "DELETE" }, "Dihapus.") })
      : el("span", { class: "muted", text: "bawaan" })))));
  const c = d.candidate;
  $("low-hint").textContent = `Jendela berikutnya ${day(d.window.start)} sampai ${day(d.window.end)}.`
    + (c ? ` Low terendah sejauh ini: ${day(c.ts)}, ${usd(c.low)}, masih bisa berubah.` : "");
}

async function sendLow(btn, label, path, opts, done) {
  $("low-msg").textContent = "";
  await busy(btn, label, async () => {
    try {
      renderLows(await api(`/api/cycle/four-year${path}`, opts));
      $("low-date").value = "";
      $("low-error").textContent = "";
      $("low-msg").textContent = done;
    } catch (e) {
      if (e.status !== 409) { $("low-error").textContent = e.message; return; }
      askAgain($("low-error"), e.message, "Tetap simpan", (ev) => sendLow(ev.currentTarget, "Menyimpan…", path, { body: { ...opts.body, confirmed: true } }, done));
    }
  });
}

function saveLow(ev) {
  ev.preventDefault();
  const date = $("low-date").value;
  $("low-error").textContent = "";
  if (!date) { $("low-error").textContent = "Isi tanggalnya."; return; }
  sendLow($("low-save"), "Menyimpan…", "", { body: { date } }, "Tersimpan.");
}

async function loadLows() {
  try { renderLows(await api("/api/cycle/four-year")); } catch (e) { $("low-list").replaceChildren(el("div", { class: "error", text: e.message })); }
}

// ---- info icons of the fields written in settings.html ------------------------------------------
for (const row of document.querySelectorAll(".label-row[data-info]")) {
  row.append(infoIcon(row.querySelector("label").textContent, row.dataset.info));
}

// ---- wiring ----------------------------------------------------------------------------------
$("settings-form").addEventListener("submit", saveSettings);
$("password-form").addEventListener("submit", changePassword);
$("test-telegram").addEventListener("click", testTelegram);
$("low-form").addEventListener("submit", saveLow);

initShell();
connectWs(() => {});  // topbar price and feed status only
loadSettings();
loadLows();
loadAlerts();
setInterval(() => { if (!document.hidden) loadAlerts(); }, 60000);
