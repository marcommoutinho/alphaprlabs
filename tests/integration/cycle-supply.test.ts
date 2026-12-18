import { randomUUID } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { loadSupplyForecast, planStrengths } from "@/lib/supplies/planning";
import { addPersonalVial } from "@/lib/supplies/service";
import { createPeptide, cycleArgs, day, interval, plan, tag, type Client } from "../support/cycles";
import { ensureAccount, ok, signedInClient, uniqueEmail } from "../support/local-supabase";

const request = () => ({ p_request_key: randomUUID(), p_request_hash: "a".repeat(64) });
let me: Client, other: Client, owner: string, peptide: string;

beforeAll(async () => {
  const email = uniqueEmail("cycle-planner");
  owner = await ensureAccount({ email, name: "Researcher", role: "researcher" });
  me = await signedInClient(email);
  const admin = uniqueEmail("cycle-planning-admin");
  await ensureAccount({ email: admin, name: "Catalog", role: "admin" });
  other = await signedInClient(admin);
  peptide = await createPeptide(other, "Cycle supply " + tag());
});

it("persists a standalone strength atomically, isolates owners and never deducts a preview", async () => {
  const args = { ...request(), ...cycleArgs({ plans: [plan(peptide, [interval(day(1), day(5), "0.4", 1)])] }),
    p_strengths: { [peptide]: "1.1" } };
  const bad = await me.rpc("save_cycle_with_supplies", { ...args, p_strengths: { [randomUUID()]: "1" } });
  expect(bad.error?.code).toBe("22023");
  expect(await ok(me.from("cycles").select("id"), "rollback")).toEqual([]);
  const id = await ok(me.rpc("save_cycle_with_supplies", args), "create");
  expect(await ok(me.rpc("save_cycle_with_supplies", args), "retry")).toBe(id);
  expect((await other.rpc("save_cycle_with_supplies", args)).error?.code).toBe("22023");
  expect([...(await planStrengths(me, owner)).values()]).toEqual(["1.1"]);
  expect((await planStrengths(other, owner)).size).toBe(0);
  const forecast = async () => (await loadSupplyForecast(me, owner, new Date().toISOString())).rows[0];
  expect(await forecast()).toMatchObject({ requiredVials: 3, plannedMg: "2", additionalVials: null });
  await ok(me.rpc("set_supply_tracking", { p_enabled: true }), "track");
  expect(await forecast()).toMatchObject({ requiredVials: 3, additionalVials: 3, firstUncovered: day(1) });
  const spare = { requestKey: randomUUID(), requestHash: "b".repeat(64), peptideId: peptide, label: "", strengthMg: "1.1", mixtureId: null };
  const first = await addPersonalVial(me, spare);
  if (first.kind !== "added") throw new Error(first.kind);
  expect(await addPersonalVial(me, spare)).toMatchObject({ id: first.id, replayed: true });
  expect(await forecast()).toMatchObject({ requiredVials: 3, additionalVials: 2, firstUncovered: day(3) });
  const undo = { p_vial_id: first.id, p_request_key: spare.requestKey };
  expect(await ok(other.rpc("undo_spare_vial", undo), "other")).toBe(false);
  expect(await ok(me.rpc("undo_spare_vial", undo), "undo")).toBe(true);
  expect(await ok(me.rpc("undo_spare_vial", undo), "second undo")).toBe(false);
  expect(await forecast()).toMatchObject({ additionalVials: 3 });
  expect(await ok(me.from("personal_vial_deductions").select("id"), "deductions")).toEqual([]);
  expect(await ok(me.from("mixtures").select("id"), "mixtures")).toEqual([]);
  const key = randomUUID();
  const added = await addPersonalVial(me, { ...spare, requestKey: key });
  if (added.kind !== "added") throw new Error(added.kind);
  await ok(me.rpc("finish_personal_vial", { p_vial_id: added.id }), "finish");
  expect(await ok(me.rpc("undo_spare_vial", { p_vial_id: added.id, p_request_key: key }), "finished")).toBe(false);
  expect(await ok(me.rpc("undo_spare_vial", { p_vial_id: added.id, p_request_key: randomUUID() }), "different key")).toBe(false);
});

it("opens an untouched, matching spare only when the researcher and balance still match", async () => {
  await ok(me.rpc("set_supply_tracking", { p_enabled: true }), "tracking");
  const mix = await ok(me.rpc("save_mixture", {
    p_peptide_id: peptide, p_vial_mg: "1", p_liquid_ml: "1", p_syringe_units: 100, p_line_spacing: "2", p_plan_ids: [],
  }), "mixture");
  const make = (strength: string, mixture?: string) => ok(me.rpc("save_personal_vial", {
    p_label: tag(), p_peptide_id: peptide, p_strength_mg: strength, p_mixture_id: mixture,
  }), "vial");
  const current = await make("1", mix!);
  const spare = await make("1");
  const wrong = await make("2");
  const swap = { p_current: current!, p_spare: spare!, p_mixture: mix!, p_seen_mg: "1" };
  expect(await ok(other.rpc("open_next_vial", swap), "different researcher")).toBe(false);
  expect(await ok(me.rpc("open_next_vial", { ...swap, p_seen_mg: "0.1" }), "stale balance")).toBe(false);
  expect(await ok(me.rpc("open_next_vial", { ...swap, p_spare: wrong! }), "different strength")).toBe(false);
  expect(await ok(me.rpc("open_next_vial", swap), "swap")).toBe(true);
  expect(await ok(me.rpc("open_next_vial", swap), "stale retry")).toBe(false);
  const rows = await ok(me.from("personal_vials").select("id,mixture_id,finished_at").eq("mixture_id", mix!), "inspect");
  expect(rows.find(row => row.id === current)?.finished_at).toBeTruthy();
  expect(rows.find(row => row.id === spare)?.finished_at).toBeNull();
});
