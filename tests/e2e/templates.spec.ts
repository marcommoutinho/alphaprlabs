// V7 A10 / D7 Templates, against the real local Supabase: an admin creates a
// template with two peptides and a break (Publish waits until it is valid;
// the draft stage itself: template-drafts.spec.ts), edits it ("updated for future copies"), and keeps saving it after
// one of its peptides stops being offered (Marco, 2026-09-26); once removed,
// that peptide can't be added back. Phone and laptop, light and dark; a
// researcher reaches none of it. Templates and the library are shared by
// every run, so rows are found by their unique names. Exact rules and the
// SQL checks: tests/integration/templates.test.ts and admin-content.test.ts.
import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { APP_ORIGIN } from "../../playwright.config";
import { saveTemplateAs } from "../support/admin-writers";
import { ensureAccount, hydrated, ok, serviceClient, signedInClient, signInAs, uniqueEmail } from "../support/local-supabase";
import { shot as saveShot, STATIC_TAB_BAR } from "../support/shots";
import { stallRefresh } from "../support/stall-refresh";

const ADMIN = { email: uniqueEmail("v7-tpl-admin"), name: "Templates Admin" };
const RESEARCHER = { email: uniqueEmail("v7-tpl-researcher"), name: "Templates Researcher" };
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 820 };

test.beforeAll(async () => {
  await ensureAccount({ ...ADMIN, role: "admin" });
  await ensureAccount({ ...RESEARCHER, role: "researcher" });
});

/** Screenshots only when asked for (SHOTS_DIR, tests/support/shots.ts). */
const shot = (page: Page, name: string) => saveShot(page, `v7-${name}`, { style: STATIC_TAB_BAR });
const unique = (label: string) => `${label} ${randomBytes(3).toString("hex")}`;
const card = (page: Page, name: string) => page.getByTestId("template-card").filter({ hasText: name });
/** A peptide's card: a region named after the peptide (its heading may carry "Not offered"). */
const peptideCard = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).and(page.getByTestId("template-peptide"));
const toast = (page: Page) => page.locator('[data-slot="toast"]');
/** The editor's issues: the first shown, then every message in order when expanded. */
const firstIssue = (page: Page) => page.getByTestId("builder-issue");
const allIssues = (page: Page) => page.getByRole("list", { name: "Everything to fix" }).getByRole("listitem");

async function seedPeptide(name: string) {
  const [row] = await ok(
    serviceClient()
      .from("peptides")
      .insert({ name, information: `[Supplied information for ${name}]`, available: true })
      .select("id"),
    name,
  );
  return row.id as string;
}

async function storedTemplate(name: string) {
  const [row] = await ok(
    serviceClient()
      .from("cycle_templates")
      .select(
        "id, version, guidance, updated_at, cycle_template_plans(position, peptide_id, cycle_template_phases(kind, offset_days, length_days, dose_mg::text, schedule_type, every_days, weekdays))",
      )
      .eq("name", name),
    name,
  );
  return row;
}

