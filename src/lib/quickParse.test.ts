import { describe, expect, it } from "vitest";
import { parseQuickTransaction } from "./quickParse";
import type { Category } from "./types";

const categories: Category[] = [
  { id: 1, name: "Alimentation", kind: "expense", color: "#2d7a53", withholding: false },
  { id: 2, name: "Transport", kind: "expense", color: "#3d6e96", withholding: false },
  { id: 3, name: "Divers", kind: "expense", color: "#718077", withholding: false },
  { id: 4, name: "Impôt à la source", kind: "expense", color: "#999999", withholding: true },
  { id: 5, name: "Salaire", kind: "income", color: "#2a684a", withholding: false },
  { id: 6, name: "Freelance", kind: "income", color: "#3c8562", withholding: false },
];

describe("parseQuickTransaction", () => {
  it("parse une dépense avec montant virgule et catégorie préfixe", () => {
    const result = parseQuickTransaction("Boulangerie Landemaine 6,40 #alim", categories);
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("expense");
    expect(result?.label).toBe("Boulangerie Landemaine");
    expect(result?.amount).toBe(6.4);
    expect(result?.category?.id).toBe(1);
  });

  it("parse un revenu avec signe plus et symbole euro", () => {
    const result = parseQuickTransaction("+320€ Mission UI #free", categories);
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("income");
    expect(result?.label).toBe("Mission UI");
    expect(result?.amount).toBe(320);
    expect(result?.category?.id).toBe(6);
  });

  it("attribue la catégorie Divers par défaut sans hashtag", () => {
    const result = parseQuickTransaction("Café 3.50", categories);
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("expense");
    expect(result?.amount).toBe(3.5);
    expect(result?.category?.id).toBe(3);
  });

  it("exclut les catégories de prélèvement sur revenu", () => {
    const result = parseQuickTransaction("Test 50 #impot", categories);
    expect(result?.category?.id).toBe(3);
  });

  it("retourne null sans libellé ou sans montant valide", () => {
    expect(parseQuickTransaction("42,50", categories)).toBeNull();
    expect(parseQuickTransaction("Carrefour", categories)).toBeNull();
    expect(parseQuickTransaction("Carrefour 0", categories)).toBeNull();
  });
});
