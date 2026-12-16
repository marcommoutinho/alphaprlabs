import { expect, it } from "vitest";
import { cashSplit, purchaseReserve, reserveAmount } from "@/lib/business/cash";

it("keeps the carried reserve and divides only new cash to the cent", () => {
  const cash = { reserve: "1000.01", collected: "10000.02" };
  const result = cashSplit(cash, "4000,02");
  expect(result.valid).toBe(true);
  expect(result.added.toFixed(2)).toBe("3000.01");
  expect(result.distribute.toFixed(2)).toBe("7000.01");
  expect(cashSplit(cash, cash.reserve).distribute.toFixed(2)).toBe(cash.collected);
  expect(cashSplit(cash, "11000.03").distribute.isZero()).toBe(true);
  expect(cashSplit(cash, "11000.04").valid).toBe(false);
  expect(cashSplit(cash, "1000").valid).toBe(false);
  expect(cashSplit({ ...cash, collected: "0" }, cash.reserve).valid).toBe(false);
});

it("rejects grouped, ambiguous or fractional cent amounts", () => {
  for (const bad of ["1,000", "0.009", "-1", "1e6", "", "1.100", "NaN", 10, null]) {
    expect(reserveAmount(bad)).toBeNull();
  }
});

it("uses the reserve first and carries any shortfall against collected cash", () => {
  const cash = { reserve: "0.30", collected: "0.20" };
  expect(purchaseReserve(cash, null).left.toFixed(2)).toBe("0.30");
  expect(purchaseReserve(cash, "0.20").left.toFixed(2)).toBe("0.10");
  expect(purchaseReserve(cash, "0.30").collected.toFixed(2)).toBe("0.20");
  const purchase = purchaseReserve(cash, "0.31");
  expect(purchase.short.toFixed(2)).toBe("0.01");
  expect(purchase.left.isZero()).toBe(true);
  expect(purchase.collected.toFixed(2)).toBe("0.19");
  expect(purchaseReserve(cash, "0.51").collected.toFixed(2)).toBe("-0.01");
  expect(cashSplit({ reserve: "0", collected: "-0.01" }, "0").valid).toBe(false);
});
