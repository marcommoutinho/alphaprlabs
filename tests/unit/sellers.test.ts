// Sellers, admin invitations and buyer linking (Marco, 2026-09-27): the A6
// seller rule and options, the link input, the labels and copy, the A7
// "By seller" rows and the admin invitation form, without a database.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SaleDetails, ReceiptLink } from "@/components/records/receipt";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { ToastProvider } from "@/components/alpha/toast";
import {
  LINK_ACCOUNT_REQUIRED,
  SALE_DATE_REQUIRED,
  SELLER_REQUIRED,
  VIALS_INVALID,
  validateLink,
  validateSale,
} from "@/lib/inventory/rules";
import { buyerLabel } from "@/lib/inventory/screens";
import { peopleView } from "@/lib/people/view";
import {
  defaultSeller,
  LINK_BUTTON,
  linkedToast,
  linkSameNameLabel,
  NO_SELLER,
  OUTSIDE_EMPTY,
  outsideBuyerLine,
  outsideNoMatch,
  sellerLine,
  sellerOptions,
  sellerRowEmail,
} from "@/lib/inventory/seller-screens";
import type { SellerTotals } from "@/lib/inventory/sellers";
import type { SaleRecord } from "@/lib/inventory/service";
import { ADMIN_CONFIRM_POINTS, invitationRole, ROLE_LABEL } from "@/lib/invitations/state";

const KEY = "0b5b3a3e-6f0e-4c8e-9a51-1f9d7f3b2c10";
const ITEM = "7a51958a-1a5e-4f22-8f55-689ba8ce0a1b";
const MARCO = "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6";
const BRIAN = "6e2f3a4b-5c6d-4e7f-8a91-92b3c4d5e6f7";
const TODAY = "2026-09-27";
const error = (result: { ok: boolean; error?: string }) => (result.ok ? "ok" : result.error);

describe("A6 seller", () => {
  const sale = {
    idempotencyKey: KEY,
    stockItemId: ITEM,
    soldOn: "2026-09-20",
    sellerId: MARCO,
    quantity: "2",
    unitPrice: "40",
    buyerType: "outside",
    buyerName: "Walk-in",
    expectedAllocation: [{ purchaseId: BRIAN, quantity: 2 }],
  };

  it("is required, as an id, and comes after the date in the designed order", () => {
    expect(validateSale(sale, TODAY)).toMatchObject({ ok: true, value: { sellerId: MARCO } });
    expect(validateSale({ ...sale, sellerId: MARCO.toUpperCase() }, TODAY)).toMatchObject({ ok: true, value: { sellerId: MARCO } });
    for (const sellerId of [undefined, "", " ", "Marco", 7, null, {}, `${MARCO}x`]) {
      expect(error(validateSale({ ...sale, sellerId }, TODAY)), String(sellerId)).toBe(SELLER_REQUIRED);
    }
    expect(error(validateSale({ ...sale, soldOn: "", sellerId: "" }, TODAY))).toBe(SALE_DATE_REQUIRED);
    expect(error(validateSale({ ...sale, sellerId: "", quantity: "0" }, TODAY))).toBe(SELLER_REQUIRED);
    expect(error(validateSale({ ...sale, quantity: "0" }, TODAY))).toBe(VIALS_INVALID);
  });

  it("options: current admins by name, with the email only when two share a name; the signed-in admin first chosen", () => {
    const sellers = [
      { id: BRIAN, name: "Brian", email: "brian@example.test" },
      { id: MARCO, name: "Marco", email: "marco@example.test" },
      { id: KEY, name: " marco", email: "marco2@example.test" },
    ];
    expect(sellerOptions(sellers)).toEqual([
      { id: BRIAN, label: "Brian" },
      { id: MARCO, label: "Marco · marco@example.test" },
      { id: KEY, label: " marco · marco2@example.test" },
    ]);
    expect(defaultSeller(sellers, MARCO)).toBe(MARCO);
    // Not in the list (no longer an admin): nothing preselected, the admin picks one.
    expect(defaultSeller(sellers, ITEM)).toBe("");
  });

  it("labels: the seller line, and a sale from before sellers existed", () => {
    expect(sellerLine({ sellerName: "Natasha" })).toBe("Sold by Natasha");
    expect(sellerLine({ sellerName: null })).toBe(NO_SELLER);
    expect(NO_SELLER).toBe("Seller not recorded");
  });
});

