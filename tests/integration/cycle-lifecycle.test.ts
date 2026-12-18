import { randomUUID } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { cycleSpan, cycleStatus } from "@/lib/cycles/schedule";
import { cycleScreen } from "@/lib/cycles/screens";
import { cycleConfirmations } from "@/lib/doses/service";
import { getCycle } from "@/lib/cycles/service";
import { pendingDoses } from "@/lib/doses/today";
import { createCycle, createPeptide, day, interval, pause, plan, saveCycle, tag, weekdays, type Client } from "../support/cycles";
import { confirmArgs, occurrencesOf } from "../support/doses";
import { ensureAccount, ok, signedInClient, sqlState, uniqueEmail } from "../support/local-supabase";
import { psql } from "../support/psql";

let admin: Client, owner: Client, a: string, b: string, c: string;
beforeAll(async () => {
  const first = uniqueEmail("hold-admin");
  const second = uniqueEmail("hold-owner");
  await ensureAccount({ name: "Lifecycle admin", email: first, role: "admin" });
  await ensureAccount({ name: "Lifecycle owner", email: second, role: "researcher" });
  admin = await signedInClient(first);
  owner = await signedInClient(second);
  a = await createPeptide(admin, `First ${tag()}`);
  b = await createPeptide(admin, `Second ${tag()}`);
  c = await createPeptide(admin, `Third ${tag()}`);
});

const change = (id: string, version: number, action: string, db = owner) =>
  db.rpc("set_cycle_state", { p_cycle_id: id, p_version: version, p_action: action });

it("honours ownership, blocks stale writes and permanently ends a paused cycle without losing records", async () => {
  const plans = [a, b, c].map((peptide) => plan(peptide, [interval(day(-1), day(4), "0.2", 1, "00:00")]));
  const id = await createCycle(owner, { plans });
  const other = await createCycle(owner, { plans: [plans[0]] });
  const today = (await occurrencesOf(owner, id)).filter((o) => o.localDate === day(0));
  const [taken, skipped, outstanding] = today;
  await ok(owner.rpc("confirm_dose", confirmArgs(taken)), "confirm");
  await ok(owner.rpc("skip_dose", {
    p_request_key: randomUUID(), p_occurrence_key: skipped.key, p_seen_scheduled_at: skipped.scheduledAt, p_seen_dose_mg: skipped.doseMg,
  }), "skip");
  expect(await ok(change(id, 1, "end", admin), "non-owner")).toBeNull();
  expect(await ok(change(id, 1, "pause"), "pause")).toBe(2);
  const cycle = (await getCycle(owner, id))!;
  expect(cycleStatus(cycle.revisions[0], new Date())).toBe("Paused");
  expect(pendingDoses([cycle], new Map(), new Date())).toBe(0);
  expect((await occurrencesOf(owner, id)).map((o) => o.localDate)).toEqual([day(-1), day(-1), day(-1), day(0), day(0)]);
  expect(await sqlState(change(id, 1, "resume"))).toBe("AP010");
  expect(await sqlState(saveCycle(owner, { cycleId: id, version: 2, plans }))).toBe("AP010");
  expect(await sqlState(owner.rpc("confirm_dose", confirmArgs(outstanding)))).toBe("AP017");
  expect(await ok(change(id, 2, "end"), "end")).toBe(3);
  expect(cycleStatus((await getCycle(owner, id))!.revisions[0], new Date())).toBe("Ended");
  expect(await sqlState(change(id, 3, "resume"))).toBe("AP010");
  const ended = await occurrencesOf(owner, id);
  expect(ended.find((o) => o.key === taken.key)?.actualAt).toBeTruthy();
  expect(ended.find((o) => o.key === skipped.key)?.skipped).toBe(true);
  expect(ended.some((o) => o.localDate > day(0))).toBe(false);
  expect(await occurrencesOf(owner, other)).toHaveLength(6);
});

it("resumes the same day without rebuilding or duplicating the schedule", async () => {
  const id = await createCycle(owner, { plans: [plan(a, [interval(day(-1), day(3))])] });
  const before = await occurrencesOf(owner, id);
  await ok(change(id, 1, "pause"), "pause");
  await ok(change(id, 2, "resume"), "resume");
  expect(await occurrencesOf(owner, id)).toEqual(before);
  expect((await getCycle(owner, id))!.version).toEqual(3);
});

