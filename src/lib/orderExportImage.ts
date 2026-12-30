import { formatMoney, plural } from "./domain";
import { basePriceLabel, packQuantityLabel, storeColor } from "./shopping";
import { isDiscretePackUnit } from "./units";
import type { WeeklyOrderSummary } from "./shoppingOrder";

const WIDTH = 820;
const SCALE = 2;
const PADDING = 32;
const FONT_STACK = '"IBM Plex Sans", "Inter", system-ui, sans-serif';
const INK = "#1d2a23";
const MUTED = "#647168";
const LINE = "#dde5df";
const BACKGROUND = "#ffffff";

type Weight = 400 | 500 | 600 | 700;

interface TextOperation {
  type: "text";
  text: string;
  x: number;
  y: number;
  size: number;
  weight: Weight;
  color: string;
  align: "left" | "right";
}

interface RectOperation {
  type: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  fill?: string;
  stroke?: string;
  lineWidth?: number;
}

interface LineOperation {
  type: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  lineWidth: number;
}

type Operation = TextOperation | RectOperation | LineOperation;

type MeasureText = (text: string, size: number, weight: Weight) => number;

export interface OrderPngLayout {
  width: number;
  height: number;
  operations: Operation[];
}

function wrapText(
  text: string,
  size: number,
  weight: Weight,
  maxWidth: number,
  measure: MeasureText
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate, size, weight) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    let rest = word;
    while (measure(rest, size, weight) > maxWidth && rest.length > 1) {
      let cut = rest.length - 1;
      while (
        cut > 1 &&
        measure(rest.slice(0, cut), size, weight) > maxWidth
      ) {
        cut -= 1;
      }
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }

  if (line) lines.push(line);
  return lines.length > 0 ? lines : [""];
}

export function layoutOrderPng(
  order: WeeklyOrderSummary,
  rangeLabel: string,
  measure: MeasureText,
  validated = false
): OrderPngLayout {
  const operations: Operation[] = [];
  const right = WIDTH - PADDING;
  const fullWidth = WIDTH - PADDING * 2;
  let y = PADDING;

  const text = (
    value: string,
    x: number,
    baseline: number,
    size: number,
    weight: Weight = 400,
    color = INK,
    align: "left" | "right" = "left"
  ): void => {
    operations.push({
      type: "text",
      text: value,
      x,
      y: baseline,
      size,
      weight,
      color,
      align,
    });
  };

  const line = (baseline: number): void => {
    operations.push({
      type: "line",
      x1: PADDING,
      y1: baseline,
      x2: right,
      y2: baseline,
      color: LINE,
      lineWidth: 1,
    });
  };

  const rectangle = (
    x: number,
    top: number,
    width: number,
    height: number,
    fill?: string,
    stroke?: string,
    lineWidth = 2
  ): void => {
    operations.push({
      type: "rect",
      x,
      y: top,
      width,
      height,
      fill,
      stroke,
      lineWidth,
    });
  };

  text("Bon de commande", PADDING, y + 30, 30, 700);
  y += 40;
  text(rangeLabel, PADDING, y + 20, 18, 500);
  y += 28;
  text(
    validated ? "7 jours · Bon validé" : "7 jours · Bon non validé",
    PADDING,
    y + 16,
    14,
    400,
    MUTED
  );
  y += 34;

  if (order.rows.length === 0) {
    text("Aucun article à commander sur cette période.", PADDING, y + 18, 17, 400, MUTED);
    y += 46;
  } else {
    for (
      let groupIndex = 0;
      groupIndex < order.groups.length;
      groupIndex += 1
    ) {
      const group = order.groups[groupIndex];
      y += 8;
      rectangle(PADDING, y, 4, 26, storeColor(group.store));
      text(group.store, PADDING + 14, y + 20, 22, 700);
      const meta = `${group.items.length} ${plural(group.items.length, "article", "articles")} · ${
        group.unpriced > 0
          ? `${formatMoney(group.total, 2)} + ${group.unpriced} sans prix`
          : formatMoney(group.total, 2)
      }`;
      text(meta, right, y + 20, 14, 400, MUTED, "right");
      y += 38;

      for (const item of group.items) {
        const priceColumn = 155;
        const labelWidth = fullWidth - 30 - priceColumn;
        const nameLines = wrapText(item.product.name, 19, 600, labelWidth, measure);
        const quantityLines = wrapText(
          `À acheter : ${packQuantityLabel(
            item.quantity,
            item.unit,
            item.unitPlural,
            item.netQuantity,
            item.netUnit
          )}`,
          14,
          400,
          labelWidth,
          measure
        );
        const nameLineHeight = 24;
        const quantityLineHeight = 19;
        const nameBaseline = y + 18;
        rectangle(PADDING, y + 1, 18, 18, undefined, MUTED, 2);

        for (let index = 0; index < nameLines.length; index += 1) {
          text(
            nameLines[index],
            PADDING + 30,
            nameBaseline + index * nameLineHeight,
            19,
            600
          );
        }
        const quantityBaseline =
          nameBaseline + nameLines.length * nameLineHeight + 2;
        for (let index = 0; index < quantityLines.length; index += 1) {
          text(
            quantityLines[index],
            PADDING + 30,
            quantityBaseline + index * quantityLineHeight,
            14,
            400,
            MUTED
          );
        }

        const cost =
          item.unitPrice === null ? "—" : formatMoney(item.cost, 2);
        const priceLabel =
          item.unitPrice === null
            ? "prix inconnu"
            : !isDiscretePackUnit(item.unit)
              ? basePriceLabel(item.unitPrice, item.unit)
              : `${formatMoney(item.unitPrice, 2)} / ${item.unit}`;
        text(cost, right, nameBaseline, 18, 600, INK, "right");
        text(priceLabel, right, nameBaseline + 21, 12, 400, MUTED, "right");

        const bottom =
          quantityBaseline + (quantityLines.length - 1) * quantityLineHeight + 6;
        y = Math.max(y + 46, bottom + 12);
      }

      if (group.discount > 0) {
        y += 2;
        text(
          `Remise sur l’enseigne (sous-total ${formatMoney(group.subtotal, 2)})`,
          PADDING + 30,
          y + 14,
          14,
          400,
          MUTED
        );
        text(
          `−${formatMoney(group.discount, 2)}`,
          right,
          y + 14,
          14,
          500,
          MUTED,
          "right"
        );
        y += 22;
      }

      if (groupIndex < order.groups.length - 1) {
        y += 10;
        line(y);
        y += 16;
      } else {
        y += 12;
      }
    }

    line(y);
    y += 18;
    text("Total", PADDING, y + 24, 24, 600);
    text(formatMoney(order.total, 2), right, y + 24, 26, 700, INK, "right");
    y += 44;

    if (order.unpriced > 0) {
      const warning =
        `${order.unpriced} produit${order.unpriced > 1 ? "s" : ""} sans prix connu` +
        `${order.unpriced > 1 ? " ne sont pas comptés" : " n’est pas compté"} dans le total.`;
      const lines = wrapText(warning, 14, 400, fullWidth, measure);
      for (const entry of lines) {
        text(entry, PADDING, y + 15, 14, 400, MUTED);
        y += 20;
      }
      y += 4;
    }
  }

  y += 10;
  line(y);
  y += 16;
  const footer = validated
    ? "Bon validé — les achats ont été enregistrés dans le stock."
    : "Bon non validé — les lignes restent modifiables dans Sillage jusqu’à la validation.";
  const footerLines = wrapText(footer, 13, 500, fullWidth, measure);
  for (const entry of footerLines) {
    text(entry, PADDING, y + 14, 13, 500, MUTED);
    y += 19;
  }

  y += PADDING;
  return { width: WIDTH, height: Math.ceil(y), operations };
}