async function openTemplates(page: Page) {
  await signInAs(page, APP_ORIGIN, ADMIN.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  await page.goto(`${APP_ORIGIN}/admin/library/templates`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Library");
  await expect(page.getByRole("navigation", { name: "Library" }).locator('[aria-current="page"]')).toHaveText(/^Templates · \d+$/);
}

async function addPeptide(page: Page, name: string) {
  await page.getByTestId("add-peptide-phone").click();
  await page.getByTestId("peptide-picker").getByRole("button", { name, exact: true }).click();
  await expect(page.getByTestId("peptide-picker")).toHaveCount(0);
}

test("laptop: a save whose refreshed page never arrives frees the editor after the wait, and says so", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LAPTOP);
  const name = unique("V7 Stalled template");
  const peptideId = await seedPeptide(unique("V7 Stall peptide"));
  const phases = [
    { kind: "active", offset_days: 0, length_days: 7, dose_mg: "0.4", local_time: "08:00", schedule_type: "interval", every_days: 1 },
  ];
  const saved = await saveTemplateAs(await signedInClient(ADMIN.email), { p_name: name, p_plans: [{ peptide_id: peptideId, phases }] });
  expect(saved.error).toBeNull();
  await openTemplates(page);
  await page.goto(`${APP_ORIGIN}/admin/library/templates/${saved.data}`);

  // The save is answered; the refreshed page (the editor at version 2) never comes.
  const stall = await stallRefresh(page, `/admin/library/templates/${saved.data}`);
  await (await hydrated(page.getByTestId("template-guidance"))).fill("Saved during the stall.");
  await page.getByTestId("save-publish").click();
  await expect(toast(page)).toContainText("Template updated for future copies. Existing cycles unchanged.");
  // Still busy while it's awaited: typing now would be dropped when it lands.
  await expect(page.getByTestId("save-publish")).toBeDisabled();
  await expect.poll(async () => (await storedTemplate(name)).version).toBe(2);

  // After the wait and one more refresh: usable again, and it says the page is the one from before.
  await expect(toast(page)).toContainText("Saved. Couldn't load the latest version.", { timeout: 30_000 });
  await expect(toast(page).getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(page.getByTestId("save-publish")).toBeEnabled();
  await expect(page.getByTestId("template-guidance")).toBeEditable();
  expect(stall.actions).toBe(1);
  expect(stall.held).toBeGreaterThanOrEqual(2);
  expect(await storedTemplate(name)).toMatchObject({ version: 2, guidance: "Saved during the stall." });
});

test("laptop: a new template whose page never arrives stays locked until reloaded, so it is created once", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LAPTOP);
  const A = unique("V7 Newstall peptide");
  await seedPeptide(A);
  const name = unique("V7 New stalled template");
  await openTemplates(page);
  await page.getByTestId("library-add").click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/admin/library/templates/new`);
  await (await hydrated(page.getByTestId("template-name"))).fill(name);
  await addPeptide(page, A);
  await peptideCard(page, A).getByTestId("phase-dose").fill("1");
  await expect(page.getByTestId("builder-issues")).toHaveCount(0);

  // The create is answered; the new template's page never comes.
  const stall = await stallRefresh(page, (path) => path.startsWith("/admin/library/templates"));
  await page.getByTestId("save-draft").click();
  await expect(toast(page)).toContainText(`Draft saved · ${name}. Researchers can't see it.`);
  await expect(toast(page)).toContainText("Saved. Couldn't load the latest version.", { timeout: 30_000 });

  // The template exists but this page doesn't know it: the form stays locked, and says Reload opens it.
  await expect(page.getByTestId("template-reload-note")).toHaveText("Saved. Reload to open it and keep editing.");
  await expect(page.getByTestId("save-draft")).toBeDisabled();
  await expect(page.getByTestId("add-peptide-phone")).toBeDisabled();
  // Inert: nothing in the form takes focus, so nothing can be typed.
  await expect(page.locator('[inert] [data-testid="template-name"]')).toHaveCount(1);
  await page.getByTestId("template-name").focus();
  await expect(page.getByTestId("template-name")).not.toBeFocused();
  await page.getByTestId("save-draft").dispatchEvent("click");
  await page.waitForTimeout(1_000);
  expect(stall.actions).toBe(1);
  const created = await ok(serviceClient().from("cycle_templates").select("id").eq("name", name), "created");
  expect(created).toHaveLength(1);

  // Reload opens the saved template.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await toast(page).getByRole("button", { name: "Reload" }).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/admin/library/templates/${created[0].id}`);
  await expect(page.getByTestId("template-name")).toHaveValue(name);
  expect(await ok(serviceClient().from("cycle_templates").select("id").eq("name", name), "created")).toHaveLength(1);
});

