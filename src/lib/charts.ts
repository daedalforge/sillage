import { formatMoney, formatNumber, formatSignedMoney } from "./domain";

export interface LineChartSeries {
  key?: string;
  label?: string;
  values: number[];
  active?: boolean;
}

export interface LineChartTick {
  index: number;
  label: string;
}

export interface LineChartSpec {
  theme?: "light" | "dark";
  series: LineChartSeries[];
  yMin: number;
  yMax: number;
  yTicks: number[];
  xTicks: LineChartTick[];
  pointLabels?: string[];
  area?: boolean;
  points?: boolean;
  endLabels?: boolean;
  interactive?: boolean;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  showYLabels?: boolean;
}

export interface Axis {
  min: number;
  max: number;
  ticks: number[];
}

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

export function makeAxis(values: number[], targetTicks = 4): Axis {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length === 0) {
    return { min: 0, max: 1000, ticks: [0, 250, 500, 750, 1000] };
  }
  let min = Math.min(...finite);
  let max = Math.max(...finite);
  if (Math.abs(max - min) < 0.0001) {
    const pad = Math.max(Math.abs(min) * 0.1, 100);
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const rough = span / Math.max(targetTicks - 1, 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const residual = rough / magnitude;
  const step = (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10) * magnitude;
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = niceMin; value <= niceMax + step * 0.001; value += step) {
    ticks.push(Math.round(value * 100) / 100);
  }
  return { min: niceMin, max: niceMax, ticks };
}

function formatAxisTick(value: number): string {
  if (value === 0) return "0 €";
  if (Math.abs(value) >= 1000) {
    return `${formatNumber(value / 1000, Number.isInteger(value / 1000) ? 0 : 1)} k€`;
  }
  return `${formatNumber(value)} €`;
}

