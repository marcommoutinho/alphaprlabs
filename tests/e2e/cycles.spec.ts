// Signal's custom and template builder, validation, per-plan mix links,
// time zones, revisions and ownership against local Supabase.
import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { APP_ORIGIN } from "../../playwright.config";
import { ensureAccount, hydrated, serviceClient, signedInClient, signInAs, uniqueEmail } from "../support/local-supabase";
import { saveTemplateAs } from "../support/admin-writers";

const RESEARCHER = { email: uniqueEmail("s9-builder"), name: "Builder Researcher" };
const OTHER = { email: uniqueEmail("s9-builder-other"), name: "Other Researcher" };
const ADMIN = { email: uniqueEmail("s9-builder-admin"), name: "Builder Admin" };
const ZONE = "America/Vancouver";

test.use({ timezoneId: ZONE });

test.beforeAll(async () => {
  await ensureAccount({ ...RESEARCHER, role: "researcher" });
  await ensureAccount({ ...OTHER, role: "researcher" });
  await ensureAccount({ ...ADMIN, role: "admin" });
});

const issue = (page: Page) => page.getByTestId("builder-issue");
const phaseItem = (page: Page, index: number) => page.getByTestId("builder-phase").nth(index);
const start = (page: Page) => page.getByLabel("Cycle starts");

/** The whole issue list, opened from "(+N more)". */
async function allIssues(page: Page, more: string) {
  await page.getByRole("button", { name: more }).click();
  return page.getByRole("list", { name: "Everything to fix" }).locator("li");
}

