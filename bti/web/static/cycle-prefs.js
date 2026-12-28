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

let queue = Promise.resolve();   // one save after the other, so the last choice wins
/** Resolves to true when the server has it. */
function send(body) {
  const run = queue.then(() => api("/api/settings", { body, keepalive: true })).then(() => true, () => false);
  queue = run;
  return run;
}

export function setMode(mode) {
  prefs.mode = mode;
  localStorage.setItem(MODE_KEY, mode);
  // the first "Atur sendiri" starts from what is on the chart now
  prefs.layers = { ...(LAYER_MODES[mode] || customLayers() || prefs.layers) };
  return saveView();
}

export function toggleLayer(name) {
  prefs.layers[name] = !prefs.layers[name];
  localStorage.setItem(LAYERS_KEY, JSON.stringify(prefs.layers));
  return saveView();
}

const saveView = () => send({ cycle_view: { mode: prefs.mode, layers: customLayers() || {} } });

export function setSizing(key, value) {
  prefs.sizing[key] = value;
  localStorage.setItem(SIZING_KEY, JSON.stringify(prefs.sizing));
  return send({ cycle_sizing: prefs.sizing });
}

/** Takes over the choices of the server. When it has none yet, the ones made on this device before go up. */
export async function syncPrefs() {
  let s;
  try { s = await api("/api/settings"); } catch { return false; }   // keep the local copy
  if (s.cycle_view) {
    localStorage.setItem(MODE_KEY, s.cycle_view.mode);
    if (Object.keys(s.cycle_view.layers).length) localStorage.setItem(LAYERS_KEY, JSON.stringify(s.cycle_view.layers));
    prefs.mode = loadMode();
    prefs.layers = { ...(LAYER_MODES[prefs.mode] || customLayers() || LAYER_DEFAULT) };
  } else if (localStorage.getItem(MODE_KEY) || localStorage.getItem(LAYERS_KEY)) saveView();
  if (s.cycle_sizing) {
    prefs.sizing = { ...s.cycle_sizing };
    localStorage.setItem(SIZING_KEY, JSON.stringify(prefs.sizing));
  } else if (stored(SIZING_KEY)) send({ cycle_sizing: prefs.sizing });
  return true;
}
