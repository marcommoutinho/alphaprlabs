import { describe, expect, it } from "vitest";
import { activeKey, businessItems, isUnder, tabsFor } from "@/lib/alpha/nav";

const labels = (items: readonly { label: string }[]) => items.map((item) => item.label);

describe("app shell navigation (Signal)", () => {
  it("Today and Cycles lead the dock and only admins get Business in More", () => {
    expect(labels(tabsFor("researcher"))).toEqual(["Today", "Cycles", "Progress", "Library", "Vials and supplies", "Supply alerts", "Me"]);
    expect(labels(tabsFor("admin"))).toEqual(["Today", "Cycles", "Progress", "Library", "Vials and supplies", "Supply alerts", "Me", "Business"]);
  });

  it("provides five destinations inside Business", () => {
    expect(labels(businessItems())).toEqual(["Overview", "Stock", "Ledger", "Library", "People"]);
  });

  it("maps each destination to an existing route", () => {
    const hrefs = Object.fromEntries(
      [...tabsFor("admin"), ...businessItems()].map((item) => [item.key, item.href]),
    );
    expect(hrefs).toEqual({
      today: "/app/today",
      cycles: "/app/cycles",
      progress: "/app/progress",
      business: "/admin/business",
      me: "/app/me",
      supplies: "/app/supplies",
      "supply-alerts": "/app/supplies/alerts",
      library: "/app/library",
      overview: "/admin/business",
      stock: "/admin/inventory",
      ledger: "/admin/ledger",
      "admin-library": "/admin/library",
      people: "/admin/people",
    });
  });

  it("the current tab owns its sub-screens; Me owns the researcher's own pages on the phone", () => {
    const researcher = tabsFor("researcher");
    expect(activeKey(researcher, "/app/today")).toBe("today");
    expect(activeKey(researcher, "/app/cycles/abc/edit")).toBe("cycles");
    expect(activeKey(researcher, "/app/calculator")).toBe("cycles");
    expect(activeKey(researcher, "/app/library/peptides/x")).toBe("library");
    expect(activeKey(researcher, "/app/supplies")).toBe("supplies");
    expect(activeKey(researcher, "/app/supplies/alerts")).toBe("supply-alerts");
    for (const path of ["/app/me", "/app/notifications", "/app/supplements"]) {
      expect(activeKey(researcher, path)).toBe("me");
    }
    expect(activeKey(researcher, "/app/todays")).toBeNull();

    const admin = tabsFor("admin");
    for (const path of ["/admin/business", "/admin/sales", "/admin/inventory/purchase", "/admin/templates", "/admin/support/1"]) {
      expect(activeKey(admin, path)).toBe("business");
    }
    expect(activeKey(admin, "/app/library")).toBe("library");
  });

  it("Business destinations own their pages", () => {
    const business = businessItems();
    expect(activeKey(business, "/admin/business")).toBe("overview");
    expect(activeKey(business, "/admin/business/export")).toBe("overview");
    expect(activeKey(business, "/admin/ledger/outside")).toBe("ledger");
    expect(activeKey(business, "/admin/sales/outside")).toBe("ledger");
    expect(activeKey(business, "/admin/inventory/abc")).toBe("stock");
    expect(activeKey(business, "/admin/templates")).toBe("admin-library");
    expect(activeKey(business, "/admin/support/abc")).toBe("people");
    expect(activeKey(business, "/admin/design")).toBeNull();
  });

  it("Overview owns Business and Ledger owns Sales (V5): one current item, whatever was chosen", () => {
    const items = businessItems();
    expect(activeKey(items, "/admin/business")).toBe("overview");
    expect(activeKey(items, "/admin/business", "ledger")).toBe("overview");
    expect(activeKey(items, "/admin/sales")).toBe("ledger");
    expect(activeKey(items, "/admin/ledger")).toBe("ledger");
    expect(activeKey(items, "/admin/sales", "overview")).toBe("ledger");
    expect(activeKey(items, "/admin/sales/outside")).toBe("ledger");
    expect(activeKey(items, "/admin/ledger/outside")).toBe("ledger");
    // A choice that doesn't own the page is ignored.
    expect(activeKey(items, "/admin/inventory", "ledger")).toBe("stock");
  });

  it("V7 screens and their old addresses belong to Library and People", () => {
    const business = businessItems();
    for (const path of ["/admin/library", "/admin/library/templates", "/admin/library/peptides/new", "/admin/templates"]) {
      expect(activeKey(business, path)).toBe("admin-library");
    }
    for (const path of ["/admin/people", "/admin/people/abc", "/admin/invitations", "/admin/support/abc"]) {
      expect(activeKey(business, path)).toBe("people");
    }
  });

  it("isUnder matches a path and its sub-paths only", () => {
    expect(isUnder("/app/today", "/app/today")).toBe(true);
    expect(isUnder("/app/today/x", "/app/today")).toBe(true);
    expect(isUnder("/app/todayx", "/app/today")).toBe(false);
  });
});
