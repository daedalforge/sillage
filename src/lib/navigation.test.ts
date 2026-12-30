import { describe, it, expect } from "vitest";
import {
  FINANCE_NAV_GROUPS,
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

  it("returns shopping for shopping views", () => {
    expect(workspaceOf("shopping")).toBe("shopping");
    expect(workspaceOf("shopping-menus")).toBe("shopping");
    expect(workspaceOf("shopping-stock")).toBe("shopping");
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

  it("returns SHOPPING_NAV_GROUPS for shopping", () => {
    const groups = navGroupsForWorkspace("shopping");
    expect(groups).toBe(SHOPPING_NAV_GROUPS);
    expect(groups).toHaveLength(2);
    expect(groups[0].label).toBe("Planifier & acheter");
  });

  it("returns empty groups for global home and settings workspaces", () => {
    expect(navGroupsForWorkspace("home")).toEqual([]);
    expect(navGroupsForWorkspace("settings")).toEqual([]);
  });
});
