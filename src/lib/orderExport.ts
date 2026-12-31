import { formatMoney, plural } from "./domain";
import { basePriceLabel, packQuantityLabel } from "./shopping";
import { isDiscretePackUnit } from "./units";
import type { ShoppingOrderKind } from "./types";
import type { WeeklyOrderSummary, WeeklyOrderStoreGroup } from "./shoppingOrder";
import { renderOrderPng } from "./orderExportImage";

export type OrderExportFormat = "pdf" | "png" | "text";

export interface OrderExportFile {
  format: OrderExportFormat;
  filename: string;
  mime: string;
  bytes: Uint8Array;
}

const EXTENSIONS: Record<OrderExportFormat, string> = {
  pdf: "pdf",
  png: "png",
  text: "txt",
};

const MIME_TYPES: Record<OrderExportFormat, string> = {
  pdf: "application/pdf",
  png: "image/png",
  text: "text/plain;charset=utf-8",
};

function safeDatePart(startDate: string): string {
  const cleaned = startDate.replace(/[^0-9A-Za-z_-]/g, "");
  return cleaned || "date";
}

export function orderExportFilename(
  startDate: string,
  format: OrderExportFormat
): string {
  return `bon-de-commande-${safeDatePart(startDate)}.${EXTENSIONS[format]}`;
}

function itemPriceLabel(
  unitPrice: number | null,
  unit: string
): string {
  if (unitPrice === null) return "prix inconnu";
  if (!isDiscretePackUnit(unit)) return basePriceLabel(unitPrice, unit);
  return `${formatMoney(unitPrice, 2)} / ${unit}`;
}

function groupSummaryLabel(group: WeeklyOrderStoreGroup): string {
  const count = `${group.items.length} ${plural(group.items.length, "article", "articles")}`;
  const total =
    group.unpriced > 0
      ? `${formatMoney(group.total, 2)} + ${group.unpriced} sans prix`
      : formatMoney(group.total, 2);
  if (group.discount > 0) {
    return `${count} · sous-total ${formatMoney(group.subtotal, 2)} − remise ${formatMoney(group.discount, 2)} = ${total}`;
  }
  return `${count} · ${total}`;
}

export function buildOrderText(
  order: WeeklyOrderSummary,
  rangeLabel: string,
  validated = false,
  kind: ShoppingOrderKind = "purchase"
): string {
  const isReturn = kind === "return";
  const lines = [
    `${isReturn ? "Bon de retour" : "Bon de commande"} — ${rangeLabel}`,
    isReturn
      ? validated
        ? "Retour validé"
        : "Retour non validé"
      : validated
        ? "7 jours · Bon validé"
        : "7 jours · Bon non validé",
    "",
  ];

  if (order.rows.length === 0) {
    lines.push(
      isReturn
        ? "Aucun article à retourner sur cette période."
        : "Aucun article à commander sur cette période."
    );
  } else {
    for (const group of order.groups) {
      lines.push(`${group.store} — ${groupSummaryLabel(group)}`);
      for (const item of group.items) {
        const price = itemPriceLabel(item.unitPrice, item.unit);
        const cost =
          item.unitPrice === null ? "" : ` — ${formatMoney(item.cost, 2)}`;
        lines.push(
          `[ ] ${item.product.name} : ${packQuantityLabel(
            item.quantity,
            item.unit,
            item.unitPlural,
            item.netQuantity,
            item.netUnit
          )} (${price}${cost})`
        );
      }
      if (group.discount > 0) {
        lines.push(
          `Remise sur ${group.store} : −${formatMoney(group.discount, 2)} (sous-total ${formatMoney(group.subtotal, 2)})`
        );
      }
      lines.push("");
    }

    lines.push(`Total : ${formatMoney(order.total, 2)}`);
    if (order.unpriced > 0) {
      lines.push(
        `${order.unpriced} produit${order.unpriced > 1 ? "s" : ""} sans prix connu${
          order.unpriced > 1 ? " ne sont pas comptés" : " n’est pas compté"
        } dans le total.`
      );
    }
  }

  lines.push(
    isReturn
      ? validated
        ? "Retour validé — les articles ont été retirés du stock et remboursés."
        : "Les lignes restent modifiables dans Sillage jusqu’à la validation."
      : validated
        ? "Bon validé — les achats ont été enregistrés dans le stock."
        : "Les lignes restent modifiables dans Sillage jusqu’à la validation."
  );
  return lines.join("\n");
}