describe("linking an outside buyer's sale", () => {
  it("needs the sale and an account; only an exact true links the same name too", () => {
    const saleId = KEY;
    expect(validateLink({ saleId, profileId: MARCO })).toEqual({ ok: true, value: { saleId, profileId: MARCO, sameName: false } });
    expect(validateLink({ saleId, profileId: MARCO, sameName: true })).toMatchObject({ value: { sameName: true } });
    for (const sameName of ["true", 1, "on", {}])
      expect(validateLink({ saleId, profileId: MARCO, sameName })).toMatchObject({ value: { sameName: false } });
    expect(error(validateLink({ saleId, profileId: "" }))).toBe(LINK_ACCOUNT_REQUIRED);
    expect(error(validateLink({ saleId: "x", profileId: MARCO }))).toMatch(/could not be identified/);
    expect(error(validateLink(null))).toMatch(/could not be identified/);
  });

  it("copy: the linked buyer keeps the name it was recorded with; the toast counts the sales", () => {
    expect(buyerLabel({ buyerType: "account", buyerName: "Kwame Osei", originalBuyerName: "K. Osei" })).toBe(
      "Kwame Osei (account · recorded as K. Osei)",
    );
    expect(buyerLabel({ buyerType: "account", buyerName: "Kwame Osei", originalBuyerName: null })).toBe("Kwame Osei (account)");
    expect(buyerLabel({ buyerType: "outside", buyerName: "K. Osei" })).toBe("K. Osei (outside)");
    expect(linkSameNameLabel("K. Osei")).toBe("Also link every other outside sale recorded as “K. Osei”");
    expect(linkedToast(1, "Kwame Osei")).toBe("Linked 1 sale to Kwame Osei.");
    expect(linkedToast(3, "Kwame Osei")).toBe("Linked 3 sales to Kwame Osei.");
    expect(linkedToast(0, "Kwame Osei")).toBe("This sale was already linked to Kwame Osei.");
  });
});

/** A router that does nothing: "Link to account…" (a client sheet) refreshes the page after linking. */
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} } as unknown as React.ContextType<
  typeof AppRouterContext
>;
/** Rendered as the app renders it: under the router and the v3 toasts (the link sheet uses both). */
const html = (element: React.ReactElement) =>
  renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, createElement(ToastProvider, null, element)));
const text = (markup: string) => markup.replace(/<[^>]+>/g, "");

const SALE: SaleRecord = {
  id: KEY,
  stockItemId: ITEM,
  soldOn: "2026-09-20",
  quantity: 2,
  unitPrice: "40.00",
  revenue: "80.00",
  cost: "40.00",
  grossProfit: "40.00",
  buyerType: "outside",
  buyerProfileId: null,
  buyerName: "K. Osei",
  originalBuyerName: null,
  sellerId: MARCO,
  sellerName: "Marco",
  recordedAt: "2026-09-20T15:00:00Z",
  allocations: [{ purchaseId: "p1", quantity: 2, unitCost: "20.00", receivedOn: "2026-09-01" }],
};

