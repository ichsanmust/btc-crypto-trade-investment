// Setting: Telegram bot token + chat id, Cycle Telegram alert switch, Telegram test, password change.
import { api, busy, connectWs, el, initShell } from "/static/shell.js";
import { infoIcon } from "/static/info.js";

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
  return true;
}

function labelRow(id, label, info) {
  return el("div", { class: "label-row" }, el("label", { for: id, text: label }), infoIcon(label, info));
}

// ---- Telegram settings ----------------------------------------------------------------
function renderSettings(s) {
  const token = el("input", { id: "s-telegram_bot_token", name: "telegram_bot_token", type: "password",
    autocomplete: "off", spellcheck: "false",
    placeholder: s.telegram_bot_token_set ? `tersimpan (${s.telegram_bot_token_hint}), kosong = tidak diubah` : "123456789:ABC…" });
  const clear = el("input", { id: "s-token-clear", name: "token_clear", type: "checkbox", disabled: !s.telegram_bot_token_set });
  const chat = el("input", { id: "s-telegram_chat_id", name: "telegram_chat_id", type: "text", inputmode: "text",
    autocomplete: "off", spellcheck: "false",
    placeholder: s.telegram_chat_id_set ? "tersimpan, kosong = tidak diubah" : "contoh -1001234567890 atau @nama_channel" });
  const clearChat = el("input", { id: "s-chat-clear", name: "chat_clear", type: "checkbox", disabled: !s.telegram_chat_id_set });
  const alert = el("input", { id: "s-cycle_alert_telegram", name: "cycle_alert_telegram", type: "checkbox", checked: s.cycle_alert_telegram });
  const spot = el("input", { id: "s-spot_alert_telegram", name: "spot_alert_telegram", type: "checkbox", checked: s.spot_alert_telegram });
  $("settings-fields").replaceChildren(
    el("div", { class: "field" },
      labelRow(token.id, "Token bot Telegram", "Kunci bot Telegram yang mengirim alert. Buat bot lewat @BotFather, lalu salin token yang diberikan ke sini. Jangan bagikan token ini: siapa pun yang punya bisa memakai bot-mu."), token,
      el("span", { class: "hint", text: s.telegram_bot_token_set ? `Token tersimpan, berakhiran ${s.telegram_bot_token_hint}. Tidak pernah ditampilkan utuh.` : "Belum ada token. Buat bot lewat @BotFather." }),
      el("p", { class: "error", "data-error": "telegram_bot_token" })),
    el("label", { class: "check", for: clear.id }, clear, el("span", { text: "Hapus token tersimpan" }),
      infoIcon("Hapus token tersimpan", "Aktifkan lalu tekan Simpan untuk menghapus token yang tersimpan. Alert Telegram berhenti sampai token diisi lagi.")),
    el("div", { class: "field" },
      labelRow(chat.id, "Chat id Telegram", "Tujuan pengiriman alert: chat pribadi, grup, atau channel. Isi angka (id grup diawali tanda minus) atau @nama_channel. Untuk chat pribadi, kirim /start ke bot dulu; untuk grup atau channel, masukkan bot ke sana dulu."), chat,
      el("span", { class: "hint", text: s.telegram_chat_id_set ? "Chat id tersimpan. Isi hanya kalau mau diganti." : "Belum ada chat id." }),
      el("p", { class: "error", "data-error": "telegram_chat_id" })),
    el("label", { class: "check", for: clearChat.id }, clearChat, el("span", { text: "Hapus chat id tersimpan" }),
      infoIcon("Hapus chat id tersimpan", "Aktifkan lalu tekan Simpan untuk menghapus chat id yang tersimpan. Alert Telegram berhenti sampai chat id diisi lagi.")),
    el("label", { class: "check", for: alert.id }, alert,
      el("span", {}, "Alert Telegram halaman Cycle", el("span", { class: "check-note", text: "Sinyal long/short, keluar posisi, zona waspada, pengingat 4-year low (info saja)" })),
      infoIcon("Alert Telegram halaman Cycle", "Saklar untuk kiriman Telegram dari halaman Cycle. Kalau dimatikan, sinyal tetap tampil di halaman Cycle. Sinyal yang muncul selama saklar mati tidak dikirim susulan saat dinyalakan lagi.")),
    el("p", { class: "error", "data-error": "cycle_alert_telegram" }),
    el("label", { class: "check", for: spot.id }, spot,
      el("span", {}, "Alert Telegram halaman Spot", el("span", { class: "check-note", text: "Target jual BUY dan level rencana DCA tersentuh (info saja, dicek tiap 30 detik selama aplikasi hidup)" })),
      infoIcon("Alert Telegram halaman Spot", "Saklar untuk kiriman Telegram dari halaman Spot. Setiap target jual dan level DCA dikirim satu kali. Target atau level yang sedang tersentuh saat saklar dinyalakan langsung dikirim. Aplikasi tidak membeli atau menjual apa pun.")),
    el("p", { class: "error", "data-error": "spot_alert_telegram" }));
  $("settings-save").disabled = false;
}

async function saveSettings(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const msg = $("settings-msg");
  clearErrors(form);
  msg.textContent = "";
  const changes = {};
  const token = form.elements.telegram_bot_token.value.trim();
  if (form.elements.token_clear.checked) changes.telegram_bot_token = "";
  else if (token) changes.telegram_bot_token = token;
  const chat = form.elements.telegram_chat_id.value.trim();
  if (form.elements.chat_clear.checked) changes.telegram_chat_id = "";
  else if (chat) changes.telegram_chat_id = chat;
  const alert = form.elements.cycle_alert_telegram.checked;
  if (alert !== view.saved.cycle_alert_telegram) changes.cycle_alert_telegram = alert;
  const spot = form.elements.spot_alert_telegram.checked;
  if (spot !== view.saved.spot_alert_telegram) changes.spot_alert_telegram = spot;
  if (!Object.keys(changes).length) {
    msg.textContent = "Tidak ada perubahan.";
    return;
  }
  await busy($("settings-save"), "Menyimpan…", async () => {
    try {
      view.saved = await api("/api/settings", { body: changes });
      renderSettings(view.saved);
      $("settings-msg").textContent = "Tersimpan.";
    } catch (e) {
      if (!(e.status === 422 && showFieldError(form, e.message))) msg.textContent = `Gagal menyimpan: ${e.message}`;
    }
  });
}

async function loadSettings() {
  try {
    view.saved = await api("/api/settings");
    renderSettings(view.saved);
  } catch (e) {
    $("settings-fields").replaceChildren(el("div", { class: "error", text: e.message }));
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
const day = (ts) => new Date(ts * 1000).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const usd = (v) => v.toLocaleString("en-US", { maximumFractionDigits: 0 });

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
  $("low-error").textContent = "";
  $("low-msg").textContent = "";
  await busy(btn, label, async () => {
    try {
      renderLows(await api(`/api/cycle/four-year${path}`, opts));
      $("low-date").value = "";
      $("low-msg").textContent = done;
    } catch (e) { $("low-error").textContent = e.message; }
  });
}

function saveLow(ev) {
  ev.preventDefault();
  const date = $("low-date").value;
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