/* -------------------------------------------------------------------------- */
/* PDF                                                                        */
/* -------------------------------------------------------------------------- */

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 42;
const CONTENT_BOTTOM = 58;
const BODY_SIZE = 9.5;
const BODY_LINE = 13;
const TEXT_X = MARGIN + 16;
const PRICE_RIGHT = PAGE_WIDTH - MARGIN - 100;
const TOTAL_RIGHT = PAGE_WIDTH - MARGIN;
const TEXT_WIDTH = PRICE_RIGHT - TEXT_X - 12;
const FOOTER_BASELINE = 30;
const FOOTER_LINE_Y = 44;

const WIN_ANSI_EXTRA: Record<string, number> = {
  "\u20ac": 0x80,
  "\u201a": 0x82,
  "\u0192": 0x83,
  "\u201e": 0x84,
  "\u2026": 0x85,
  "\u2020": 0x86,
  "\u2021": 0x87,
  "\u02c6": 0x88,
  "\u2030": 0x89,
  "\u0160": 0x8a,
  "\u2039": 0x8b,
  "\u0152": 0x8c,
  "\u017d": 0x8e,
  "\u2018": 0x91,
  "\u2019": 0x92,
  "\u201c": 0x93,
  "\u201d": 0x94,
  "\u2022": 0x95,
  "\u2013": 0x96,
  "\u2014": 0x97,
  "\u02dc": 0x98,
  "\u2122": 0x99,
  "\u0161": 0x9a,
  "\u203a": 0x9b,
  "\u0153": 0x9c,
  "\u017e": 0x9e,
  "\u0178": 0x9f,
  "\u202f": 0x20,
  "\u2192": 0x20,
  "\u2212": 0x2d,
};

function encodeWinAnsi(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13) {
      bytes.push(0x20);
      continue;
    }
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
      continue;
    }
    const mapped = WIN_ANSI_EXTRA[character];
    if (mapped !== undefined) {
      bytes.push(mapped);
      continue;
    }
    if (code >= 0xa0 && code <= 0xff) {
      bytes.push(code);
      continue;
    }
    bytes.push(0x3f);
  }
  return bytes;
}

function pdfString(text: string): string {
  const bytes = encodeWinAnsi(text.replace(/\s+/g, " "));
  let value = "(";
  for (const byte of bytes) {
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      value += `\\${String.fromCharCode(byte)}`;
    } else {
      value += String.fromCharCode(byte);
    }
  }
  return `${value})`;
}

function pdfTextWidth(text: string, size: number, bold = false): number {
  return text.length * size * (bold ? 0.6 : 0.55);
}

