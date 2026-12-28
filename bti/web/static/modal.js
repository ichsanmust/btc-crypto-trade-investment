// One dialog at a time. Closing it by accident (backdrop, Esc, the x) asks first once something was typed.
import { el } from "/static/shell.js";

let modal = null;
export const modalOpen = () => modal !== null;

export function closeModal() {
  if (!modal) return;
  const { backdrop, opener } = modal;
  modal = null;
  backdrop.remove();
  document.body.classList.remove("modal-open");
  if (opener && document.contains(opener)) opener.focus();
}

function requestClose() {
  if (!modal) return;
  if (!modal.dirty) { closeModal(); return; }
  if (modal.ask) { modal.ask.querySelector("button").focus(); return; }
  const back = document.activeElement;
  const stay = el("button", { type: "button", class: "btn", text: "Lanjut mengisi", onclick: () => {
    modal.ask.remove();
    modal.ask = null;
    if (back && modal.box.contains(back)) back.focus();
  } });
  modal.ask = el("div", { class: "modal-ask", role: "alert" }, el("span", { text: "Isian belum disimpan." }),
    el("span", { class: "actions" }, stay, el("button", { type: "button", class: "btn", text: "Buang isian", onclick: closeModal })));
  modal.box.querySelector(".section-head").after(modal.ask);
  modal.box.scrollTop = 0;
  stay.focus();
}

export function openModal(title, content, opener, opts = {}) {
  closeModal();
  const box = el("div", { class: `spot-modal ${opts.cls || ""}`.trim(), role: "dialog", "aria-modal": "true", "aria-label": title },
    el("div", { class: "section-head" }, el("h2", { text: title }),
      el("button", { type: "button", class: "spot-close", "aria-label": "Tutup", title: "Tutup", onclick: requestClose })),
    content);
  const backdrop = el("div", { class: "spot-backdrop" }, box);
  backdrop.addEventListener("mousedown", (ev) => { if (ev.target === backdrop) { ev.preventDefault(); requestClose(); } });
  const state = { backdrop, box, opener, dirty: false, ask: null };
  for (const type of ["input", "change"]) box.addEventListener(type, () => { state.dirty = true; });
  document.getElementById("modal-root").append(backdrop);
  document.body.classList.add("modal-open");
  modal = state;
  const first = opts.focus || box.querySelector("input, select, button.btn");
  if (first) first.focus();
}

document.addEventListener("keydown", (ev) => {
  if (!modal || ev.defaultPrevented) return;
  if (ev.key === "Escape") { ev.preventDefault(); requestClose(); return; }
  if (ev.key !== "Tab") return;
  const f = [...modal.box.querySelectorAll("input, select, button, summary, a[href]")].filter((n) => !n.disabled && n.getClientRects().length);
  if (!f.length) return;
  const a = f[0], z = f[f.length - 1];
  if (ev.shiftKey && document.activeElement === a) { ev.preventDefault(); z.focus(); }
  else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus(); }
});
