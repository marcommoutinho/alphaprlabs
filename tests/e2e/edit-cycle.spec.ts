import { test, expect } from "@playwright/test";
import { APP_ORIGIN } from "../../playwright.config";
import { createCycle, interval, plan, tag } from "../support/cycles";
import { ensureAccount, hydrated, ok, serviceClient, signedInClient, signInAs, uniqueEmail } from "../support/local-supabase";
import { d, NOON } from "../support/noon";

test("six simultaneous plans, one edited amount, discard and save", async ({ page }) => {
  const email = uniqueEmail("six-plans");
  await ensureAccount({ email, name: "Cycle owner", role: "researcher" });
  const db = await signedInClient(email);
  const t = tag();
  const peptides = await ok(serviceClient().from("peptides")
    .insert(Array.from({ length: 6 }, (_, i) => ({ name: `Plan ${i + 1} ${t}`, information: "[Test]", available: true })))
    .select("id, name"), "peptides");
  const id = await createCycle(db, {
    name: "Six plans", timeZone: NOON,
    plans: peptides.map(p => plan(p.id, [interval(d(-7), d(20), "0.4", 1, "08:00")])),
  });
  const detail = `${APP_ORIGIN}/app/cycles/${id}`;
  const edit = detail + "/edit";
  const screen = page.getByTestId("cycle-builder");
  const rows = screen.getByTestId("edit-plan");
  const save = screen.getByRole("button", { name: "Save cycle" });
  const amount = screen.getByLabel("Amount (mcg)");
  const snap = async (step: string) => {
    if (process.env.SHOTS_DIR) await page.screenshot({
      animations: "disabled", scale: "css", path: `${process.env.SHOTS_DIR}/${test.info().project.name}-edit-${step}.png`,
    });
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  const marks = page.locator("button.ob-n");
  const today = page.locator('[data-kind="today"] .tl-r');
  await expect(marks).toHaveCount(6);
  await expect(today).toHaveCount(6);
  await expect(today.locator("time span:not(.sr-only)")).toHaveText(["8:00 AM"]);
  await hydrated(marks.last());
  await snap("today");
  await marks.last().click();
  await expect(today.last()).toHaveAttribute("aria-pressed", "true");
  const next = page.locator('[data-kind="next"]');
  const more = page.locator("button.cu-r");
  await expect(next).toHaveCount(1);
  await expect(more).toContainText("+5");
  await more.scrollIntoViewIfNeeded();
  await snap("coming-up");
  await more.click();
  await expect(next).toHaveCount(6);
  await expect(next.locator("time small span:not(.sr-only)")).toHaveText(["8:00 AM"]);
  await expect(next.last()).toContainText("400 mcg");
  await snap("expanded");
  await more.click();
  await expect(next).toHaveCount(1);
  await page.goto(edit);
  await hydrated(rows.first());
  await expect(rows).toHaveCount(6);
  await expect(screen.getByTestId("shared-plan")).toContainText("400 mcg · Daily · 8:00 AM");
  await expect(screen.getByTestId("phase-editor")).toHaveCount(0);
  await expect(save).toBeInViewport({ ratio: 1 });
  await snap("closed");
  await rows.last().click();
  await expect(amount).toHaveValue("400");
  await amount.fill("300");
  await rows.first().click();
  await expect(amount).toHaveValue("400");
  await expect(rows.last()).toContainText("300 mcg");
  await expect(screen.getByTestId("edit-review")).toContainText("400 mcg → 300 mcg");
  await screen.getByRole("button", { name: "Cancel" }).last().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await rows.last().click();
  await expect(amount).toHaveValue("300");
  await screen.getByRole("button", { name: "Cancel" }).first().click();
  await dialog.getByRole("button", { name: "Discard changes" }).click();
  await expect(page).toHaveURL(detail);
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(edit);
  await (await hydrated(rows.last())).click();
  await expect(amount).toHaveValue("400");
  await amount.fill("0");
  await save.click();
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await amount.fill("300");
  await expect(save).toBeInViewport({ ratio: 1 });
  await snap("changed");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await save.click();
  await expect(page).toHaveURL(detail);
  await page.goto(edit);
  await expect(rows.last()).toContainText("300 mcg");
  await expect(screen.getByTestId("shared-plan")).toContainText("400 mcg");
  const phases = await ok(db.from("cycle_revision_phases")
    .select("dose_mg, dose_change_mg, revision_id, cycle_revision_plans!inner(cycle_id, peptide_id)")
    .eq("cycle_revision_plans.cycle_id", id), "saved phases");
  expect(phases).toHaveLength(12);
  expect(new Set(phases.map(p => p.revision_id)).size).toBe(2);
  const changed = phases.filter(p => p.dose_change_mg.includes(0.3) || p.dose_mg === 0.3);
  expect(changed).toHaveLength(1);
  expect(changed[0].cycle_revision_plans.peptide_id).toBe(peptides[5].id);
  expect(phases.filter(p => p.dose_mg === 0.4 && p.dose_change_mg.length === 0)).toHaveLength(11);
});