test("laptop: create and edit a template, then keep saving it with a peptide no longer offered", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LAPTOP);
  const [A, W] = [unique("V7 Tpl A"), unique("V7 Tpl W")];
  await seedPeptide(A);
  const w = await seedPeptide(W);
  const name = unique("V7 Recovery template");
  await openTemplates(page);

  await page.getByTestId("library-add").click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/admin/library/templates/new`);
  // A new template is a draft until published (the peptide editor's state line); no footer note yet.
  await expect(page.getByTestId("template-state-line")).toHaveText("New · not visible to researchers until published");
  await expect(page.getByTestId("template-meta")).toHaveCount(0);
  await expect(page.getByTestId("template-footer-note")).toHaveText("");
  await expect(page.getByTestId("save-draft")).toHaveText("Save draft");
  await expect(page.getByTestId("save-publish")).toHaveText("Save and publish");

  // The designed messages, first failure first: Save template says why, then waits while it is invalid.
  await (await hydrated(page.getByTestId("save-publish"))).click();
  await expect(firstIssue(page)).toHaveText("Name is required.");
  await expect(page.getByTestId("save-publish")).toBeDisabled();
  await expect(page.getByTestId("save-draft")).toBeDisabled();
  await page.getByTestId("template-name").fill(name);
  await expect(firstIssue(page)).toHaveText("Add at least one peptide — an empty template can't be saved.");
  await addPeptide(page, A);
  await addPeptide(page, W);
  await expect(page.getByTestId("template-timeline")).toBeVisible();
  // Only offered peptides not in the template are offered.
  await page.getByTestId("add-peptide-phone").click();
  await expect(page.getByTestId("peptide-picker").getByRole("button", { name: A, exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("peptide-picker")).toHaveCount(0);

  // Every message, in order: per peptide its phases, then its overlaps; then the next peptide.
  const a = peptideCard(page, A);
  const wCard = peptideCard(page, W);
  await a.getByTestId("add-break").click();
  await expect(a.getByTestId("phase-row")).toHaveCount(2);
  await expect(a.getByTestId("phase-row").nth(1)).toHaveAttribute("data-kind", "break");
  await expect(a.getByTestId("phase-from").nth(1)).toHaveValue("29");
  await a.getByTestId("phase-from").nth(1).fill("20");
  await expect(firstIssue(page)).toHaveText(`${A}, phase 1: enter a dose above 0 mg.`);
  await expect(allIssues(page)).toHaveText([
    `${A}, phase 1: enter a dose above 0 mg.`,
    `${A}: phases overlap at day 20.`,
    `${W}, phase 1: enter a dose above 0 mg.`,
  ]);
  await page.getByRole("button", { name: "(show less)" }).click();
  await expect(page.getByRole("button", { name: "(+2 more)" })).toBeVisible();
  await expect(allIssues(page)).toHaveCount(0);
  await expect(page.getByTestId("save-publish")).toBeDisabled();
  await a.getByTestId("phase-dose").first().fill("250");
  await a.getByTestId("phase-unit").first().getByRole("button", { name: "mcg", exact: true }).click();
  await expect(firstIssue(page)).toHaveText(`${A}: phases overlap at day 20.`);
  await expect(page.getByRole("button", { name: "(+1 more)" })).toBeVisible();
  await a.getByTestId("phase-from").nth(1).fill("29");
  await expect(firstIssue(page)).toHaveText(`${W}, phase 1: enter a dose above 0 mg.`);
  await expect(page.getByRole("button", { name: /more\)$/ })).toHaveCount(0);
  await wCard.getByTestId("phase-dose").fill("1");
  await wCard.getByTestId("phase-unit").getByRole("button", { name: "mg", exact: true }).click();
  await wCard.getByTestId("phase-schedule").getByRole("button", { name: "Weekdays", exact: true }).click();
  // Mon, Wed and Fri are on by default.
  await expect(wCard.getByRole("button", { name: "Mon" })).toHaveAttribute("aria-pressed", "true");
  await wCard.getByRole("button", { name: "Tue" }).click();
  await wCard.getByRole("button", { name: "Thu" }).click();
  await expect(page.getByTestId("builder-issues")).toHaveCount(0);
  await expect(page.getByTestId("save-publish")).toBeEnabled();
  await page.getByTestId("save-publish").click();
  await expect(toast(page)).toContainText(`${name} published. Researchers can see it now.`);
  await expect(page).toHaveURL(/\/admin\/library\/templates\/[0-9a-f-]{36}$/);

  // Created published: version 1; the editor offers Move to draft and Save and publish.
  const created = await storedTemplate(name);
  expect(created.version).toBe(1);
  await expect(page.getByTestId("template-editor")).toHaveAttribute("data-state", "published");
  await expect(page.getByTestId("template-state-line")).toHaveCount(0);
  await expect(page.getByTestId("move-to-draft")).toHaveText("Move to draft");
  await expect(page.getByTestId("save-publish")).toHaveText("Save and publish");
  await expect(page.getByTestId("template-meta")).toHaveText(/^42 days · not used yet · updated \w{3} \d+$/);
  const plans = [...created.cycle_template_plans].sort((x, y) => x.position - y.position);
  expect(
    plans.map((plan) =>
      plan.cycle_template_phases.map((phase) => [
        phase.kind,
        phase.offset_days,
        phase.length_days,
        phase.dose_mg === null ? null : Number(phase.dose_mg),
      ]),
    ),
  ).toEqual([
    [
      ["active", 0, 28, 0.25],
      ["break", 28, 14, null],
    ],
    [["active", 0, 28, 1]],
  ]);
  expect(plans[0].cycle_template_phases[0]).toMatchObject({ schedule_type: "interval", every_days: 1 });
  expect(plans[1].cycle_template_phases[0]).toMatchObject({ schedule_type: "weekdays" });
  expect([...(plans[1].cycle_template_phases[0].weekdays ?? [])].sort()).toEqual([1, 2, 3, 4, 5]);

  // Saving unchanged content keeps "updated" and the version; a real change moves both, one version per save.
  await (await hydrated(page.getByTestId("save-publish"))).click();
  await expect(toast(page)).toContainText("Template updated for future copies. Existing cycles unchanged.");
  await expect
    .poll(async () => (await ok(serviceClient().from("admin_content_changes").select("changed").eq("target_id", created.id), "log")).length)
    .toBe(2);
  expect(await storedTemplate(name)).toMatchObject({ version: 1, updated_at: created.updated_at });
  await (await hydrated(page.getByTestId("template-guidance"))).fill("Take in the morning.");
  await page.getByTestId("save-publish").click();
  await expect.poll(async () => (await storedTemplate(name)).version).toBe(2);
  const edited = await storedTemplate(name);
  expect(edited.guidance).toBe("Take in the morning.");
  // Moved, not necessarily later: this machine's clock steps back about 2 s now and then.
  expect(edited.updated_at).not.toBe(created.updated_at);

  // W stops being offered: the list and the editor say so, and the template still saves with it.
  await ok(serviceClient().from("peptides").update({ available: false }).eq("id", w), "withdraw W");
  await page.goto(`${APP_ORIGIN}/admin/library/templates`);
  await expect(card(page, name)).toHaveAttribute("data-withdrawn", "");
  // The withdrawn line comes in addition to the usage line.
  await expect(card(page, name).getByTestId("template-usage")).toHaveText(/^Not used yet · updated \w{3} \d+$/);
  await expect(card(page, name).getByTestId("template-withdrawn")).toHaveText(`Includes ${W}, no longer offered`);
  await card(page, name).click();
  await expect(page.getByTestId("template-withdrawn-notice")).toHaveText(
    `${W} is no longer offered. The template keeps it and researchers who start from it still get it; once removed, it can't be added back.`,
  );
  await (await hydrated(page.getByTestId("template-guidance"))).fill("Take in the morning, with water.");
  await page.getByTestId("save-publish").click();
  await expect(toast(page)).toContainText("Template updated for future copies. Existing cycles unchanged.");
  await expect.poll(async () => (await storedTemplate(name)).version).toBe(3);
  expect((await storedTemplate(name)).cycle_template_plans).toHaveLength(2);

  // Removed, W can't be added back: the picker offers only peptides still offered.
  await peptideCard(page, W).getByTestId("remove-peptide").click();
  await expect(page.getByTestId("template-withdrawn-notice")).toHaveCount(0);
  await page.getByTestId("add-peptide-phone").click();
  const picker = page.getByTestId("peptide-picker");
  await expect(picker.getByRole("button", { name: A, exact: true })).toHaveCount(0);
  await expect(picker.getByRole("button", { name: W, exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await page.getByTestId("save-publish").click();
  await expect(toast(page)).toContainText("Template updated for future copies. Existing cycles unchanged.");
  await expect.poll(async () => (await storedTemplate(name)).cycle_template_plans.length).toBe(1);
  await page.goto(`${APP_ORIGIN}/admin/library/templates`);
  await expect(card(page, name)).not.toHaveAttribute("data-withdrawn", "");
});

for (const scheme of ["light", "dark"] as const) {
  test(`templates on a phone and a laptop (${scheme})`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(PHONE);
    const A = unique("V7 Tpl Phone");
    await seedPeptide(A);
    const name = unique(`V7 Phone template ${scheme}`);
    await openTemplates(page);
    await expect(page.getByTestId("templates")).toBeVisible();
    await shot(page, `templates-list-phone-${scheme}`);

    // The phone's round + opens the full-screen editor.
    await page.getByTestId("library-add").click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/admin/library/templates/new`);
    await (await hydrated(page.getByTestId("template-name"))).fill(name);
    await page.getByTestId("add-peptide-phone").click();
    await page.getByTestId("peptide-picker").getByRole("button", { name: A, exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await peptideCard(page, A).getByTestId("phase-dose").fill("500");
    await peptideCard(page, A).getByTestId("phase-unit").getByRole("button", { name: "mcg", exact: true }).click();
    await shot(page, `templates-editor-phone-${scheme}`);
    await expect(page.getByTestId("save-draft")).toHaveText("Save draft");
    await expect(page.getByTestId("save-publish")).toHaveText("Save and publish");
    await page.getByTestId("save-publish").click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/admin/library/templates`);
    await expect(toast(page)).toContainText(`${name} published. Researchers can see it now.`);
    await expect(card(page, name)).toContainText("28 days");

    await page.setViewportSize(LAPTOP);
    await page.reload();
    await expect(card(page, name)).toBeVisible();
    await shot(page, `templates-list-laptop-${scheme}`);
    await card(page, name).click();
    await expect(page.getByTestId("template-editor")).toBeVisible();
    await expect(page.getByTestId("template-footer-note")).toHaveText(
      "Saving changes future copies only. No cycle has been started from this template yet.",
    );
    await shot(page, `templates-editor-laptop-${scheme}`);
  });
}

test("a researcher reaches none of the templates admin", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await signInAs(page, APP_ORIGIN, RESEARCHER.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  const [any] = await ok(serviceClient().from("cycle_templates").select("id").limit(1), "a template");
  for (const path of [
    "/admin/templates",
    "/admin/library/templates",
    "/admin/library/templates/new",
    ...(any ? [`/admin/library/templates/${any.id}`] : []),
  ]) {
    await page.goto(`${APP_ORIGIN}${path}`);
    await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  }
});
