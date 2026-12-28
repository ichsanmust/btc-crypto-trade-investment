// Choices of the Cycle page: chart layers, balance and risk. Kept on the server, so every device and the Telegram
// alerts use the same ones; localStorage is only the copy that draws the first screen.
import { api } from "/static/shell.js";

const LAYERS_KEY = "btcti.cycle.layers";
const MODE_KEY = "btcti.cycle.layer-mode";
const SIZING_KEY = "btcti.cycle.sizing";
export const LAYER_DEFAULT = { dcl: true, dcl60: false, wcl: true, wdcl: true, wwcl: true, y4: true, phase: true, long: true, short: true, zone: true };
export const LAYER_MODES = {   // null = "Atur sendiri": the owner's own choice, kept under LAYERS_KEY
  ringkas: { ...Object.fromEntries(Object.keys(LAYER_DEFAULT).map((k) => [k, false])), dcl: true, long: true, short: true, zone: true },
  lengkap: LAYER_DEFAULT,
  custom: null,
};

function stored(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
export function customLayers() {
  const v = stored(LAYERS_KEY);
  return v ? { ...LAYER_DEFAULT, ...v } : null;
}
function loadMode() {   // a choice saved before the modes existed stays in force
  const m = localStorage.getItem(MODE_KEY);
  return m in LAYER_MODES ? m : customLayers() ? "custom" : "ringkas";
}

const layerMode = loadMode();
export const prefs = {
  mode: layerMode, layers: { ...(LAYER_MODES[layerMode] || customLayers() || LAYER_DEFAULT) },
  sizing: { balance: 1000, long: 2, short: 1, ...stored(SIZING_KEY) },   // same start values as bti/cycle/sizing.py
};

let queue = Promise.resolve();   // one request after the other, so the last choice wins
const unsaved = new Set();       // choices the server does not have yet: its answers never replace these

const VIEW = "view";
const bodyOf = (keys) => {
  const sizing = keys.filter((k) => k !== VIEW), out = {};
  if (keys.includes(VIEW)) out.cycle_view = { mode: prefs.mode, layers: customLayers() || {} };
  if (sizing.length) out.cycle_sizing = Object.fromEntries(sizing.map((k) => [k, prefs.sizing[k]]));
  return out;
};

/** Saves only what changed here, so a page left open does not put back what another device changed since.
 *  Resolves to true when the server has it. */
function save(...keys) {
  for (const k of keys) unsaved.add(k);
  const run = queue.then(async () => {
    const sent = Object.fromEntries(keys.map((k) => [k, JSON.stringify(bodyOf([k]))]));
    try { await api("/api/settings", { body: bodyOf(keys), keepalive: true }); } catch { return false; }
    for (const k of keys) if (JSON.stringify(bodyOf([k])) === sent[k]) unsaved.delete(k);   // changed meanwhile: its own save follows
    return true;
  });
  queue = run;
  return run;
}

export function setMode(mode) {
  prefs.mode = mode;
  localStorage.setItem(MODE_KEY, mode);
  // the first "Atur sendiri" starts from what is on the chart now
  if (mode === "custom" && !customLayers()) localStorage.setItem(LAYERS_KEY, JSON.stringify(prefs.layers));
  prefs.layers = { ...(LAYER_MODES[mode] || customLayers()) };
  return save(VIEW);
}

export function toggleLayer(name) {
  prefs.layers[name] = !prefs.layers[name];
  localStorage.setItem(LAYERS_KEY, JSON.stringify(prefs.layers));
  return save(VIEW);
}

export function setSizing(key, value) {
  prefs.sizing[key] = value;
  localStorage.setItem(SIZING_KEY, JSON.stringify(prefs.sizing));
  return save(key);
}

/** Takes over the choices of the server, except the ones still to be saved: those are sent (again). When the server
 *  has none yet, the ones made on this device before go up. Resolves to false when the server cannot be reached. */
export function syncPrefs() {
  const run = queue.then(async () => {
    let s;
    try { s = await api("/api/settings"); } catch { return false; }   // keep the local copy
    if (!s.cycle_view) {
      if (localStorage.getItem(MODE_KEY) || localStorage.getItem(LAYERS_KEY)) unsaved.add(VIEW);
    } else if (!unsaved.has(VIEW)) {
      localStorage.setItem(MODE_KEY, s.cycle_view.mode);
      if (Object.keys(s.cycle_view.layers).length) localStorage.setItem(LAYERS_KEY, JSON.stringify(s.cycle_view.layers));
      prefs.mode = loadMode();
      prefs.layers = { ...(LAYER_MODES[prefs.mode] || customLayers() || LAYER_DEFAULT) };
    }
    if (s.cycle_sizing) {
      for (const [k, v] of Object.entries(s.cycle_sizing)) if (!unsaved.has(k)) prefs.sizing[k] = v;
      localStorage.setItem(SIZING_KEY, JSON.stringify(prefs.sizing));
    } else if (stored(SIZING_KEY)) for (const k of Object.keys(prefs.sizing)) unsaved.add(k);
    return true;
  });
  queue = run;
  return run.then((ok) => { if (ok && unsaved.size) save(...unsaved); return ok; });
}
