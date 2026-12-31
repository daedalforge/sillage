import { describe, it, expect } from "vitest";
import {
  FINANCE_NAV_GROUPS,
  NAV_MODULES,
  SHOPPING_NAV_GROUPS,
  WORKSPACE_HOME_VIEW,
  workspaceOf,
  navGroupsForWorkspace,
} from "./navigation";

describe("workspaceOf", () => {
  it("returns home for the global dashboard view", () => {
    expect(workspaceOf("home")).toBe("home");
  });

  it("returns finance for finance views including finance-settings", () => {
    expect(workspaceOf("dashboard")).toBe("finance");
    expect(workspaceOf("operations")).toBe("finance");
    expect(workspaceOf("budgets")).toBe("finance");
    expect(workspaceOf("categories")).toBe("finance");
    expect(workspaceOf("finance-settings")).toBe("finance");
  });

  it("returns shopping for all nutrition views", () => {
    expect(workspaceOf("shopping")).toBe("shopping");
    expect(workspaceOf("shopping-menus")).toBe("shopping");
    expect(workspaceOf("shopping-recipes")).toBe("shopping");
    expect(workspaceOf("shopping-stock")).toBe("shopping");
    expect(workspaceOf("shopping-order")).toBe("shopping");
    expect(workspaceOf("shopping-settings")).toBe("shopping");
  });

  it("returns settings for global application settings", () => {
    expect(workspaceOf("settings")).toBe("settings");
  });
});

describe("WORKSPACE_HOME_VIEW", () => {
  it("maps each workspace to its root view", () => {
    expect(WORKSPACE_HOME_VIEW.home).toBe("home");
    expect(WORKSPACE_HOME_VIEW.finance).toBe("dashboard");
    expect(WORKSPACE_HOME_VIEW.shopping).toBe("shopping");
    expect(WORKSPACE_HOME_VIEW.settings).toBe("settings");
  });
});

describe("navGroupsForWorkspace", () => {
  it("returns FINANCE_NAV_GROUPS with finance-settings (and without global settings)", () => {
    const groups = navGroupsForWorkspace("finance");
    expect(groups).toBe(FINANCE_NAV_GROUPS);
    const items = groups.flatMap((g) => g.items);
    expect(items).toContain("finance-settings");
    expect(items).not.toContain("settings");
  });

  it("returns a single Nutrition group with all 6 entries for shopping", () => {
    const groups = navGroupsForWorkspace("shopping");
    expect(groups).toBe(SHOPPING_NAV_GROUPS);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("Nutrition");
    expect(groups[0].items).toEqual([
      "shopping-menus",
      "shopping-recipes",
      "shopping-stock",
      "shopping",
      "shopping-order",
      "shopping-settings",
    ]);
  });

  it("returns empty groups for global home and settings workspaces", () => {
    expect(navGroupsForWorkspace("home")).toEqual([]);
    expect(navGroupsForWorkspace("settings")).toEqual([]);
  });
});

describe("NAV_MODULES", () => {
  it("exposes Finances and Nutrition modules directly", () => {
    expect(NAV_MODULES.map((m) => m.label)).toEqual(["Finances", "Nutrition"]);
  });
});
