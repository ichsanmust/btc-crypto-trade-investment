// Small building blocks shared by the pages: figure tiles that update in place, and focus kept across a redraw.
import { infoIcon } from "/static/info.js";
import { el } from "/static/shell.js";

const lines = (sub) => [].concat(sub).filter((x) => x != null && x !== "").map((x) => el("span", { class: "line" }, x));

/** One figure: label, value, and a small line under it (text, node, or a list with one line each). */
export function tile(label, main, sub, cls = "", info = null) {
  return el("div", { class: "tile" },
    el("span", { class: "tile-lbl" }, label, info ? infoIcon(label, info) : null),
    el("span", { class: `tile-main ${cls}`.trim(), text: main }), el("span", { class: "tile-sub" }, lines(sub)));
}

/** Tiles from a list of tile() arguments. When the same labels are already there only the texts change, so an open
 *  explanation and the keyboard focus stay where they are. */
export function setTiles(host, list) {
  const key = list.map((x) => x[0]).join("|");
  if (host.dataset.tiles !== key) {
    host.dataset.tiles = key;
    host.replaceChildren(...list.map((x) => tile(...x)));
    return;
  }
  list.forEach(([, main, sub, cls = ""], i) => {
    const [, value, small] = host.children[i].children;
    value.textContent = main;
    value.className = `tile-main ${cls}`.trim();
    small.replaceChildren(...lines(sub));
  });
}

/** Runs `draw` and puts the focus back on the element with the same data-key inside `host`. */
export function keepFocus(host, draw) {
  const at = host.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  draw();
  if (at) host.querySelector(`[data-key="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
}

/** Text with a follow-up button in an error line, for answers that only need a confirmation. */
export function askAgain(slot, text, label, run) {
  slot.replaceChildren(`${text} `, el("button", { type: "button", class: "linkbtn ask", text: label, onclick: run }));
}