describe("rendered", () => {
  it("a sale shows its seller; an outside sale offers the link only where accounts are given", () => {
    const account = { id: MARCO, name: "Kwame Osei", email: "kwame@example.test" };
    function render(sale: SaleRecord, accounts: (typeof account)[] = []) {
      const receipt = { ...sale, items: [{ ...sale, item: "Compound A" }], accounts };
      return (
        text(html(createElement(SaleDetails, { sale: receipt }))) + text(html(createElement(ReceiptLink, { sale: receipt, onLinked() {} })))
      );
    }
    const plain = render(SALE);
    expect(plain).toContain("Gross profit$40.00");
    expect(plain).toContain("Sold by Marco");
    expect(plain).not.toContain(LINK_BUTTON);
    expect(render(SALE, [account])).toContain(LINK_BUTTON);
    const linkedText = render(
      { ...SALE, buyerType: "account", buyerProfileId: MARCO, buyerName: "Kwame Osei", originalBuyerName: "K. Osei" },
      [account],
    );
    expect(linkedText).toContain("Account · recorded as K. Osei");
    expect(linkedText).not.toContain(LINK_BUTTON);
    expect(render({ ...SALE, sellerId: null, sellerName: null })).toContain(NO_SELLER);
  });

  it("A7 By seller: two admins who share a name are told apart by email, as in A6's select", () => {
    const row = (sellerId: string, sellerName: string, sellerEmail: string, revenue: string): SellerTotals => ({
      sellerId,
      sellerName,
      sellerEmail,
      sales: 1,
      vials: 1,
      revenue,
      cost: "10.00",
      grossProfit: "0.00",
    });
    const sellers = [
      row(MARCO, "Sam Lee", "sam.a@example.test", "10.00"),
      row(KEY, "sam lee ", "sam.b@example.test", "10.00"),
      row(BRIAN, "Brian", "brian@example.test", "10.00"),
    ];
    expect(sellers.map((seller) => sellerRowEmail(seller, sellers))).toEqual(["sam.a@example.test", "sam.b@example.test", null]);
    expect(sellerRowEmail({ sellerId: null, sellerName: null, sellerEmail: null }, sellers)).toBeNull();
  });

  it("Outside buyers copy: a name's sales, vials and latest date; no match; nothing left", () => {
    expect(outsideBuyerLine({ sales: 1, vials: 1 }, "Sep 6, 2026")).toBe("1 sale · 1 vial · last Sep 6, 2026");
    expect(outsideBuyerLine({ sales: 1200, vials: 2400 }, "Sep 6, 2026")).toBe("1,200 sales · 2,400 vials · last Sep 6, 2026");
    expect(outsideNoMatch(" osei ")).toBe("No outside buyer matches “osei”.");
    expect(OUTSIDE_EMPTY).toBe("No outside-buyer sales are waiting to be linked.");
  });
});

describe("invitation roles", () => {
  it("researcher unless exactly admin; anything else is refused", () => {
    expect(invitationRole(undefined)).toBe("researcher");
    expect(invitationRole("researcher")).toBe("researcher");
    expect(invitationRole("admin")).toBe("admin");
    for (const role of ["Admin", "ADMIN", "owner", "", null, 1, true, {}]) expect(invitationRole(role), String(role)).toBeNull();
    expect(ROLE_LABEL).toEqual({ researcher: "Researcher", admin: "Admin" });
    expect(ADMIN_CONFIRM_POINTS[0]).toMatch(/^They'll see all business records: stock, purchases, sales/);
  });

  it("People lists each open invitation in its role's group (A11 / D8)", () => {
    const invite = (role: "researcher" | "admin", email: string) => ({
      id: email,
      name: "",
      email,
      role,
      state: "pending" as const,
      sentAt: "2026-09-27T12:00:00Z",
      expiresAt: "2026-10-27T12:00:00Z",
    });
    const view = peopleView([], [invite("admin", "a@example.test"), invite("researcher", "r@example.test")], "self");
    expect(view.admins.map((row) => [row.email, row.status.text])).toEqual([["a@example.test", "Invited · expires Oct 27"]]);
    expect(view.researchers.map((row) => row.email)).toEqual(["r@example.test"]);
  });
});