export async function renderOrderPng(
  order: WeeklyOrderSummary,
  rangeLabel: string,
  validated = false
): Promise<Uint8Array> {
  if (typeof document === "undefined") {
    throw new Error("L’export image nécessite un navigateur.");
  }
  const canvas = document.createElement("canvas");
  const measureContext = canvas.getContext("2d");
  if (!measureContext) {
    throw new Error("Le rendu de l’image est indisponible.");
  }

  const measure: MeasureText = (value, size, weight) => {
    measureContext.font = `${weight} ${size}px ${FONT_STACK}`;
    return measureContext.measureText(value).width;
  };
  const layout = layoutOrderPng(order, rangeLabel, measure, validated);

  canvas.width = layout.width * SCALE;
  canvas.height = layout.height * SCALE;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Le rendu de l’image est indisponible.");
  }
  context.scale(SCALE, SCALE);
  context.fillStyle = BACKGROUND;
  context.fillRect(0, 0, layout.width, layout.height);
  context.textBaseline = "alphabetic";

  for (const operation of layout.operations) {
    if (operation.type === "text") {
      context.font = `${operation.weight} ${operation.size}px ${FONT_STACK}`;
      context.fillStyle = operation.color;
      context.textAlign = operation.align;
      context.fillText(operation.text, operation.x, operation.y);
    } else if (operation.type === "rect") {
      if (operation.fill) {
        context.fillStyle = operation.fill;
        context.fillRect(
          operation.x,
          operation.y,
          operation.width,
          operation.height
        );
      }
      if (operation.stroke) {
        context.strokeStyle = operation.stroke;
        context.lineWidth = operation.lineWidth ?? 1;
        context.strokeRect(
          operation.x,
          operation.y,
          operation.width,
          operation.height
        );
      }
    } else {
      context.strokeStyle = operation.color;
      context.lineWidth = operation.lineWidth;
      context.beginPath();
      context.moveTo(operation.x1, operation.y1);
      context.lineTo(operation.x2, operation.y2);
      context.stroke();
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (!blob) {
    throw new Error("L’image du bon de commande n’a pas pu être créée.");
  }
  return new Uint8Array(await blob.arrayBuffer());
}