function smoothPath(points: Array<{ x: number; y: number }>): string {
  const count = points.length;
  if (count === 0) return "";
  if (count === 1) return `M ${roundCoord(points[0].x)} ${roundCoord(points[0].y)}`;

  const dx: number[] = [];
  const slopes: number[] = [];
  for (let index = 0; index < count - 1; index += 1) {
    dx[index] = points[index + 1].x - points[index].x;
    slopes[index] = (points[index + 1].y - points[index].y) / dx[index];
  }

  const tangents = new Array<number>(count);
  tangents[0] = slopes[0];
  tangents[count - 1] = slopes[count - 2];
  for (let index = 1; index < count - 1; index += 1) {
    tangents[index] = slopes[index - 1] * slopes[index] <= 0 ? 0 : (slopes[index - 1] + slopes[index]) / 2;
  }
  for (let index = 0; index < count - 1; index += 1) {
    if (slopes[index] === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
    } else {
      const a = tangents[index] / slopes[index];
      const b = tangents[index + 1] / slopes[index];
      const norm = Math.sqrt(a * a + b * b);
      if (norm > 3) {
        const scale = 3 / norm;
        tangents[index] = scale * a * slopes[index];
        tangents[index + 1] = scale * b * slopes[index];
      }
    }
  }

  let path = `M ${roundCoord(points[0].x)} ${roundCoord(points[0].y)}`;
  for (let index = 0; index < count - 1; index += 1) {
    const width = dx[index];
    const cp1x = points[index].x + width / 3;
    const cp1y = points[index].y + (tangents[index] * width) / 3;
    const cp2x = points[index + 1].x - width / 3;
    const cp2y = points[index + 1].y - (tangents[index + 1] * width) / 3;
    path += ` C ${roundCoord(cp1x)} ${roundCoord(cp1y)}, ${roundCoord(cp2x)} ${roundCoord(cp2y)}, ${roundCoord(points[index + 1].x)} ${roundCoord(points[index + 1].y)}`;
  }
  return path;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function drawLineChart(container: HTMLElement, spec: LineChartSpec): void {
  const width = Math.round(container.clientWidth);
  const height = Math.round(container.clientHeight);
  if (width < 20 || height < 20) return;

  const series = spec.series;
  if (!series.length) return;
  const pointCount = series[0].values.length;
  if (!pointCount) {
    container.innerHTML = "";
    return;
  }
  const margin = {
    top: spec.top ?? 10,
    right: spec.right ?? 12,
    bottom: spec.bottom ?? 26,
    left: spec.left ?? 42,
  };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  if (plotWidth <= 0 || plotHeight <= 0) return;

  const yMin = spec.yMin;
  const yMax = spec.yMax;
  const ySpan = Math.max(yMax - yMin, 1);
  const x = (index: number) =>
    margin.left + (pointCount === 1 ? plotWidth / 2 : (index / (pointCount - 1)) * plotWidth);
  const y = (value: number) => margin.top + (1 - (value - yMin) / ySpan) * plotHeight;
  const themeClass = spec.theme === "dark" ? "chart-svg--dark" : "chart-svg--light";
  const activeSeries = series.find((item) => item.active) ?? series[0];

  const parts = [
    `<svg class="chart-svg ${themeClass}" viewBox="0 0 ${width} ${height}" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true" focusable="false">`,
  ];

  for (const tick of spec.yTicks) {
    const yPosition = y(tick);
    parts.push(
      `<line class="chart-grid-line" x1="${roundCoord(margin.left)}" y1="${roundCoord(yPosition)}" x2="${roundCoord(width - margin.right)}" y2="${roundCoord(yPosition)}"></line>`
    );
    if (spec.showYLabels !== false) {
      parts.push(
        `<text class="chart-axis-text" x="${roundCoord(margin.left - 8)}" y="${roundCoord(yPosition)}" text-anchor="end" dominant-baseline="middle">${escapeXml(formatAxisTick(tick))}</text>`
      );
    }
  }

  for (const tick of spec.xTicks) {
    if (tick.index < 0 || tick.index >= pointCount) continue;
    const anchor = tick.index === 0 ? "start" : tick.index === pointCount - 1 ? "end" : "middle";
    parts.push(
      `<text class="chart-axis-text" x="${roundCoord(x(tick.index))}" y="${height - 5}" text-anchor="${anchor}">${escapeXml(tick.label)}</text>`
    );
  }

  if (spec.area) {
    const baseline = y(yMin);
    for (const item of series) {
      if (!item.active) continue;
      const points = item.values.map((value, index) => ({ x: x(index), y: y(value) }));
      const areaPath = `${smoothPath(points)} L ${roundCoord(points[pointCount - 1].x)} ${roundCoord(baseline)} L ${roundCoord(points[0].x)} ${roundCoord(baseline)} Z`;
      parts.push(`<path class="chart-area" d="${areaPath}"></path>`);
    }
  }

  for (const item of series) {
    const points = item.values.map((value, index) => ({ x: x(index), y: y(value) }));
    parts.push(
      `<path class="chart-line${item.active ? " is-active" : " is-muted"}" d="${smoothPath(points)}"></path>`
    );
  }

  if (spec.points !== false) {
    for (const item of series) {
      if (!item.active) continue;
      parts.push(
        `<circle class="chart-point" cx="${roundCoord(x(pointCount - 1))}" cy="${roundCoord(y(item.values[pointCount - 1]))}" r="3.6"></circle>`
      );
    }
  }

  if (spec.endLabels) {
    for (const item of series) {
      if (!item.label) continue;
      const classSuffix = item.active ? " is-active" : " is-muted";
      parts.push(
        `<text class="chart-end-label${classSuffix}" x="${roundCoord(width - margin.right + 8)}" y="${roundCoord(y(item.values[pointCount - 1]))}" text-anchor="start" dominant-baseline="middle">${escapeXml(item.label)}</text>`
      );
    }
  }

  if (spec.interactive !== false && pointCount > 1) {
    parts.push(
      `<line class="chart-crosshair" x1="0" y1="${roundCoord(margin.top)}" x2="0" y2="${roundCoord(height - margin.bottom)}" visibility="hidden"></line>`,
      `<circle class="chart-hover-point" cx="0" cy="0" r="4.8" visibility="hidden"></circle>`
    );
  }

  parts.push("</svg>");
  if (spec.interactive !== false && pointCount > 1) {
    parts.push(
      `<div class="chart-tooltip${spec.theme === "dark" ? " chart-tooltip--dark" : ""}" hidden></div>`
    );
  }
  container.innerHTML = parts.join("");

  if (spec.interactive === false || pointCount <= 1) return;

  const svg = container.querySelector<SVGSVGElement>("svg");
  const crosshair = container.querySelector<SVGLineElement>(".chart-crosshair");
  const hoverDot = container.querySelector<SVGCircleElement>(".chart-hover-point");
  const tooltip = container.querySelector<HTMLDivElement>(".chart-tooltip");
  if (!svg || !crosshair || !hoverDot || !tooltip) return;

  const showAtIndex = (index: number) => {
    const clamped = Math.max(0, Math.min(pointCount - 1, index));
    const value = activeSeries.values[clamped];
    const previous = clamped > 0 ? activeSeries.values[clamped - 1] : null;
    const px = x(clamped);
    const py = y(value);

    crosshair.setAttribute("x1", String(roundCoord(px)));
    crosshair.setAttribute("x2", String(roundCoord(px)));
    crosshair.setAttribute("visibility", "visible");
    hoverDot.setAttribute("cx", String(roundCoord(px)));
    hoverDot.setAttribute("cy", String(roundCoord(py)));
    hoverDot.setAttribute("visibility", "visible");

    const label =
      spec.pointLabels?.[clamped] ??
      spec.xTicks.find((tick) => tick.index === clamped)?.label ??
      `Point ${clamped + 1}`;
    const deltaHtml =
      previous !== null
        ? `<span class="chart-tooltip-delta">${formatSignedMoney(value - previous, 0)}</span>`
        : "";
    tooltip.innerHTML = `<span class="chart-tooltip-label">${escapeXml(label)}</span><strong>${escapeXml(formatMoney(value, 0))}</strong>${deltaHtml}`;
    tooltip.hidden = false;

    const tipWidth = tooltip.offsetWidth || 120;
    const clampedLeft = Math.max(8, Math.min(width - tipWidth - 8, px - tipWidth / 2));
    const topPos = Math.max(4, py - 54);
    tooltip.style.left = `${roundCoord(clampedLeft)}px`;
    tooltip.style.top = `${roundCoord(topPos)}px`;
  };

  const hideTooltip = () => {
    crosshair.setAttribute("visibility", "hidden");
    hoverDot.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  };

  const handleMove = (event: PointerEvent) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((event.clientX - rect.left) / rect.width) * width;
    const ratio = (relX - margin.left) / plotWidth;
    const index = Math.round(ratio * (pointCount - 1));
    showAtIndex(index);
  };

  svg.style.cursor = "crosshair";
  svg.addEventListener("pointermove", handleMove);
  svg.addEventListener("pointerdown", handleMove);
  svg.addEventListener("pointerleave", hideTooltip);
}
