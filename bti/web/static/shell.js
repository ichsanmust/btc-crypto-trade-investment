// Shared page shell: navigation, REST helper, live WebSocket (topbar price), formatters.
// Satu-satunya tempat warna di JS (spec 5.1); nilainya sama dengan token di app.css.
export const PALETTE = {
  bg: "#000000", card: "#131312", surface: "#1e1e1c", line: "#33322e", text: "#eeece6", muted: "#969187",
  up: "#1fd17f", down: "#ff5a4f", accent: "#f7931a", manage: "#b794ff",
  grid: "rgba(238, 236, 230, 0.05)",
};
export const WIB = 7 * 3600;
export const DAY = 86400;
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const TABS = [["/cycle", "Cycle"], ["/spot", "Spot"], ["/settings", "Setting"]];
const ICONS = {   // menu bawah di HP (garis 24x24)
  "/cycle": "M3 13c2.200 0 2.800-7 5.500-7s4 12 7 12 3-7 5.500-7",
  "/spot": "M18 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0 0 4h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6M16 14h.01",
  "/settings": "M4 7h9M19 7h1M4 17h1M11 17h9M19 7a3 3 0 1 1-6 0a3 3 0 1 1 6 0M11 17a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
};
export const APP_NAME = "BTC Crypto Trade and Investment";

// ---- DOM helper ---------------------------------------------------------------
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// ---- formatters -----------------------------------------------------------------
const MINUS = "−";

export function fmtNum(v, digits = 2) {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  const s = Math.abs(Number(v)).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return Number(v) < 0 ? MINUS + s : s;
}

/** Sign in front of the currency: "+Rp 78,000", "−Rp 946,018". */
export const fmtRp = (v, plus = false) => (v == null ? "—" : `${v < 0 ? MINUS : plus && v > 0 ? "+" : ""}Rp\u00a0${fmtNum(Math.abs(v), 0)}`);
/** Number with its sign, "+1.20" or "−1.20"; zero gets "+". */
export const fmtSigned = (v, digits = 2) => `${v >= 0 ? "+" : ""}${fmtNum(v, digits)}`;

export const pad = (n) => String(n).padStart(2, "0");

