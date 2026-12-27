import { describe, expect, it } from "vitest";
import {
  compareVersions,
  isNewerVersion,
  normalizeVersion,
  parseRelease,
} from "./updates";

describe("mises à jour", () => {
  it("normalise les tags de version", () => {
    expect(normalizeVersion("v0.1.2")).toBe("0.1.2");
    expect(normalizeVersion("0.1.2")).toBe("0.1.2");
  });

  it("compare les versions numériques", () => {
    expect(compareVersions("0.1.3", "0.1.2")).toBeGreaterThan(0);
    expect(compareVersions("0.1.2", "0.1.2")).toBe(0);
    expect(compareVersions("0.1.1", "0.1.2")).toBeLessThan(0);
    expect(isNewerVersion("v0.1.3", "0.1.2")).toBe(true);
    expect(isNewerVersion("0.1.2", "0.1.2")).toBe(false);
  });

  it("lit la dernière release GitHub", () => {
    const release = parseRelease({
      tag_name: "v0.1.3",
      name: "Sillage 0.1.3",
      html_url: "https://github.com/daedalforge/sillage/releases/tag/v0.1.3",
      published_at: "2026-12-28T10:00:00Z",
    });
    expect(release).toEqual({
      tag: "v0.1.3",
      version: "0.1.3",
      title: "Sillage 0.1.3",
      url: "https://github.com/daedalforge/sillage/releases/tag/v0.1.3",
      publishedAt: "2026-12-28T10:00:00Z",
    });
  });

  it("refuse une réponse de mise à jour invalide", () => {
    expect(() =>
      parseRelease({
        tag_name: "v0.1.3",
        html_url: "https://example.com/release",
      })
    ).toThrow("Réponse de mise à jour invalide.");
  });
});