it("moves remaining weekday, interval and later phases by the local days on hold, with SQL and app parity", async () => {
  const id = await createCycle(owner, { plans: [
    plan(a, [interval(day(-6),day(4),"0.2",2,"13:45"), pause(day(5),day(6)), interval(day(7),day(12))]),
    plan(b, [weekdays(day(-5),day(11),[0,1,3,6])]),
    plan(c, [interval(day(-12), day(3), "1", 21)]),
  ] });
  const before = await occurrencesOf(owner, id);
  // Local test fixture only. Simulate a pause on the third preceding day.
  psql(`update public.cycles set paused_on = '${day(-3)}' where id = '${id}'`);
  expect((await occurrencesOf(owner, id)).every((o) => o.localDate < day(-3))).toBe(true);
  await ok(change(id, 1, "resume"), "resume");
  const cycle = (await getCycle(owner, id))!;
  expect(cycle.revisions).toHaveLength(2);
  expect(cycleSpan(cycle.revisions[1])).toEqual({ start: day(-12), end: day(15) });
  expect(cycle.revisions[1].heldDays).toBe(3);
  const after = await occurrencesOf(owner, id);
  const sql = psql(`select o.occurrence_key, o.scheduled_at from public.cycle_plans p
    cross join lateral public.cycle_plan_occurrences(p.id) o where p.cycle_id = '${id}'`);
  expect(Object.keys(sql)).toHaveLength(after.length);
  for (const o of after) expect(Date.parse(sql[o.key])).toBe(Date.parse(o.scheduledAt));
  expect(after).toHaveLength(before.length);
  for (const o of before) {
    const date = new Date(o.localDate);
    if (o.localDate >= day(-3)) date.setUTCDate(date.getUTCDate() + 3);
    expect(after).toContainEqual(expect.objectContaining({
      planId: o.planId, localDate: date.toISOString().slice(0,10), localTime: o.localTime, doseMg: o.doseMg,
      ...(o.localDate < day(-3) ? { key: o.key } : {}),
    }));
  }
});

it("keeps settled items on the original day and only moves outstanding plans", async () => {
  const id = await createCycle(owner, { plans: [a, b, c].map((peptide) =>
    plan(peptide, [interval(day(-5), day(3), "0.2", 1, "00:00")])) });
  const [taken, skipped, outstanding] = (await occurrencesOf(owner, id)).filter((o) => o.localDate === day(-2));
  await ok(owner.rpc("confirm_dose", confirmArgs(taken, { p_actual_at: taken.scheduledAt })), "confirm");
  await ok(owner.rpc("skip_dose", {
    p_request_key: randomUUID(), p_occurrence_key: skipped.key, p_seen_scheduled_at: skipped.scheduledAt, p_seen_dose_mg: skipped.doseMg,
  }), "skip");
  psql(`update public.cycles set paused_on = '${day(-2)}' where id = '${id}'`);
  const paused = cycleScreen((await getCycle(owner, id))!, await cycleConfirmations(owner, id), new Map(), new Map(), new Date());
  expect(paused.logged).toBe(1);
  expect(paused.tiles.skipped.count).toBe(1);
  expect(paused.tiles.missed.count).toBe(9);
  expect(paused.heldDays).toBe(2);
  expect(paused.dial.days[day(-2)].map((o) => o.mark).sort()).toEqual(["H", "L", "S"]);
  await ok(change(id, 1, "resume"), "resume");
  const after = await occurrencesOf(owner, id);
  expect(after.filter((o) => o.localDate === day(-2)).map((o) => o.key).sort()).toEqual([taken.key, skipped.key].sort());
  expect(after.filter((o) => o.localDate === day(-1))).toHaveLength(0);
  expect(after.filter((o) => o.localDate === day(0)).map((o) => o.planId)).toEqual([outstanding.planId]);
  expect(after.filter((o) => o.localDate === day(1))).toHaveLength(3);
  expect(after.filter((o) => o.localDate === day(5))).toHaveLength(3);
  const resumed = cycleScreen((await getCycle(owner, id))!, await cycleConfirmations(owner, id), new Map(), new Map(), new Date());
  expect(resumed.ticks).toMatchObject({ day: 4, total: 9 });
  expect(resumed.tiles.missed.count).toBe(9);
});

it("doesn't subtract hold days from a finished schedule with nothing to move", async () => {
  const id = await createCycle(owner, { plans: [plan(a, [interval(day(-6), day(-2), "0.2", 1, "08:00")])] });
  const final = (await occurrencesOf(owner, id)).at(-1)!;
  await ok(owner.rpc("confirm_dose", confirmArgs(final, { p_actual_at: final.scheduledAt })), "confirm");
  psql(`update public.cycles set paused_on = '${day(-2)}' where id = '${id}'`);
  await ok(change(id, 1, "resume"), "resume");
  const cycle = (await getCycle(owner, id))!;
  const screen = cycleScreen(cycle, await cycleConfirmations(owner, id), new Map(), new Map(), new Date());
  expect(screen.ticks.total).toBe(5);
  expect(screen.status).toBe("Ended");
  expect(screen.logged).toBe(1);
  expect(screen.dial.remaining).toBe(0);
});

it("preserves local times across a daylight-saving boundary and multiple holds", async () => {
  // At least one clock change in the preceding seven months in Toronto.
  const id = await createCycle(owner, { plans: [plan(a, [interval(day(-215), day(-195), "0.2", 2, "07:35")])] });
  const before = await occurrencesOf(owner, id);
  psql(`update public.cycles set paused_on = '${day(-214)}' where id = '${id}'`);
  await ok(change(id, 1, "resume"), "resume");
  const resumed = await occurrencesOf(owner, id);
  expect(resumed).toHaveLength(before.length);
  expect(resumed[0]).toEqual(before[0]);
  expect(resumed[1]).toMatchObject({ localDate: day(1), localTime: "07:35" });
  await ok(change(id, 2, "pause"), "pause again");
  await ok(change(id, 3, "resume"), "resume again");
  expect(await occurrencesOf(owner, id)).toEqual(resumed);
});