/** "28 Des 2026" of a UTC day (daily candles and cycle dates). */
export function fmtDay(ts, withYear = true) {
  if (ts == null) return "—";
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${withYear ? ` ${d.getUTCFullYear()}` : ""}`;
}
/** "28 Des 2026" and "28 Des 2026 14:05" in WIB. */
export const fmtDayWib = (ts) => fmtDay(ts + WIB);
export const fmtDT = (ts) => `${fmtDayWib(ts)} ${fmtWib(ts)}`;

export function fmtPrice(v) {
  return fmtNum(v, 1);
}

/** Unix seconds (UTC) to WIB text: "HH:MM" (or "HH:MM:SS"), optionally prefixed with "13 Des ". */
export function fmtWib(ts, withDate = false, withSeconds = false) {
  if (ts == null) return "—";
  const d = new Date((Number(ts) + WIB) * 1000);
  const hms = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`
    + (withSeconds ? `:${String(d.getUTCSeconds()).padStart(2, "0")}` : "");
  return withDate ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hms}` : hms;
}

// ---- busy buttons -----------------------------------------------------------------
/** Shows a spinner and `label` on `btn` and blocks clicks; returns done() that restores it.
 *  For a call that ends in a page change (login, logout), call done() only on failure. */
export function startBusy(btn, label) {
  if (!btn || btn.classList.contains("is-busy")) return null;
  const text = btn.textContent;
  const wasDisabled = btn.disabled;
  btn.classList.add("is-busy");
  btn.setAttribute("aria-busy", "true");
  btn.disabled = true;
  if (label) btn.textContent = label;
  return () => {
    if (!document.contains(btn)) return;
    btn.classList.remove("is-busy");
    btn.removeAttribute("aria-busy");
    btn.disabled = wasDisabled;
    if (label) btn.textContent = text;
  };
}

/** Runs fn while `btn` is busy (see startBusy). Use for every button that waits on the backend. */
export async function busy(btn, label, fn) {
  const done = startBusy(btn, label);
  if (!done) return undefined;
  try {
    return await fn();
  } finally {
    done();
  }
}

// ---- REST -------------------------------------------------------------------------
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** fetch wrapper: same-origin cookies, JSON in/out, 401 sends the browser to /login. */
export async function api(path, opts = {}) {
  const init = { credentials: "same-origin", keepalive: !!opts.keepalive, method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
                 headers: { Accept: "application/json", ...(opts.headers || {}) } };
  if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, init);
  if (res.status === 401 && !opts.noRedirect) {
    location.assign("/login");
    throw new ApiError(401, "not authenticated");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const detail = data && typeof data.detail === "string" ? data.detail : `HTTP ${res.status}`;
    throw new ApiError(res.status, detail);
  }
  return data;
}

// ---- nav ----------------------------------------------------------------------------
const nav = { feed: null, dot: null, price: null, priceWrap: null, base24: null, health: null, wsOpen: false };

/** Satu titik untuk header HP: penuh jika feed harga live. */
function renderDot() {
  if (!nav.dot || !nav.feed) return;
  nav.dot.classList.toggle("ok", nav.feed.classList.contains("ok"));
  nav.dot.title = nav.feed.textContent;
  nav.dot.setAttribute("aria-label", nav.feed.textContent);
}

function renderFeed() {
  if (!nav.feed) return;
  const live = nav.wsOpen && !!(nav.health && nav.health.feed_connected);
  nav.feed.textContent = !nav.wsOpen ? "Menyambung…" : live ? "Harga live" : "Harga putus";
  nav.feed.classList.toggle("ok", live);
  renderDot();
}

export function setNavPrice(price, base24) {
  if (base24 > 0) nav.base24 = base24;
  if (!nav.price || price == null) return;
  nav.price.textContent = fmtPrice(price);
  if (nav.priceWrap && nav.base24 > 0) {
    nav.priceWrap.classList.toggle("is-up", price > nav.base24);
    nav.priceWrap.classList.toggle("is-down", price < nav.base24);
  }
}

async function logout(ev) {
  if (!startBusy(ev && ev.currentTarget, "Keluar…")) return;
  try {
    await api("/api/logout", { body: {}, noRedirect: true });
  } finally {
    location.assign("/login");   // spinner stays until the login page loads
  }
}

function tabIcon(d) {
  const NS = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(NS, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.append(document.createElementNS(NS, "path"));
  icon.firstChild.setAttribute("d", d);
  return icon;
}

/** Renders the nav into <header id="nav"> and loads the topbar price once. */
// A click anywhere in a date field opens the calendar, not only the small icon. Typing still works.
document.addEventListener("click", (ev) => {
  const f = ev.target;
  if (!(f instanceof HTMLInputElement) || !/^(date|datetime-local)$/.test(f.type) || f.disabled || f.readOnly) return;
  try { f.showPicker(); } catch { /* old browser: the icon still opens it */ }
});

const LAST_PAGE = "btcti.last-page";
/** Page to open after logging in: the one that was open last. */
export function lastPage() {
  const p = localStorage.getItem(LAST_PAGE);
  return TABS.some(([href]) => href === p) ? p : "/cycle";
}

export async function initShell() {
  const host = document.getElementById("nav");
  const here = location.pathname.replace(/\/+$/, "") || "/";
  const pageName = { "/cycle": "cycle", "/spot": "spot", "/settings": "settings" }[here];
  if (pageName) {
    document.body.classList.add("page-" + pageName);
    localStorage.setItem(LAST_PAGE, here);
  }
  nav.feed = el("span", { class: "stat", text: "Menyambung…" });
  nav.dot = el("span", { class: "nav-dot", role: "img", title: "Menyambung…", "aria-label": "Menyambung…" });
  nav.price = el("span", { class: "num nav-price", text: "—" });
  nav.priceWrap = el("span", { class: "nav-pricewrap" }, "BTC/USDT ", nav.price);
  const tabs = (cls, label, icons = false) => el("nav", { class: cls, "aria-label": label },
    TABS.map(([href, text]) => el("a", { class: `tab${href === here ? " on" : ""}`, href, "aria-current": href === here ? "page" : null },
      icons ? tabIcon(ICONS[href]) : null, text)));
  host.replaceWith(el("header", { class: "nav", id: "nav" },
    el("span", { class: "brand", title: APP_NAME },
      el("span", { class: "brand-full", text: APP_NAME }), el("span", { class: "brand-short", text: "BTC CT&I" })),
    tabs("tabs", "Menu utama"),
    el("div", { class: "nav-right" },
      nav.feed,
      nav.priceWrap,
      nav.dot,
      el("button", { class: "linkbtn", type: "button", text: "Logout", onclick: logout }))));
  document.body.append(tabs("bottom-nav", "Menu bawah", true));
  renderFeed();
  try {
    const p = await api("/api/price");
    setNavPrice(p.price, p.base24);
    return p;
  } catch (e) {
    if (e.status !== 401) console.warn("price:", e.message);
    return null;
  }
}

// ---- WebSocket ------------------------------------------------------------------------
const CLOSE_UNAUTHORIZED = 4401;

/** Opens /ws, reconnects with backoff, drives the nav indicators; calls onMessage({type, data}). */
export function connectWs(onMessage) {
  let delay = 1000;
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

  function open() {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => {
      delay = 1000;
      nav.wsOpen = true;
      renderFeed();
      onMessage({ type: "open", data: null });
    });
    ws.addEventListener("message", (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "tick") setNavPrice(msg.data.price, msg.data.base24);
      if (msg.type === "status") {
        nav.health = msg.data;
        renderFeed();
      }
      onMessage(msg);
    });
    ws.addEventListener("close", (ev) => {
      nav.wsOpen = false;
      renderFeed();
      if (ev.code === CLOSE_UNAUTHORIZED) {
        location.assign("/login");
        return;
      }
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 15000);
    });
  }

  open();
}
