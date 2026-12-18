// Signal runs the phone interface in both browser color preferences and
// viewport sizes. Each test uses a distinct researcher and the noon zone.
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { APP_ORIGIN } from "../../playwright.config";
import { createCycle, interval, pause, plan, tag } from "../support/cycles";
import { ensureAccount, hydrated, ok, serviceClient, signedInClient, signInAs, uniqueEmail } from "../support/local-supabase";
import { shot as saveShot } from "../support/shots";
import { d, NOON, noonZoneInstant } from "../support/noon";
import { saveTemplateAs } from "../support/admin-writers";

const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 820 };
const LIGHT_PAPER = "rgb(242, 242, 238)";
const ADMIN = { email: uniqueEmail("v2-cycles-admin"), name: "Cycles Admin" };

test.beforeAll(async () => {
  await ensureAccount({ ...ADMIN, role: "admin" });
});

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const paper = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function shot(page: Page, name: string, device: string, fullPage = true) {
  if (!process.env.SHOTS_DIR) return;
  await page.evaluate(() => document.fonts.ready);
  await saveShot(page, `v2-${name}-${device}`, { fullPage, animations: "disabled" });
}

async function seedPeptide(name: string, cyclingOff = "") {
  const { data, error } = await serviceClient()
    .from("peptides")
    .insert({ name, information: `[Supplied information for ${name}]`, cycling_off_guidance: cyclingOff, available: true })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not seed ${name}: ${error?.message ?? "no row"}`);
  return data.id;
}

/**
 * A researcher with three cycles in the noon zone. "Recovery": A daily at
 * 08:00 from three days ago (250 mcg; a break, then 500 mcg), with a saved
 * 10 mg / 2 mL mix; B every 2 days at 20:00 (2.5 mg). Taken: A and B three
 * days ago; skipped: A two days ago; missed: A and B yesterday; due: A today.
 * Plus an upcoming and an ended cycle.
 */
async function seedCycles(label: string) {
  const t = tag();
  const email = uniqueEmail(`v2-cycles-${label}`);
  await ensureAccount({ email, name: `Riley ${label}`, role: "researcher" });
  const [A, B] = [`BPC ${t}`, `TB ${t}`];
  const [aId, bId] = [await seedPeptide(A, "Four weeks off after eight weeks on."), await seedPeptide(B)];
  const db = await signedInClient(email);
  const name = `Recovery ${t}`;
  const cycleId = await createCycle(db, {
    name,
    goal: "Tendon recovery",
    baseline: "Pain 6/10",
    timeZone: NOON,
    plans: [
      plan(aId, [interval(d(-3), d(24), "0.25", 1, "08:00"), pause(d(25), d(31)), interval(d(32), d(52), "0.5", 1, "08:00")]),
      plan(bId, [interval(d(-3), d(38), "2.5", 2, "20:00")]),
    ],
  });
  await createCycle(db, { name: `Upcoming ${t}`, timeZone: NOON, plans: [plan(bId, [interval(d(6), d(40), "2.5", 3, "20:00")])] });
  await createCycle(db, { name: `Ended ${t}`, timeZone: NOON, plans: [plan(aId, [interval(d(-60), d(-40), "0.25", 3, "08:00")])] });

  const phases = await ok(
    serviceClient().from("cycle_revision_phases").select("plan_id, phase_id, start_date, cycle_revision_plans!inner(peptide_id, cycle_id)").eq("cycle_revision_plans.cycle_id", cycleId),
    "phases",
  );
  const first = (peptideId: string) => phases.find((p) => p.cycle_revision_plans.peptide_id === peptideId && p.start_date === d(-3))!;
  const [pa, pb] = [first(aId), first(bId)];
  const key = (p: { plan_id: string; phase_id: string }, index: number) => `${p.plan_id}:${p.phase_id}:${index}`;
  const taken = (p: typeof pa, index: number, date: string, time: string, mg: string) =>
    ok(
      db.rpc("confirm_dose", {
        p_request_key: randomUUID(),
        p_occurrence_key: key(p, index),
        p_seen_scheduled_at: noonZoneInstant(date, time),
        p_seen_dose_mg: mg,
        p_seen_mixture_version_id: null as unknown as string,
        p_amount_mg: mg,
        p_actual_at: noonZoneInstant(date, time),
        p_site: "Abdomen L",
      }),
      "confirm_dose",
    );
  await taken(pa, 0, d(-3), "08:00", "0.25");
  await taken(pb, 0, d(-3), "20:00", "2.5");
  await ok(
    db.rpc("skip_dose", { p_request_key: randomUUID(), p_occurrence_key: key(pa, 1), p_seen_scheduled_at: noonZoneInstant(d(-2), "08:00"), p_seen_dose_mg: "0.25" }),
    "skip_dose",
  );
  // A's mix, saved after those doses (so they were logged without one).
  await ok(
    db.rpc("save_mixture", { p_peptide_id: aId, p_vial_mg: "10", p_liquid_ml: "2", p_syringe_units: 100, p_line_spacing: "2", p_plan_ids: [pa.plan_id] }),
    "save_mixture",
  );
  return { email, t, A, B, aId, bId, name, cycleId, db };
}

async function signIn(page: Page, email: string) {
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
}

async function seedTemplate(t: string, peptides: string[]) {
  const adminDb = await signedInClient(ADMIN.email);
  const name = `Recovery stack ${t}`;
  const id = await ok(
    saveTemplateAs(adminDb, {
      p_name: name,
      p_guidance: "",
      p_plans: [
        {
          peptide_id: peptides[0],
          phases: [
            { kind: "active", offset_days: 0, length_days: 28, dose_mg: "0.25", local_time: "08:00", schedule_type: "interval", every_days: 1 },
            { kind: "break", offset_days: 28, length_days: 7 },
          ],
        },
        { peptide_id: peptides[1], phases: [{ kind: "active", offset_days: 0, length_days: 35, dose_mg: "2.5", local_time: "20:00", schedule_type: "weekdays", weekdays: [1, 4] }] },
      ],
    }),
    "template",
  );
  return { id: id!, name };
}

async function addPeptide(page: Page, name: string) {
  await (await hydrated(page.getByRole("button", { name: "Add peptide" }))).click();
  await page.getByLabel("Search peptides").fill(name);
  await page.getByRole("button", { name: "Add " + name, exact: true }).click();
}

const DEVICES = [
  { device: "phone-light", viewport: PHONE, colorScheme: "light" as const },
  { device: "phone-dark", viewport: PHONE, colorScheme: "dark" as const },
  { device: "laptop", viewport: LAPTOP, colorScheme: "light" as const },
  { device: "laptop-dark", viewport: LAPTOP, colorScheme: "dark" as const },
];

for (const { device, viewport, colorScheme } of DEVICES) {
  test.describe(device, () => {
    test.use({ viewport, colorScheme });

    test("the list, and a cycle with a taken, a skipped and a missed dose; the missed one is logged late", async ({ page }) => {
      const seed = await seedCycles(`list-${device}`);
      await signIn(page, seed.email);
      expect(await paper(page)).not.toBe(LIGHT_PAPER);
      await page.goto(`${APP_ORIGIN}/app/cycles`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cycles");
      await expect(page.getByTestId("cycle-group")).toHaveCount(3);
      const card = page.getByTestId("cycle-card").filter({ hasText: seed.name });
      await expect(card.locator("[data-slot=day]")).toHaveAttribute("aria-label", "Day 4 of 56");
      await expect(card).toContainText("2 logged · 2 open");
      await expect(card.locator(".rw .xS")).toHaveCount(1);
      await expect(page.getByTestId("cycle-card").filter({ hasText: `Upcoming ${seed.t}` })).toContainText("Starts ");
      await expect(page.getByTestId("cycle-card").filter({ hasText: `Ended ${seed.t}` })).toContainText("0 logged");
      await expect(page.getByRole("link", { name: "New cycle" })).toHaveAttribute("href", "/app/cycles/templates");
      expect(await noSideScroll(page)).toBe(true);
      await shot(page, "list", device);

      await (await hydrated(card)).click();
      await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/${seed.cycleId}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(seed.name);
      await expect(page.getByTestId("cycle-now").locator("b")).toHaveText("4/56");
      await expect(page.locator(".stats .sx b").first()).toHaveText("2");
      await expect(page.locator(".ob-rc .dsum")).toHaveText("1 due now");
      const plans = page.getByTestId("cycle-plan-card");
      await expect(plans).toHaveCount(2);
      await plans.first().locator("summary").click();
      await expect(plans.nth(0).getByTestId("phase-row")).toHaveCount(3);
      await expect(plans.nth(0).getByTestId("phase-row").nth(0)).toHaveAttribute("data-when", "now");
      await expect(plans.nth(0).locator("[data-slot=count]")).toHaveText("1 of 3");
      // 250 mcg of 10 mg in 2 mL: 5 units on the 100-unit syringe.
      await expect(plans.nth(0).locator("[data-slot=saved-mixture]")).toContainText("10 mg + 2 mL · 5 mg/mL");
      await expect(plans.nth(0).locator("[data-slot=saved-mixture]")).toContainText("5 units · 100-unit");
      await expect(plans.nth(0).locator("[data-slot=guidance]")).toContainText("Four weeks off after eight weeks on.");
      await expect(plans.nth(1).locator("[data-slot=saved-mixture]")).toContainText("Set one up");
      expect(await noSideScroll(page)).toBe(true);
      await page.locator("summary", { hasText: "About this cycle" }).click();
      await expect(page.locator("details.zl")).toContainText("40%");
      await shot(page, "detail", device);
      await page.getByTestId("history-all").click();
      const rows = page.getByTestId("history-row");
      await expect(rows).toHaveCount(6);
      expect(await rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-state")))).toEqual(["due", "missed", "missed", "skipped", "taken", "taken"]);
      await expect(rows.nth(3)).toContainText("Skipped");
      await rows.nth(4).click();
      await expect(page.locator(".zl")).toContainText("Abdomen L");
      await page.getByRole("link", { name: "History", exact: true }).click();
      await rows.nth(1).click();
      await expect(page.locator(".zrc h1")).toHaveText(seed.B);
      await expect(page.locator(".zl")).toContainText("2.5 mg");
      const logLate = page.getByRole("link", { name: "Log", exact: true });
      // The missed B dose (yesterday 20:00): its log-late sheet on Today.
      await (await hydrated(logLate)).click();
      await expect(page).toHaveURL(/\/app\/today\?dose=/);
      const sheet = page.getByRole("dialog", { name: seed.B });
      await expect(sheet).toContainText("Not logged");
      await expect(sheet.getByLabel("Date")).toHaveValue(d(-1));
      await sheet.getByLabel("Time", { exact: true }).fill("21:00");
      await sheet.getByRole("button", { name: "Log at 9:00 PM" }).click();
      await expect(page.getByRole("status").filter({ hasText: `${seed.B} · 2.5 mg logged at 9:00 PM` })).toBeVisible();

      await page.goto(`${APP_ORIGIN}/app/cycles/${seed.cycleId}`);
      await page.locator("summary", { hasText: "About this cycle" }).click();
      await expect(page.locator("details.zl")).toContainText("60%");
      await expect(page.getByTestId("history-all")).toContainText("3 logged · 1 open");
      // The full history.
      await page.goto(`${APP_ORIGIN}/app/cycles/${seed.cycleId}/history`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("History");
      await expect(rows.nth(1)).toHaveAttribute("data-state", "taken");
      expect(await noSideScroll(page)).toBe(true);
    });

    test("build a cycle from scratch", async ({ page }) => {
      const t = tag();
      const email = uniqueEmail(`v2-build-${device}`);
      await ensureAccount({ email, name: "Builder", role: "researcher" });
      const [A, B] = [`BPC ${t}`, `TB ${t}`];
      await seedPeptide(A);
      await seedPeptide(B);
      await signIn(page, email);

      // No cycles yet: the empty state leads to the builder.
      await page.goto(`${APP_ORIGIN}/app/cycles`);
      await expect(page.getByText("No cycles yet")).toBeVisible();
      await (await hydrated(page.getByRole("link", { name: "New cycle" }).last())).click();
      await page.getByRole("link", { name: /Start blank/ }).click();
      await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/new`);
      await addPeptide(page, A);
      await addPeptide(page, B);
      const [first, second] = [page.locator(".edit-plan").first(), page.locator(".edit-plan").last()];
      await expect(page.getByTestId("edit-plan").locator(".nm b")).toHaveText([A, B]);
      await shot(page, "builder-1-peptides", device, false);
      await first.getByTestId("edit-plan").click();
      await first.getByLabel("Length (days)").fill("28");
      await first.getByText("Days and units").click();
      await first.getByRole("button", { name: "mcg" }).click();
      await first.getByLabel(/Amount/).fill("250");
      await first.getByText("Vial calculator").click();
      await first.getByLabel("Vial (mg)").fill("10");
      await first.getByLabel("BAC water (mL)").fill("2");
      await first.getByRole("button", { name: "30" }).click();
      await expect(first.getByTestId("dose-units")).toHaveText("5 units");
      expect(await noSideScroll(page)).toBe(true);
      await shot(page, "builder-2-dose", device);
      await first.getByLabel("Time", { exact: true }).fill("08:00");
      await first.getByRole("button", { name: "Add break" }).click();
      await first.getByRole("button", { name: "Add phase" }).click();
      await first.getByLabel(/Amount/).nth(1).fill("500");
      await expect(first.getByTestId("builder-phase")).toHaveCount(3);
      await expect(first.getByTestId("builder-phase").last()).toContainText("Days 36–63");
      expect(await noSideScroll(page)).toBe(true);
      await shot(page, "builder-3-schedule", device);
      await expect(first).toContainText("5 units on the 30-unit syringe");
      await second.getByTestId("edit-plan").click();
      await second.getByLabel("Amount (mcg)").fill("2500");
      await second.getByLabel("Length (days)").fill("28");
      await second.getByRole("button", { name: "Weekdays" }).click();
      const weekdays = second.getByRole("group", { name: "Weekdays" });
      for (const day of ["Tue", "Wed", "Thu"]) await weekdays.getByRole("button", { name: day, exact: true }).click();
      await page.getByLabel("Name", { exact: true }).fill(`Scratch ${t}`);
      await page.getByLabel("Goal").fill("Recovery");
      expect(await noSideScroll(page)).toBe(true);
      await shot(page, "builder-4-review", device);
      await page.getByRole("button", { name: "Save cycle" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Cycle saved." })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Scratch ${t}`);
      await expect(page.getByTestId("cycle-status")).toHaveAttribute("data-status", "Upcoming");
      await expect(page.getByTestId("cycle-plan-card").nth(0).locator("[data-slot=saved-mixture]")).toContainText("5 units · 30-unit");
      await expect(page.getByTestId("cycle-plan-card").nth(1).locator("[data-slot=schedule]")).toHaveText("2.5 mg · Mon and Fri");
    });

    test("start from a template, then edit the future plan", async ({ page }) => {
      const t = tag();
      const email = uniqueEmail(`v2-template-${device}`);
      await ensureAccount({ email, name: "Copier", role: "researcher" });
      const [A, B] = [`BPC ${t}`, `TB ${t}`];
      const [aId, bId] = [await seedPeptide(A), await seedPeptide(B)];
      const template = await seedTemplate(t, [aId, bId]);
      await signIn(page, email);

      await page.goto(`${APP_ORIGIN}/app/cycles/templates`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("New cycle");
      await (await hydrated(page.getByTestId("cycle-template").filter({ hasText: template.name }))).click();
      await page.getByRole("link", { name: "Use as starting point" }).click();
      await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/new?template=${template.id}`);
      await expect(page.getByTestId("template-note")).toContainText("Your own copy");
      await expect(page.getByTestId("edit-plan").locator(".nm b")).toHaveText([A, B]);
      await page.getByTestId("edit-plan").first().click();
      await expect(page.getByLabel(/Amount/).first()).toHaveValue("250");
      await expect(page.locator(".edit-plan").first().getByTestId("builder-phase")).toHaveCount(2);
      await page.getByTestId("edit-plan").last().click();
      await expect(page.getByTestId("phase-editor").getByRole("group", { name: "Weekdays" }).locator("[aria-pressed=true]")).toHaveText(["Mon", "Thu"]);
      await page.getByTestId("edit-cycle-fields").click();
      await expect(page.getByLabel("Name", { exact: true })).toHaveValue(template.name);
      await page.getByLabel("Goal").fill("Recovery");
      await page.getByRole("button", { name: "Save cycle" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Cycle saved." })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(template.name);
      const cycleId = page.url().split("/").pop()!;

      // Edit future plan: the same flow, prefilled; A's dose from 250 to 300 mcg.
      await (await hydrated(page.getByRole("link", { name: "Edit future plan" }))).click();
      await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/${cycleId}/edit`);
      await expect(page.getByTestId("builder-title")).toHaveText("Edit cycle");
      await (await hydrated(page.getByTestId("edit-plan").first())).click();
      await (await hydrated(page.getByLabel(/Amount/).first())).fill("300");
      await page.getByRole("button", { name: "Save cycle" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Future plan updated. Recorded history is unchanged." })).toBeVisible();
      await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/${cycleId}`);
      await expect(page.getByTestId("cycle-plan-card").nth(0).locator("[data-slot=schedule]")).toHaveText("300 mcg · daily");
      const { data: cycle } = await serviceClient().from("cycles").select("current_revision").eq("id", cycleId).single();
      expect(cycle?.current_revision).toBe(2);
    });
  });
}

test.describe("editing a cycle: mixes, peptides and ending a phase", () => {
  test.use({ viewport: LAPTOP });

  test("an unchanged mix stays linked; a cleared one comes off the cycle and Today shows no units", async ({ page }) => {
    const seed = await seedCycles("mix-clear");
    const [planRow] = await ok(serviceClient().from("cycle_plans").select("id").eq("cycle_id", seed.cycleId).eq("peptide_id", seed.aId), "plan");
    const links = () =>
      ok(serviceClient().from("cycle_plan_mixtures").select("mixture_id, linked_at, unlinked_at").eq("plan_id", planRow.id).order("linked_at"), "links");
    const before = await links();
    expect(before).toEqual([expect.objectContaining({ unlinked_at: null })]);
    await signIn(page, seed.email);
    // A's 250 mcg of 10 mg in 2 mL: 5 units.
    await expect(page.getByTestId("today-hero").getByTestId("hero-name")).toHaveText(seed.A);
    await expect(page.getByTestId("today-hero").getByTestId("hero-units")).toHaveText("5");

    async function saveEdit(clear: boolean) {
      await page.goto(`${APP_ORIGIN}/app/cycles/${seed.cycleId}/edit`);
      const first = page.getByRole("region", { name: seed.A, exact: true });
      await (await hydrated(first.getByTestId("edit-plan"))).click();
      await (await hydrated(first.getByText("Vial calculator"))).click();
      await expect(first.getByLabel("Vial (mg)", { exact: true })).toHaveValue("10");
      await expect(first.getByLabel("BAC water")).toHaveValue("2");
      if (clear) {
        await first.getByLabel("Vial (mg)", { exact: true }).fill("");
        await first.getByLabel("BAC water").fill("");
        await expect(first.getByTestId("mix-note")).toContainText("Left empty, this peptide's mix comes off the cycle when you save");
      }
      await page.getByRole("button", { name: "Save cycle" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Future plan updated. Recorded history is unchanged." })).toBeVisible();
      await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/${seed.cycleId}`);
    }

    // Unchanged: the same link, as it was.
    await saveEdit(false);
    expect(await links()).toEqual(before);
    await expect(page.getByTestId("cycle-plan-card").nth(0).locator("[data-slot=saved-mixture]")).toContainText("5 units · 100-unit");

    // Cleared: the link ends; the mixture stays saved.
    await saveEdit(true);
    const after = await links();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ mixture_id: before[0].mixture_id, linked_at: before[0].linked_at });
    expect(after[0].unlinked_at).not.toBeNull();
    const [mixture] = await ok(serviceClient().from("mixtures").select("deleted_at").eq("id", before[0].mixture_id), "mixture");
    expect(mixture.deleted_at).toBeNull();
    await expect(page.getByTestId("cycle-plan-card").nth(0).locator("[data-slot=saved-mixture]")).toContainText("Set one up");

    await page.goto(`${APP_ORIGIN}/app/today`);
    await expect(page.getByTestId("today-hero").getByTestId("hero-name")).toHaveText(seed.A);
    await expect(page.getByTestId("today-hero").getByTestId("hero-mg")).toHaveText("250 mcg");
    await expect(page.getByTestId("today-hero").getByTestId("hero-units")).toHaveCount(0);
  });

  test("an upcoming peptide removed and re-added keeps its plan and its mix", async ({ page }) => {
    const t = tag();
    const email = uniqueEmail("v2-round-trip");
    await ensureAccount({ email, name: "Round Trip", role: "researcher" });
    const [A, C] = [`BPC ${t}`, `KPV ${t}`];
    const [aId, cId] = [await seedPeptide(A), await seedPeptide(C)];
    const db = await signedInClient(email);
    const cycleId = await createCycle(db, {
      name: `Round trip ${t}`,
      goal: "Recovery",
      timeZone: NOON,
      plans: [plan(aId, [interval(d(-3), d(20), "0.25", 1, "08:00")]), plan(cId, [interval(d(5), d(20), "0.5", 1, "20:00")])],
    });
    const plansOf = () => ok(serviceClient().from("cycle_plans").select("id, peptide_id").eq("cycle_id", cycleId), "plans");
    const cPlan = (await plansOf()).find((p) => p.peptide_id === cId)!.id;
    await ok(
      db.rpc("save_mixture", { p_peptide_id: cId, p_vial_mg: "10", p_liquid_ml: "2", p_syringe_units: 100, p_line_spacing: "2", p_plan_ids: [cPlan] }),
      "save_mixture",
    );
    const links = () => ok(serviceClient().from("cycle_plan_mixtures").select("mixture_id, linked_at, unlinked_at").eq("plan_id", cPlan), "links");
    const before = await links();
    await signIn(page, email);

    await page.goto(`${APP_ORIGIN}/app/cycles/${cycleId}/edit`);
    const selection = page.getByRole("region", { name: C, exact: true });
    await (await hydrated(selection.getByTestId("edit-plan"))).click();
    await (await hydrated(selection.getByRole("button", { name: "Remove", exact: true }))).click();
    await expect(selection).toHaveCount(0);
    await addPeptide(page, C);
    await selection.getByText("Vial calculator").click();
    // Its mix, as it was.
    await expect(selection.getByLabel("Vial (mg)", { exact: true })).toHaveValue("10");
    await expect(selection.getByLabel("BAC water")).toHaveValue("2");
    await page.getByRole("button", { name: "Save cycle" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Future plan updated. Recorded history is unchanged." })).toBeVisible();
    await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/${cycleId}`);
    expect(await plansOf()).toHaveLength(2);
    expect(await links()).toEqual(before);
  });

  test("End it now ends the whole plan, later phases included, and the cycle stays Ended with its history", async ({ page }) => {
    const t = tag();
    const email = uniqueEmail("v2-end-now");
    await ensureAccount({ email, name: "End Now", role: "researcher" });
    const A = `BPC ${t}`;
    const aId = await seedPeptide(A);
    const db = await signedInClient(email);
    // Daily at 20:00 in a zone where it is about noon: today's dose is still ahead, so the edit applies from today.
    // Then a break and a later phase.
    const name = `Phases ${t}`;
    const cycleId = await createCycle(db, {
      name,
      goal: "Recovery",
      timeZone: NOON,
      plans: [plan(aId, [interval(d(-3), d(10), "0.25", 1, "20:00"), pause(d(11), d(17)), interval(d(18), d(30), "0.5", 1, "20:00")])],
    });
    const rows = await ok(
      serviceClient()
        .from("cycle_revision_phases")
        .select("plan_id, phase_id, start_date, cycle_revision_plans!inner(cycle_id)")
        .eq("cycle_revision_plans.cycle_id", cycleId),
      "phase",
    );
    const phase = rows.find((row) => row.start_date === d(-3))!;
    await ok(
      db.rpc("confirm_dose", {
        p_request_key: randomUUID(),
        p_occurrence_key: `${phase.plan_id}:${phase.phase_id}:0`,
        p_seen_scheduled_at: noonZoneInstant(d(-3), "20:00"),
        p_seen_dose_mg: "0.25",
        p_seen_mixture_version_id: null as unknown as string,
        p_amount_mg: "0.25",
        p_actual_at: noonZoneInstant(d(-3), "20:00"),
        p_site: "Abdomen L",
      }),
      "confirm_dose",
    );
    await signIn(page, email);

    await page.goto(`${APP_ORIGIN}/app/cycles/${cycleId}/edit`);
    await (await hydrated(page.getByTestId("edit-plan").first())).click();
    await (await hydrated(page.getByText("Days and units").first())).click();
    await expect(page.getByTestId("builder-phase")).toHaveCount(3);
    await page.getByTestId("phase-editor").getByRole("button", { name: "End it now" }).click();
    // The break and the later phase go with it: nothing is planned after.
    await expect(page.getByTestId("builder-phase")).toHaveCount(1);
    await expect(page.getByTestId("phase-ending")).toHaveText(/^Ends /);
    await page.getByRole("button", { name: "Save cycle" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Future plan updated. Recorded history is unchanged." })).toBeVisible();
    await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/${cycleId}`);

    const phases = await ok(
      serviceClient().from("cycle_revision_phases").select("start_date, end_date, cycle_revision_plans!inner(cycle_id, revision_id)").eq("cycle_revision_plans.cycle_id", cycleId),
      "phases",
    );
    // Revision 1's three phases, and revision 2's one, ending yesterday.
    expect(phases.map((p) => `${p.start_date} ${p.end_date}`).sort()).toEqual(
      [`${d(-3)} ${d(-1)}`, `${d(-3)} ${d(10)}`, `${d(11)} ${d(17)}`, `${d(18)} ${d(30)}`].sort(),
    );
    const doses = await ok(serviceClient().from("dose_records").select("occurrence_key").eq("cycle_id", cycleId), "doses");
    expect(doses).toEqual([{ occurrence_key: `${phase.plan_id}:${phase.phase_id}:0` }]);
    await page.goto(`${APP_ORIGIN}/app/cycles`);
    await expect(page.locator('[data-testid=cycle-group][data-group=ended]').getByTestId("cycle-card").filter({ hasText: name })).toBeVisible();
  });
});
