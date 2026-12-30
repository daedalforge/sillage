import { describe, expect, it } from "vitest";
import {
  buildOrderExportFile,
  buildOrderPdf,
  buildOrderText,
  bytesToBase64,
  orderExportFilename,
} from "./orderExport";
import { layoutOrderPng } from "./orderExportImage";
import type { WeeklyOrderRow, WeeklyOrderSummary } from "./shoppingOrder";

function row(
  overrides: Partial<WeeklyOrderRow> & { productName: string; id: number }
): WeeklyOrderRow {
  const product = {
    id: overrides.id,
    name: overrides.productName,
    category: "food" as const,
    description: "",
  };
  return {
    stock: 0,
    usage: 2,
    need: 2,
    quantity: 2,
    store: "Carrefour Market",
    unitPrice: 1.25,
    prices: [],
    cost: 2.5,
    added: false,
    baseUnit: "L",
    brand: "",
    unit: "L",
    unitPlural: "L",
    netQuantity: 1,
    netUnit: "L",
    ...overrides,
    product,
  };
}

function order(rows: WeeklyOrderRow[]): WeeklyOrderSummary {
  const byStore = new Map<string, WeeklyOrderRow[]>();
  for (const item of rows) {
    const key = item.store ?? "Enseigne à définir";
    const list = byStore.get(key) ?? [];
    list.push(item);
    byStore.set(key, list);
  }
  const groups = [...byStore.entries()].map(([store, items]) => ({
    store,
    items,
    subtotal: Math.round(items.reduce((sum, item) => sum + item.cost, 0) * 100) / 100,
    discount: 0,
    total: Math.round(items.reduce((sum, item) => sum + item.cost, 0) * 100) / 100,
    unpriced: items.filter((item) => item.unitPrice === null).length,
  }));
  return {
    startDate: "2026-12-28",
    endDate: "2027-01-03",
    rows,
    groups,
    total: Math.round(rows.reduce((sum, item) => sum + item.cost, 0) * 100) / 100,
    itemCount: rows.length,
    storeCount: groups.length,
    unpriced: rows.filter((item) => item.unitPrice === null).length,
  };
}

function latin1(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
}

const sample = order([
  row({ id: 1, productName: "Lait demi-écrémé" }),
  row({ id: 2, productName: "Pommes", store: "Biocoop", unitPrice: null, cost: 0 }),
]);