function wrapPdfText(
  text: string,
  size: number,
  maxWidth: number,
  bold = false
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (pdfTextWidth(candidate, size, bold) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    let rest = word;
    while (
      pdfTextWidth(rest, size, bold) > maxWidth &&
      rest.length > 1
    ) {
      let cut = rest.length - 1;
      while (
        cut > 1 &&
        pdfTextWidth(rest.slice(0, cut), size, bold) > maxWidth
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

function number(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

class PdfBuilder {
  private pages: string[][] = [];
  private current: string[] = [];
  private y = 0;

  constructor(
    private readonly rangeLabel: string,
    private readonly validated = false
  ) {}

  private startPage(): void {
    this.current = [];
    this.pages.push(this.current);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private pushText(
    page: string[],
    text: string,
    x: number,
    baseline: number,
    size: number,
    bold = false,
    align: "left" | "right" = "left"
  ): void {
    const width = pdfTextWidth(text, size, bold);
    const drawX = align === "right" ? x - width : x;
    page.push(
      `BT ${bold ? "/F2" : "/F1"} ${number(size)} Tf 1 0 0 1 ${number(drawX)} ${number(baseline)} Tm ${pdfString(text)} Tj ET`
    );
  }

  private pushLine(page: string[], y: number): void {
    page.push(
      `q 0.6 w ${MARGIN} ${number(y)} m ${PAGE_WIDTH - MARGIN} ${number(y)} l S Q`
    );
  }

  private pushCheckbox(page: string[], baseline: number): void {
    page.push(
      `q 0.7 w ${MARGIN} ${number(baseline - 2)} 8 8 re S Q`
    );
  }

  private text(
    text: string,
    size: number,
    bold = false,
    align: "left" | "right" = "left",
    x = MARGIN
  ): void {
    this.pushText(this.current, text, x, this.y, size, bold, align);
  }

  private pageBreak(continueGroup?: WeeklyOrderStoreGroup): void {
    this.startPage();
    this.pushText(
      this.current,
      `Bon de commande — ${this.rangeLabel} (suite)`,
      MARGIN,
      this.y,
      11,
      true
    );
    this.y -= 20;
    if (continueGroup) this.drawGroupHeader(continueGroup, true);
  }

  private drawGroupHeader(
    group: WeeklyOrderStoreGroup,
    continuation: boolean
  ): void {
    const storeText = continuation ? `${group.store} (suite)` : group.store;
    const meta = groupSummaryLabel(group);
    const storeWidth = pdfTextWidth(storeText, 11, true);
    const metaWidth = pdfTextWidth(meta, 9);

    if (storeWidth + metaWidth + 16 <= PAGE_WIDTH - MARGIN * 2) {
      this.text(storeText, 11, true);
      this.text(meta, 9, false, "right", PAGE_WIDTH - MARGIN);
      this.y -= 8;
    } else {
      this.text(storeText, 11, true);
      this.y -= 13;
      this.text(meta, 9, false, "right", PAGE_WIDTH - MARGIN);
      this.y -= 8;
    }
    this.pushLine(this.current, this.y);
    this.y -= 10;
  }

  private drawItem(group: WeeklyOrderStoreGroup, index: number): void {
    const item = group.items[index];
    const label = `${item.product.name} : ${packQuantityLabel(
      item.quantity,
      item.unit,
      item.unitPlural,
      item.netQuantity,
      item.netUnit
    )}`;
    const lines = wrapPdfText(label, BODY_SIZE, TEXT_WIDTH);
    const price = itemPriceLabel(item.unitPrice, item.unit);
    const cost =
      item.unitPrice === null ? "—" : formatMoney(item.cost, 2);

    if (this.y - lines.length * BODY_LINE - 2 < CONTENT_BOTTOM) {
      this.pageBreak(group);
    }

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      if (lineIndex === 0) this.pushCheckbox(this.current, this.y);
      this.pushText(
        this.current,
        lines[lineIndex],
        TEXT_X,
        this.y,
        BODY_SIZE
      );
      if (lineIndex === 0) {
        this.pushText(
          this.current,
          price,
          PRICE_RIGHT,
          this.y,
          8.5,
          false,
          "right"
        );
        this.pushText(
          this.current,
          cost,
          TOTAL_RIGHT,
          this.y,
          BODY_SIZE,
          false,
          "right"
        );
      }
      this.y -= BODY_LINE;
    }
    this.y -= 2;
  }

  private drawDiscount(group: WeeklyOrderStoreGroup): void {
    if (group.discount <= 0) return;
    if (this.y - BODY_LINE - 2 < CONTENT_BOTTOM) {
      this.pageBreak(group);
    }
    this.pushText(
      this.current,
      `Remise sur l’enseigne (sous-total ${formatMoney(group.subtotal, 2)})`,
      MARGIN,
      this.y,
      BODY_SIZE
    );
    this.pushText(
      this.current,
      `−${formatMoney(group.discount, 2)}`,
      TOTAL_RIGHT,
      this.y,
      BODY_SIZE,
      false,
      "right"
    );
    this.y -= BODY_LINE + 2;
  }

  build(order: WeeklyOrderSummary): Uint8Array {
    this.startPage();
    this.text("Bon de commande", 18, true);
    this.y -= 24;
    this.text(this.rangeLabel, 11);
    this.y -= 17;
    this.text(this.validated ? "7 jours · Bon validé" : "7 jours · Bon non validé", 9.5);
    this.y -= 26;

    if (order.rows.length === 0) {
      this.text("Aucun article à commander sur cette période.", 10);
      this.y -= 18;
    } else {
      for (const group of order.groups) {
        const firstItem = group.items[0];
        const firstLabel = firstItem
          ? `${firstItem.product.name} : ${packQuantityLabel(
              firstItem.quantity,
              firstItem.unit,
              firstItem.unitPlural,
              firstItem.netQuantity,
              firstItem.netUnit
            )}`
          : "";
        const firstLines = firstLabel
          ? wrapPdfText(firstLabel, BODY_SIZE, TEXT_WIDTH).length
          : 1;
        const sameLine =
          pdfTextWidth(group.store, 11, true) +
            pdfTextWidth(groupSummaryLabel(group), 9) +
            16 <=
          PAGE_WIDTH - MARGIN * 2;
        const headerHeight = sameLine ? 18 : 31;
        if (
          this.y - (headerHeight + firstLines * BODY_LINE + 2) <
          CONTENT_BOTTOM
        ) {
          this.pageBreak();
        }
        this.drawGroupHeader(group, false);
        for (let index = 0; index < group.items.length; index += 1) {
          this.drawItem(group, index);
        }
        this.drawDiscount(group);
        this.y -= 8;
      }

      if (this.y - 36 < CONTENT_BOTTOM) this.pageBreak();
      this.pushLine(this.current, this.y);
      this.y -= 18;
      this.text("Total", 11, true);
      this.text(formatMoney(order.total, 2), 13, true, "right", PAGE_WIDTH - MARGIN);
      this.y -= 22;

      if (order.unpriced > 0) {
        const warning =
          `${order.unpriced} produit${order.unpriced > 1 ? "s" : ""} sans prix connu` +
          `${order.unpriced > 1 ? " ne sont pas comptés" : " n’est pas compté"} dans le total.`;
        for (const line of wrapPdfText(
          warning,
          9,
          PAGE_WIDTH - MARGIN * 2
        )) {
          if (this.y - 12 < CONTENT_BOTTOM) this.pageBreak();
          this.text(line, 9);
          this.y -= 12;
        }
      }
    }

    const footer = this.validated
      ? "Bon validé — les achats ont été enregistrés dans le stock."
      : "Bon non validé — les lignes restent modifiables dans Sillage jusqu’à la validation.";
    const pageCount = this.pages.length;
    for (let index = 0; index < pageCount; index += 1) {
      const page = this.pages[index];
      this.pushLine(page, FOOTER_LINE_Y);
      this.pushText(page, footer, MARGIN, FOOTER_BASELINE, 8);
      this.pushText(
        page,
        `${index + 1} / ${pageCount}`,
        PAGE_WIDTH - MARGIN,
        FOOTER_BASELINE,
        8,
        false,
        "right"
      );
    }

    const objects: string[] = [];
    const setObject = (id: number, body: string): void => {
      objects[id - 1] = body;
    };

    setObject(1, "<< /Type /Catalog /Pages 2 0 R >>");
    setObject(
      3,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
    );
    setObject(
      4,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
    );

    let nextId = 5;
    const pageIds: number[] = [];
    for (const page of this.pages) {
      const content = page.join("\n");
      const contentId = nextId;
      nextId += 1;
      const pageId = nextId;
      nextId += 1;
      setObject(
        contentId,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
      );
      setObject(
        pageId,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    }
    setObject(
      2,
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`
    );

    let pdf = `%PDF-1.4\n%\xE2\xE3\xCF\xD3\n`;
    const offsets: number[] = [];
    for (let index = 0; index < objects.length; index += 1) {
      offsets[index] = pdf.length;
      pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
    }

    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets) {
      pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    const bytes = new Uint8Array(pdf.length);
    for (let index = 0; index < pdf.length; index += 1) {
      bytes[index] = pdf.charCodeAt(index) & 0xff;
    }
    return bytes;
  }
}

export function buildOrderPdf(
  order: WeeklyOrderSummary,
  rangeLabel: string,
  validated = false
): Uint8Array {
  return new PdfBuilder(rangeLabel, validated).build(order);
}

/* -------------------------------------------------------------------------- */
/* PNG et assemblage                                                          */
/* -------------------------------------------------------------------------- */

export async function buildOrderPng(
  order: WeeklyOrderSummary,
  rangeLabel: string,
  validated = false
): Promise<Uint8Array> {
  return renderOrderPng(order, rangeLabel, validated);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x4000;
  let binary = "";
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    let part = "";
    for (const byte of chunk) part += String.fromCharCode(byte);
    binary += part;
  }
  return btoa(binary);
}

export async function buildOrderExportFile(
  order: WeeklyOrderSummary,
  startDate: string,
  rangeLabel: string,
  format: OrderExportFormat,
  validated = false
): Promise<OrderExportFile> {
  const filename = orderExportFilename(startDate, format);
  const mime = MIME_TYPES[format];
  if (format === "pdf") {
    return {
      format,
      filename,
      mime,
      bytes: buildOrderPdf(order, rangeLabel, validated),
    };
  }
  if (format === "png") {
    return {
      format,
      filename,
      mime,
      bytes: await buildOrderPng(order, rangeLabel, validated),
    };
  }
  return {
    format,
    filename,
    mime,
    bytes: new TextEncoder().encode(buildOrderText(order, rangeLabel, validated)),
  };
}
