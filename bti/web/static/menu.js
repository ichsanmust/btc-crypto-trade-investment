// Small menu (timeframe "Lainnya", row actions). One popover in the top layer: the tables and the pill bar scroll
// sideways and would clip a normal dropdown.
import { el } from "/static/shell.js";

const menu = document.getElementById("menu");
let menuBtn = null, pressedOpen = null;
document.addEventListener("pointerdown", () => { pressedOpen = menuBtn; }, true);   // before light dismiss closes it

export const menuOpen = () => menuBtn !== null;

export function openMenu(ev, items) {
  const btn = ev.currentTarget;
  if (ev.detail && pressedOpen === btn) return;   // second click on the same button only closes
  menu.replaceChildren(...items.map(([text, run, cls]) => el("button", { type: "button", class: cls || "", text,
    onclick: () => { menu.hidePopover(); run(btn); } })));
  menu.showPopover();
  menuBtn = btn;
  btn.setAttribute("aria-expanded", "true");
  const r = btn.getBoundingClientRect(), below = r.bottom + 4 + menu.offsetHeight <= innerHeight;
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - menu.offsetHeight)}px`;
  menu.querySelector("button").focus({ preventScroll: true });
}

/** `key` lets keepFocus find the button again after the row was drawn anew. */
export const rowMenu = (key, label, items) => el("button", { type: "button", class: "pill dots-btn", text: "⋯", "data-key": key,
  "aria-label": label, "aria-expanded": "false", onclick: (e) => openMenu(e, items) });

menu.addEventListener("beforetoggle", (ev) => {
  if (ev.newState !== "closed" || !menuBtn) return;
  menuBtn.setAttribute("aria-expanded", "false");
  menuBtn = null;
});
addEventListener("scroll", () => { if (menuBtn) menu.hidePopover(); }, true);