describe("export du bon de commande", () => {
  it("nomme les fichiers selon la date et le format", () => {
    expect(orderExportFilename("2026-12-28", "pdf")).toBe(
      "bon-de-commande-2026-12-28.pdf"
    );
    expect(orderExportFilename("2026-12-28", "png")).toBe(
      "bon-de-commande-2026-12-28.png"
    );
    expect(orderExportFilename("2026-12-28", "text")).toBe(
      "bon-de-commande-2026-12-28.txt"
    );
  });

  it("produit un texte lisible, groupé par enseigne et non validé", () => {
    const text = buildOrderText(sample, "28 décembre 2026 – 3 janvier 2027");
    expect(text).toContain("Bon de commande — 28 décembre 2026 – 3 janvier 2027");
    expect(text).toContain("7 jours · Bon non validé");
    expect(text).toContain("Carrefour Market — 1 article");
    expect(text).toContain("[ ] Lait demi-écrémé : 2 L");
    expect(text).toContain("1,25");
    expect(text).toContain("Total : 2,50");
    expect(text).toContain("Biocoop — 1 article");
    expect(text).toContain("[ ] Pommes : 2 L (prix inconnu)");
    expect(text).toContain("1 produit sans prix connu");
    expect(text).toContain(
      "Les lignes restent modifiables dans Sillage jusqu’à la validation."
    );
  });

  it("gère un bon vide", () => {
    const text = buildOrderText(order([]), "semaine vide");
    expect(text).toContain("Aucun article à commander sur cette période.");
    expect(text).not.toContain("Total :");
  });

  it("distingue un bon validé dans le texte exporté", () => {
    const text = buildOrderText(sample, "28 décembre 2026 – 3 janvier 2027", true);
    expect(text).toContain("7 jours · Bon validé");
    expect(text).not.toContain("Bon non validé");
    expect(text).toContain(
      "Bon validé — les achats ont été enregistrés dans le stock."
    );
    expect(text).not.toContain("restent modifiables");
  });

  it("génère un PDF valide avec accents et structure xref", () => {
    const bytes = buildOrderPdf(sample, "28 décembre 2026 – 3 janvier 2027");
    const pdf = latin1(bytes);
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.endsWith("%%EOF\n")).toBe(true);
    expect(pdf).toContain("/Encoding /WinAnsiEncoding");
    expect(pdf).toContain("Carrefour Market");
    expect(pdf).toContain("Biocoop");
    expect(pdf).toContain("Lait demi-");
    expect(pdf).toContain("Total");
    expect(pdf).toContain("Bon non valid");
    expect(pdf).toContain("\xE9");

    const startXref = /startxref\n(\d+)\n%%EOF\n$/.exec(pdf);
    expect(startXref).not.toBeNull();
    const xrefOffset = Number(startXref?.[1]);
    expect(pdf.slice(xrefOffset, xrefOffset + 4)).toBe("xref");

    const xref = pdf.slice(xrefOffset);
    const lines = xref.split("\n");
    const firstEntry = lines[3];
    expect(firstEntry).toMatch(/^\d{10} 00000 n $/);
    const firstOffset = Number(firstEntry.slice(0, 10));
    expect(pdf.slice(firstOffset, firstOffset + 8)).toBe("1 0 obj\n");
  });

  it("pagine les bons longs", () => {
    const rows = Array.from({ length: 80 }, (_, index) =>
      row({
        id: index + 1,
        productName: `Produit un peu long numéro ${index + 1}`,
      })
    );
    const pdf = latin1(buildOrderPdf(order(rows), "période chargée"));
    const pages = pdf.match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
    expect(pdf).toContain("/Count ");
  });

  it("encode les octets en base64", () => {
    expect(bytesToBase64(new Uint8Array([72, 101, 108, 108, 111]))).toBe(
      "SGVsbG8="
    );
    expect(bytesToBase64(new Uint8Array([]))).toBe("");
  });

  it("met en page l’image PNG avec les lignes du bon", () => {
    const layout = layoutOrderPng(sample, "période", (text, size) =>
      text.length * size * 0.55
    );
    const texts = layout.operations
      .filter((operation) => operation.type === "text")
      .map((operation) => operation.text);
    expect(layout.width).toBe(820);
    expect(layout.height).toBeGreaterThan(300);
    expect(texts).toContain("Bon de commande");
    expect(texts.join(" ")).toContain("Lait demi-écrémé");
    expect(texts.join(" ")).toContain("À acheter : 2 L");
    expect(texts.join(" ")).toContain("Total");
    expect(layout.operations.some((operation) => operation.type === "rect")).toBe(true);
  });

  it("assemble les fichiers d’export", async () => {
    const textFile = await buildOrderExportFile(
      sample,
      "2026-12-28",
      "période",
      "text"
    );
    expect(textFile.filename).toBe("bon-de-commande-2026-12-28.txt");
    expect(textFile.mime).toBe("text/plain;charset=utf-8");
    expect(new TextDecoder().decode(textFile.bytes)).toContain(
      "Bon de commande"
    );

    const pdfFile = await buildOrderExportFile(
      sample,
      "2026-12-28",
      "période",
      "pdf"
    );
    expect(pdfFile.filename).toBe("bon-de-commande-2026-12-28.pdf");
    expect(pdfFile.mime).toBe("application/pdf");
    expect(latin1(pdfFile.bytes).startsWith("%PDF-1.4")).toBe(true);
  });
});
