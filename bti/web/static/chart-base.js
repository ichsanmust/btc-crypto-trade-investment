// What both charts share: look, Indonesian dates, touch behaviour, and layers drawn on top of the plot.
import { DAY, fmtDay, fmtWib, MONTHS, PALETTE as C, WIB } from "/static/shell.js";

export const LWC = window.LightweightCharts;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Bars are shifted by WIB before they reach the chart, so its times read as UTC here.
function tickText(time, type) {
  const d = new Date(time * 1000);
  if (type === LWC.TickMarkType.Year) return String(d.getUTCFullYear());
  if (type === LWC.TickMarkType.Month) return MONTHS[d.getUTCMonth()];
  if (type === LWC.TickMarkType.DayOfMonth) return String(d.getUTCDate());
  return fmtWib(time - WIB);
}

/** `step()`: seconds per bar now, so daily and longer bars show only the date. */
export function makeChart(host, priceFormatter, step) {
  return LWC.createChart(host, {
    autoSize: true,
    layout: { background: { type: "solid", color: C.bg }, textColor: C.muted, fontFamily: FONT, fontSize: 12 },
    grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
    rightPriceScale: { borderColor: C.line, mode: LWC.PriceScaleMode.Normal },
    timeScale: { borderColor: C.line, timeVisible: true, secondsVisible: false, rightOffset: 6, tickMarkFormatter: tickText },
    // a finger moving up or down scrolls the page; sideways and pinch still move the chart
    handleScroll: { vertTouchDrag: false },
    crosshair: {
      mode: LWC.CrosshairMode.Normal,
      vertLine: { color: C.muted, labelBackgroundColor: C.line },
      horzLine: { color: C.muted, labelBackgroundColor: C.line },
    },
    localization: { priceFormatter, timeFormatter: (t) => (step() >= DAY ? fmtDay(t) : `${fmtDay(t)} ${fmtWib(t - WIB)}`) },
  });
}

export function fitAll(chart) {
  chart.priceScale("right").applyOptions({ autoScale: true });
  chart.timeScale().fitContent();
}

/** Keeps a layer over the plot only: the axes change width with the numbers on them. */
export function fitLayer(chart, ...layers) {
  for (const n of layers) {
    n.style.right = `${chart.priceScale("right").width()}px`;
    n.style.bottom = `${chart.timeScale().height()}px`;
  }
}

/** Puts the tooltip beside a point, inside the chart: above it when there is room, else below. */
export function placeTip(tip, host, x, y) {
  tip.style.left = `${Math.max(8, Math.min(x + 14, host.clientWidth - tip.offsetWidth - 8))}px`;
  const above = y - tip.offsetHeight - 14;
  tip.style.top = `${above >= 8 ? above : Math.max(8, Math.min(y + 16, host.clientHeight - tip.offsetHeight - 8))}px`;
}
