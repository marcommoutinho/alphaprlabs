import { describe, expect, it } from "vitest";
import { supplyAlertKeys, supplyAlertsEnabled } from "@/lib/supplies/alert-dispatch";
import { isSupplyDue, supplyWarningDay, validLeadDays } from "@/lib/supplies/alerts";
import type { SupplyForecast, SupplyRow } from "@/lib/supplies/forecast";

const row: SupplyRow = {
  peptideId: "personal", name: "Personal compound", timeZone: "America/Toronto", strengthMg: "1", plannedMg: "2",
  entries: 2, remainingEntries: 2, remainingMg: "2", coveredEntries: 1, requiredVials: 2, openMg: "0", unopened: 1,
  additionalVials: 1, leftoverMg: "0", firstUncovered: "2027-03-16", firstDate: "2027-03-09", lastDate: "2027-03-16", issues: [],
};
const now = "2027-03-09T05:00:00Z";
const forecast: SupplyForecast = { rows: [row], firstDate: row.firstDate, lastDate: row.lastDate, tracking: true };

describe("supply alerts", () => {
  it("uses the relevant calendar, including a spring DST change", () => {
    expect(supplyWarningDay(row, 7)).toBe("2027-03-09");
    expect(isSupplyDue(row, "2027-03-09T04:59:59Z", 7)).toBe(false);
    expect(isSupplyDue(row, now, 7)).toBe(true);
    expect(isSupplyDue({ ...row, timeZone: "America/Vancouver" }, now, 7)).toBe(false);
    expect(isSupplyDue(row, "2027-03-17T03:59:59Z", 7)).toBe(true);
    expect(isSupplyDue(row, "2027-03-17T04:00:00Z", 7)).toBe(false);
    expect(isSupplyDue(row, now, 6)).toBe(false);
  });

  it("rejects invalid leads, unknown counts, cleared forecasts and disabled tracking", () => {
    for (const invalid of [0, -1, 61, 1.5, "7", null, NaN]) expect(validLeadDays(invalid)).toBe(false);
    for (const valid of [1, 7, 60]) expect(validLeadDays(valid)).toBe(true);
    expect(supplyWarningDay({ ...row, firstUncovered: null }, 7)).toBeNull();
    expect(supplyWarningDay({ ...row, additionalVials: null }, 7)).toBeNull();
    expect(supplyWarningDay({ ...row, strengthMg: null }, 7)).toBeNull();
    expect(supplyAlertKeys({ ...forecast, tracking: false }, now, 7)).toEqual([]);
  });

  it("one ongoing shortage keeps its key even across cycles and rolling dates", () => {
    const keys = supplyAlertKeys(forecast, now, 7);
    expect(keys).toHaveLength(1);
    expect(supplyAlertKeys({ ...forecast, rows: [row, { ...row, firstUncovered: "2027-03-15" }] }, now, 7)).toEqual(keys);
    expect(supplyAlertKeys({ ...forecast, rows: [row, { ...row, strengthMg: "2" }] }, now, 7)).toHaveLength(2);
  });

  it("requires explicit activation outside Vercel production, independent of dose reminders", () => {
    for (const env of [{}, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "development", REMINDERS_ENABLED: "true" }]) {
      expect(supplyAlertsEnabled(env)).toBe(false);
    }
    expect(supplyAlertsEnabled({ VERCEL_ENV: "production" })).toBe(true);
    expect(supplyAlertsEnabled({ VERCEL_ENV: "production", SUPPLY_ALERTS_ENABLED: "false" })).toBe(false);
    expect(supplyAlertsEnabled({ SUPPLY_ALERTS_ENABLED: "true" })).toBe(true);
  });
});
