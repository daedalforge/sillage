import { describe, expect, it } from "vitest";
import {
  compatibleUnitChoices,
  convertQuantity,
  isDiscretePackUnit,
  normalizeUnit,
  unitFamily,
  unitsCompatible,
} from "./units";

describe("moteur de conversions d’unités", () => {
  it("normalise et classe les familles d’unités", () => {
    expect(normalizeUnit("Pièces")).toBe("pièce");
    expect(normalizeUnit("PIECE")).toBe("pièce");
    expect(unitFamily("kg")).toBe("mass");
    expect(unitFamily("cl")).toBe("volume");
    expect(unitFamily("pièce")).toBe("count");
    expect(unitFamily("rouleau")).toBe("other");
  });

  it("convertit exactement les masses et les volumes", () => {
    expect(convertQuantity(1.5, "kg", "g")).toEqual({
      value: 1500,
      approximate: false,
    });
    expect(convertQuantity(250, "g", "kg")).toEqual({
      value: 0.25,
      approximate: false,
    });
    expect(convertQuantity(75, "cl", "ml")).toEqual({
      value: 750,
      approximate: false,
    });
    expect(convertQuantity(20, "cl", "L")).toEqual({
      value: 0.2,
      approximate: false,
    });
  });

  it("convertit des pièces en grammes grâce à unitWeightG", () => {
    const egg = { unitWeightG: 55, densityGPerMl: null };
    expect(unitsCompatible("pièce", "g", egg)).toBe(true);
    expect(unitsCompatible("pièce", "g", null)).toBe(false);
    expect(convertQuantity(3, "pièce", "g", egg)).toEqual({
      value: 165,
      approximate: false,
    });
    expect(convertQuantity(110, "g", "pièce", egg)).toEqual({
      value: 2,
      approximate: false,
    });
  });

  it("utilise la densité exacte ou l’approximation optionnelle masse ↔ volume", () => {
    const oliveOil = { unitWeightG: null, densityGPerMl: 0.92 };
    expect(convertQuantity(100, "ml", "g", oliveOil)).toEqual({
      value: 92,
      approximate: false,
    });
    expect(convertQuantity(100, "ml", "g", null)).toBeNull();
    expect(
      convertQuantity(100, "ml", "g", null, { allowApproxDensity: true })
    ).toEqual({
      value: 100,
      approximate: true,
    });
  });

  it("propose les unités compatibles et détecte les conditionnements entiers", () => {
    const egg = { unitWeightG: 55, densityGPerMl: null };
    expect(compatibleUnitChoices("pièce", egg)).toEqual(["pièce", "g", "kg"]);
    expect(isDiscretePackUnit("paquet")).toBe(true);
    expect(isDiscretePackUnit("boîte")).toBe(true);
    expect(isDiscretePackUnit("kg")).toBe(false);
    expect(isDiscretePackUnit("unité")).toBe(false);
  });
});