async function seedPeptide(name: string, available = true) {
  const { data, error } = await serviceClient()
    .from("peptides")
    .insert({ name, information: `[Supplied information for ${name}]`, available })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not seed ${name}: ${error?.message ?? "no row"}`);
  return data.id;
}

/** The stored cycle by name (secret key): current revision number, zone and plans by position. */
async function storedCycle(name: string) {
  const db = serviceClient();
  const { data: cycle, error } = await db.from("cycles").select("id, current_revision, template_name").eq("name", name).single();
  if (error || !cycle) throw new Error(`No cycle ${name}: ${error?.message ?? "no row"}`);
  const { data: revisions, error: revError } = await db
    .from("cycle_revisions")
    .select("number, time_zone, cycle_revision_plans(position, plan_id, peptide_id, effective_from, cycle_revision_phases(kind, start_date, end_date, dose_mg::text, local_time, schedule_type, every_days, weekdays, dose_change_mg::text))")
    .eq("cycle_id", cycle.id)
    .order("number");
  if (revError || !revisions) throw new Error(`No revisions for ${name}: ${revError?.message ?? "no rows"}`);
  return {
    ...cycle,
    revisions: revisions.map((revision) => ({
      ...revision,
      plans: [...revision.cycle_revision_plans]
        .sort((a, b) => a.position - b.position)
        .map((p) => ({ ...p, phases: [...p.cycle_revision_phases].sort((a, b) => a.start_date.localeCompare(b.start_date)) })),
    })),
  };
}

/** A local date `days` from today in `zone`. */
function localDay(days: number, zone: string) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function startAfterZone(page: Page, zone: string) {
  await page.getByLabel("Time zone").selectOption(zone);
  return start(page).inputValue();
}

async function add(page: Page, name: string) {
  await (await hydrated(page.getByRole("button", { name: "Add peptide" }))).click();
  await page.getByLabel("Search peptides").fill(name);
  await page.getByRole("button", { name: "Add " + name, exact: true }).click();
}

test("a researcher builds a multi-peptide custom cycle, with the designed validation", async ({ page }) => {
  const t = randomBytes(3).toString("hex");
  const [A, B, C] = [`Builder A ${t}`, `Builder B ${t}`, `Builder C ${t}`];
  const aId = await seedPeptide(A);
  await seedPeptide(B);
  await seedPeptide(C, false);
  const name = `Custom ${t}`;

  await signInAs(page, APP_ORIGIN, RESEARCHER.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  await page.goto(`${APP_ORIGIN}/app/cycles`);
  await (await hydrated(page.getByRole("link", { name: "New cycle" }).first())).click();
  await page.getByRole("link", { name: /Start blank/ }).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/new`);
  await expect(page.getByTestId("builder-title")).toHaveText("New cycle");
  const save = page.getByRole("button", { name: "Save cycle" });
  await (await hydrated(save)).click();
  await expect(issue(page)).toHaveText("Add at least one peptide.");
  // A peptide no longer offered isn't listed.
  await page.getByRole("button", { name: "Add peptide" }).click();
  const search = page.getByLabel("Search peptides");
  await search.fill(C);
  await expect(page.getByText(`No peptides match “${C}”.`)).toBeVisible();
  await search.fill(t);
  await expect(page.getByTestId("all-peptides").getByRole("button")).toHaveCount(2);
  await page.getByRole("button", { name: A }).click();
  await add(page, B);
  await expect(page.getByTestId("edit-plan").locator(".nm b")).toHaveText([A, B]);
  await expect(issue(page)).toHaveCount(0);
  const first = page.locator(".edit-plan").first();
  const second = page.locator(".edit-plan").nth(1);
  await expect(second.getByTestId("edit-plan")).toHaveAttribute("aria-expanded", "true");
  await second.getByLabel("Amount (mcg)").fill("300");
  await second.getByLabel("Length (days)").fill("28");
  await first.getByTestId("edit-plan").click();
  await first.getByLabel("Length (days)").fill("28");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Goal").fill("Recomposition");
  const dose = first.getByLabel(/Amount/);
  await save.click();
  await expect(issue(page)).toHaveText(`${A} · Phase 1: needs a dose above 0.`);
  await first.getByText("Days and units").click();
  await first.getByRole("button", { name: "mg", exact: true }).click();
  await dose.fill("0,4");
  await first.getByRole("button", { name: "mcg" }).click();
  await expect(dose).toHaveValue("400");
  await first.getByText("Vial calculator").click();
  await first.getByLabel("BAC water").fill("2");
  await save.click();
  await expect(issue(page)).toHaveText(`${A}: enter the vial strength in mg, or leave the mix empty.`);
  await first.getByLabel("Vial (mg)").fill("10");
  await expect(first.getByTestId("dose-units")).toHaveText("8 units");
  await expect(start(page)).toHaveValue(localDay(1, ZONE));
  await first.getByRole("button", { name: "Every N days" }).click();
  await first.getByLabel("Every (days)").fill("0");
  await first.getByLabel("Time", { exact: true }).fill("20:00");
  await first.getByRole("button", { name: "Add break" }).click();
  const rest = phaseItem(page, 1);
  await rest.locator("summary").click();
  await expect(rest.getByLabel("Starts on day")).toHaveValue("29");
  await rest.getByLabel("Starts on day").fill("20");
  await save.click();
  await expect(issue(page)).toHaveText(`${A} · Phase 1: repeat every 1 day or more.`);
  await expect(await allIssues(page, "(+1 more)")).toHaveText([`${A} · Phase 1: repeat every 1 day or more.`, `${A}: Phase 1 and break overlap.`]);
  await rest.getByLabel("Starts on day").fill("29");
  await expect(rest.locator("[data-slot=span]")).toContainText("Days 29–35");
  await first.getByLabel("Every (days)").fill("5");
  await second.getByTestId("edit-plan").click();
  await second.getByRole("button", { name: "Weekdays" }).click();
  const days = second.getByRole("group", { name: "Weekdays" });
  await expect(days.getByRole("button")).toHaveText(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await days.getByRole("button", { name: day }).click();
  await second.getByText("Days and units").click();
  await second.getByLabel("Starts on day").fill("3");
  await second.getByLabel("Length (days)").fill("38");
  await save.click();
  await expect(issue(page)).toHaveText(`${B} · Phase 1: choose at least one weekday.`);
  await days.getByRole("button", { name: "Tue" }).click();
  await days.getByRole("button", { name: "Thu" }).click();
  await page.locator("summary", { hasText: "Time zone" }).click();
  await expect(page.getByLabel("Time zone")).toHaveValue(ZONE);
  expect(await startAfterZone(page, "Pacific/Kiritimati")).toBe(localDay(1, "Pacific/Kiritimati"));
  expect(await startAfterZone(page, "Pacific/Pago_Pago")).toBe(localDay(1, "Pacific/Pago_Pago"));
  expect(await startAfterZone(page, ZONE)).toBe(localDay(1, ZONE));
  await start(page).fill(localDay(2, ZONE));
  expect(await startAfterZone(page, "Pacific/Kiritimati")).toBe(localDay(2, ZONE));
  await start(page).fill(localDay(1, ZONE));
  expect(await startAfterZone(page, ZONE)).toBe(localDay(1, ZONE));
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByLabel("Goal").fill("");
  await save.click();
  await expect(issue(page)).toHaveText("Give the cycle a name.");
  await expect(await allIssues(page, "(+1 more)")).toHaveText(["Give the cycle a name.", "Add a goal — results are reviewed against it."]);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Goal").fill("Recomposition");
  await page.getByLabel("Starting baseline").fill("82.4 kg");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Cycle saved." })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`^${APP_ORIGIN}/app/cycles/[0-9a-f-]{36}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);

  const stored = await storedCycle(name);
  expect(stored).toMatchObject({ current_revision: 1, template_name: "" });
  expect(stored.revisions).toHaveLength(1);
  expect(stored.revisions[0].time_zone).toBe(ZONE);
  const [pa, pb] = stored.revisions[0].plans;
  expect(pa.phases.map((p) => [p.kind, p.start_date, p.end_date, p.dose_mg, p.local_time, p.every_days])).toEqual([
    ["active", localDay(1, ZONE), localDay(28, ZONE), "0.4", "20:00", 5],
    ["break", localDay(29, ZONE), localDay(35, ZONE), null, null, null],
  ]);
  expect(pb.phases).toMatchObject([
    { kind: "active", schedule_type: "weekdays", weekdays: [2, 4], dose_mg: "0.3", start_date: localDay(3, ZONE), end_date: localDay(40, ZONE) },
  ]);
  // A's mix is saved with the cycle and linked to its plan; B has none.
  const links = await serviceClient().from("cycle_plan_mixtures").select("plan_id, peptide_id, mixture_id, unlinked_at").in("plan_id", [pa.plan_id, pb.plan_id]);
  expect(links.data).toEqual([expect.objectContaining({ plan_id: pa.plan_id, peptide_id: aId, unlinked_at: null })]);
  const versions = await serviceClient().from("mixture_versions").select("vial_mg, liquid_ml, syringe_units").eq("mixture_id", links.data![0].mixture_id);
  expect(versions.data).toEqual([{ vial_mg: 10, liquid_ml: 2, syringe_units: 100 }]);
});

