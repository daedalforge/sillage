import { describe, it, expect } from "vitest";
import {
  FINANCE_NAV_GROUPS,
  WORKSPACE_HOME_VIEW,
  workspaceOf,
  navGroupsForWorkspace,
} from "./navigation";

describe("workspaceOf", () => {
  it("returns finance for finance views including finance-settings", () => {
    expect(workspaceOf("dashboard")).toBe("finance");
    expect(workspaceOf("operations")).toBe("finance");
    expect(workspaceOf("budgets")).toBe("finance");
    expect(workspaceOf("categories")).toBe("finance");
    expect(workspaceOf("finance-settings")).toBe("finance");
  });

  it("returns settings for global application settings", () => {
    expect(workspaceOf("settings")).toBe("settings");
  });
});

describe("WORKSPACE_HOME_VIEW", () => {
  it("maps each workspace to its root view", () => {
    expect(WORKSPACE_HOME_VIEW.finance).toBe("dashboard");
    expect(WORKSPACE_HOME_VIEW.settings).toBe("settings");
  });
});

describe("navGroupsForWorkspace", () => {
  it("returns FINANCE_NAV_GROUPS with finance-settings (and without global settings)", () => {
    const groups = navGroupsForWorkspace("finance");
    expect(groups).toBe(FINANCE_NAV_GROUPS);
    const items = groups.flatMap((g) => g.items);
    expect(items).toContain("dashboard");
    expect(items).toContain("finance-settings");
    expect(items).not.toContain("settings");
  });

  it("returns empty groups for settings workspace", () => {
    expect(navGroupsForWorkspace("settings")).toEqual([]);
  });
});
