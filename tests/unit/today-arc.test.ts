import { describe, expect, it } from "vitest";
import { focusedDose, todayArc } from "@/components/research/today-arc";

function timed(...times: string[]) {
  return times.map((localTime, index) => ({ key: String(index), localDate: "2026-11-01", localTime, timeZone: "America/Toronto" }));
}

describe("Signal Today arc", () => {
  for (const width of [320, 390]) {
    const size = { width, radius: width * 0.56 };
    it("keeps six adjacent doses independently selectable at " + width + "px", () => {
      const items = timed("08:00", "08:00", "08:10", "08:20", "08:50", "09:00");
      items.forEach((selected, index) => {
        const { marks, center } = todayArc(items, selected, size);
        expect(marks.map((mark) => mark.item.key)).toEqual(items.map((item) => item.key));
        expect(marks.map((mark) => mark.angle)).toEqual([0, 10, 20, 30, 40, 50]);
        expect(center).toBe(index * 10);
        expect(marks.filter((mark) => !mark.compact).map((mark) => mark.item)).toEqual([selected]);
      });
      expect(todayArc(items, undefined, size).center).toBe(25);
    });

    it("keeps a grouped caption above the slope and within the dial at " + width + "px", () => {
      const items = timed("08:00", "08:10", "09:00", "09:05", "09:05");
      for (const item of [items[0], items[4]]) {
        const { labels, center } = todayArc(items, item, size);
        expect(labels).toHaveLength(1);
        const label = labels[0];
        const x = size.radius * Math.sin((label.angle - center) * Math.PI / 180) + label.shift;
        expect(Math.abs(x) + label.width / 2).toBeLessThan(width / 2);
        expect(label.lift).toBeGreaterThan(0);
      }
    });
  }

  it("separates different dates, time zones, and times over 30 minutes apart", () => {
    const items = timed("08:00", "08:31", "08:31", "08:31");
    items[2].localDate = "2026-11-02";
    items[3].localDate = "2026-11-02";
    items[3].timeZone = "UTC";
    const { marks } = todayArc(items, items[1], { width: 390, radius: 218 });
    expect(marks.map(({angle}) => angle)).toEqual([0, 20, 40, 60]);
    expect(marks.every((mark) => !mark.compact)).toBe(true);
  });

  it("releases focus on a successful save and allows selecting the settled record", () => {
    const a = { key: "1", kind: "today", state: "due" } as const;
    const b = { ...a, key: "2" };
    const taken = { ...a, state: "taken" } as const;
    const next = { key: "3", kind: "next", state: "planned" } as const;
    expect(focusedDose([taken, b], a, false)).toBe(b);
    expect(focusedDose([taken, b], taken, false)).toBe(taken);
    expect(focusedDose([taken, next], null, false)).toBeUndefined();
    expect(focusedDose([next], null, true)).toBeUndefined();
    expect(focusedDose([next], null, false)).toBe(next);
  });
});