test("a template copy stays the researcher's own when the admin edits the template, and its future plan can change", async ({ page }) => {
  const t = randomBytes(3).toString("hex");
  const [A, B] = [`Copy A ${t}`, `Copy B ${t}`];
  const aId = await seedPeptide(A);
  const bId = await seedPeptide(B);
  const withdrawnName = `Copy withdrawn ${t}`;
  const withdrawn = await seedPeptide(withdrawnName);
  const templateName = `Recomp starter ${t}`;
  const adminDb = await signedInClient(ADMIN.email);
  const phases = (dose: string) => [
    { kind: "active", offset_days: 0, length_days: 29, dose_mg: dose, local_time: "20:00", schedule_type: "interval", every_days: 5 },
    { kind: "break", offset_days: 29, length_days: 7 },
  ];
  const plans = [
    { peptide_id: aId, phases: phases("0.4") },
    { peptide_id: bId, phases: [{ kind: "active", offset_days: 0, length_days: 40, dose_mg: "0.3", local_time: "07:30", schedule_type: "weekdays", weekdays: [1, 3, 5] }] },
  ];
  const { data: templateId, error } = await saveTemplateAs(adminDb, { p_name: templateName, p_guidance: "", p_plans: plans });
  if (error || !templateId) throw new Error(`Could not create the template: ${error?.message ?? "no id"}`);
  const withdrawnTemplate = `With withdrawn ${t}`;
  const { data: withdrawnTemplateId, error: withdrawnError } = await saveTemplateAs(adminDb, {
    p_name: withdrawnTemplate,
    p_guidance: "",
    p_plans: [{ peptide_id: withdrawn, phases: phases("1") }],
  });
  if (withdrawnError || !withdrawnTemplateId) throw new Error(`Could not create the template: ${withdrawnError?.message ?? "no id"}`);
  const { error: withdrawError } = await serviceClient().from("peptides").update({ available: false }).eq("id", withdrawn);
  if (withdrawError) throw new Error(`Could not withdraw: ${withdrawError.message}`);

  await signInAs(page, APP_ORIGIN, RESEARCHER.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);

  // A template naming a peptide no longer offered can still be copied, and the
  // copy keeps it (Marco, 2026-09-26); the library list still doesn't offer it.
  await page.goto(`${APP_ORIGIN}/app/cycles/new?template=${withdrawnTemplateId}`);
  const kept = page.locator(".edit-plan").filter({ hasText: withdrawnName });
  await expect(kept).toBeVisible();
  await expect(kept).toContainText("Not offered");
  await (await hydrated(page.getByRole("button", { name: "Add peptide" }))).click();
  await page.getByLabel("Search peptides").fill(withdrawnName);
  await expect(page.getByTestId("all-peptides").getByRole("button")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await kept.getByTestId("edit-plan").click();
  await page.getByTestId("edit-cycle-fields").click();
  await expect(kept.getByLabel(/Amount/)).toHaveValue("1");
  await page.getByLabel("Goal").fill("Keep it");
  await page.getByRole("button", { name: "Save cycle" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cycle saved." })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(withdrawnTemplate);
  const keptCopy = await storedCycle(withdrawnTemplate);
  expect(keptCopy.revisions[0].plans.map((p) => p.peptide_id)).toEqual([withdrawn]);

  await page.goto(`${APP_ORIGIN}/app/cycles/new?template=${templateId}`);
  await expect(page.getByTestId("template-note")).toContainText("Your own copy of the template, your own responsibility.");
  await expect(page.getByTestId("edit-plan").locator(".nm b")).toHaveText([A, B]);
  await (await hydrated(page.getByTestId("edit-plan").first())).click();
  await expect(page.getByLabel(/Amount/).first()).toHaveValue("400");
  // Day 1 is tomorrow in the cycle's zone (the device's, suggested).
  const tomorrow = localDay(1, ZONE);
  await expect(start(page)).toHaveValue(tomorrow);
  await expect(page.getByTestId("builder-phase")).toHaveCount(2);
  await expect(phaseItem(page, 1)).toHaveAttribute("data-kind", "break");
  await expect(phaseItem(page, 1)).toContainText("Break");
  await page.getByTestId("edit-plan").last().click();
  await expect(page.getByTestId("builder-phase")).toHaveCount(1);
  await expect(page.getByLabel(/Amount/)).toHaveValue("300");
  await page.getByTestId("edit-cycle-fields").click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(templateName);
  await page.getByLabel("Goal").fill("Recomp");
  await page.getByRole("button", { name: "Save cycle" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cycle saved." })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(templateName);
  const copied = await storedCycle(templateName);
  expect(copied.template_name).toBe(templateName);

  // The admin edits the template: the copy is unchanged.
  const edited = [{ peptide_id: aId, phases: phases("0.9") }];
  const { error: editError } = await saveTemplateAs(adminDb, { p_id: templateId, p_name: `${templateName} v2`, p_guidance: "New", p_plans: edited });
  if (editError) throw new Error(`Could not edit the template: ${editError.message}`);
  expect(await storedCycle(templateName)).toEqual(copied);

  // Edit future plan: the builder shows the copy, and a dose change is saved as revision 2.
  await page.goto(`${APP_ORIGIN}/app/cycles/${copied.id}/edit`);
  await expect(page.getByTestId("builder-title")).toHaveText("Edit cycle");
  await expect(page.getByTestId("edit-plan").locator("b")).toHaveText([A, B]);
  await (await hydrated(page.getByTestId("edit-cycle-fields"))).click();
  await page.getByTestId("edit-plan").first().click();
  const dose = await hydrated(page.getByLabel(/Amount/).first());
  await expect(dose).toHaveValue("400");
  await dose.fill("500");
  await expect(start(page)).toHaveValue(tomorrow);
  await expect(page.getByLabel("Time zone")).toHaveValue(ZONE);
  await page.getByRole("button", { name: "Save cycle" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Future plan updated. Recorded history is unchanged." })).toBeVisible();
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles/${copied.id}`);
  const revised = await storedCycle(templateName);
  expect(revised.current_revision).toBe(2);
  expect(revised.revisions[0]).toEqual(copied.revisions[0]);
  expect(revised.revisions[1].plans[0].phases[0]).toMatchObject({ dose_mg: "0.5", start_date: tomorrow });

  // Nobody else can open it.
  await page.context().clearCookies();
  await signInAs(page, APP_ORIGIN, OTHER.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  await page.goto(`${APP_ORIGIN}/app/cycles/${copied.id}/edit`);
  await expect(page.getByText("This page could not be found.")).toBeVisible();
});

test("the builder works at phone width", async ({ page }) => {
  const t = randomBytes(3).toString("hex");
  const A = `Phone builder ${t}`;
  await seedPeptide(A);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, APP_ORIGIN, RESEARCHER.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  await page.goto(`${APP_ORIGIN}/app/cycles/new`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New cycle");
  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await add(page, A);
  await page.getByLabel(/Amount/).fill("250");
  await page.getByLabel("Length (days)").fill("28");
  await page.getByLabel("Vial (mg)").fill("10");
  await expect(page.getByTestId("plan-vials")).toContainText(/1\s*vial needed/);
  await page.getByRole("button", { name: "Add break" }).click();
  await expect(page.getByTestId("lane-preview")).toBeVisible();
  expect(await noSideScroll()).toBe(true);
  await page.locator("summary", { hasText: "Time zone" }).click();
  // One column: the time zone sits below the name.
  const [nameBox, zoneBox] = [await page.getByLabel("Name", { exact: true }).boundingBox(), await page.getByLabel("Time zone").boundingBox()];
  expect(zoneBox!.y).toBeGreaterThan(nameBox!.y + nameBox!.height);
  expect(await noSideScroll()).toBe(true);
});
