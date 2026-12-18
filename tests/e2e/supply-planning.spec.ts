import { expect, test } from "@playwright/test";
import { APP_ORIGIN } from "../../playwright.config";
import { tag } from "../support/cycles";
import { ensureAccount, hydrated, ok, signInAs, signedInClient, uniqueEmail } from "../support/local-supabase";
import { seedPeptide } from "../support/today";

for (const width of [320, 390]) {
  test(`personal vials from peptide picker to saved cycle, Today and Supplies at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const shot = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`${width}-${name}.png`), animations: "disabled" });
    };
    const t = tag();
    const email = uniqueEmail("personal-supply");
    await ensureAccount({ email, name: "Planner", role: "researcher" });
    const db = await signedInClient(email);
    const names = ["One", "Two", "Three", "Four", "Five", "Six"].map(n => `${n} ${t}`);
    const ids = await Promise.all(names.map(seedPeptide));
    await ok(db.rpc("set_supply_tracking", { p_enabled: true }), "tracking on");
    // A single open vial and five unopened. The last peptide has no stock at all.
    const mix = await ok(db.rpc("save_mixture", {
      p_peptide_id: ids[1], p_vial_mg: "10", p_liquid_ml: "2", p_syringe_units: 100, p_line_spacing: "2", p_plan_ids: [],
    }), "standalone mixture");
    await ok(db.rpc("save_personal_vial", { p_label: "Open", p_peptide_id: ids[1], p_strength_mg: "10", p_mixture_id: mix! }), "open vial");
    for (let i = 0; i < 5; i++) {
      await ok(db.rpc("save_personal_vial", { p_label: names[i], p_peptide_id: ids[i], p_strength_mg: i < 2 ? "10" : "20" }), "unopened");
    }
    const activeVials = () => ok(db.from("personal_vials").select("id, mixture_id").in("peptide_id", ids).is("finished_at", null), "personal stock");
    const before = await activeVials();

    await signInAs(page, APP_ORIGIN, email);
    await expect(page).toHaveURL(APP_ORIGIN + "/app/today", { timeout: 30000 });
    await page.goto(APP_ORIGIN + "/app/cycles/new");
    const builder = page.getByTestId("cycle-builder");
    const cycleName = `Six plans ${t}`;
    await (await hydrated(builder.getByLabel("Name", { exact: true }))).fill(cycleName);
    await builder.getByLabel("Goal").fill("Testing");
    const sheet = page.getByRole("dialog");
    const plans = builder.getByTestId("edit-plan");
    const card = page.getByTestId("supply-card");

    for (const [i, name] of names.entries()) {
      await builder.getByRole("button", { name: "Add peptide" }).click();
      await sheet.getByLabel("Search peptides").fill(t);
      const grid = sheet.getByTestId("all-peptides");
      await expect(grid.getByRole("button")).toHaveCount(6 - i);
      if (!i) {
        await expect(grid.locator(".pp i.o")).toHaveCount(1);
        await expect(grid.locator(".pp i:not(.o)")).toHaveCount(5);
        await expect(sheet).toContainText("Vials you have");
        await shot("picker");
      }
      await grid.getByRole("button", { name: "Add " + name, exact: true }).click();
      await expect(sheet).toBeHidden();
      const editor = builder.getByRole("region", { name, exact: true });
      await expect(editor.getByTestId("edit-plan")).toHaveAttribute("aria-expanded", "true");
      await expect(builder.locator(".edit-plan.open")).toHaveCount(1);
      const strength = editor.getByLabel("Vial (mg)", { exact: true });
      const projection = editor.getByTestId("plan-vials");
      await expect(strength).toHaveValue(i === 5 ? "" : i < 2 ? "10" : "20");
      await editor.getByLabel("Amount (mcg)").fill("400");
      const length = editor.getByLabel("Length (days)");
      if (!i) {
        await length.fill("25");
        await expect(projection).toContainText("1vial needed");
      }
      await length.fill(i === 5 ? "14" : "28");
      if (i === 5) {
        await expect(projection).toContainText("add a vial strength");
        await strength.fill("10");
        await expect(projection).toContainText("1 more needed");
      }
      if (!i) {
        await expect(projection).toContainText("2vials needed");
        await expect(projection).toContainText("1 more needed");
      }
    }

    await expect(builder.getByTestId("shared-plan")).toHaveText("5 of 6 · 400 mcg · Daily · 8:00 AM · 28 days");
    await expect(plans.last().locator(".df")).toHaveText("14 days");
    await shot("builder-six");
    await plans.last().click();
    await expect(plans.locator(".pn b")).toHaveText(["2", "2", "1", "1", "1", "1"]);
    await builder.getByTestId("shared-plan").evaluate(el => el.scrollIntoView({ block: "start" }));
    await shot("selected-list");
    await expect(card.locator(".ans")).toContainText("2 more");
    await card.getByRole("button", { name: /All 6 peptides/ }).click();
    await expect(card.locator(".vl")).toHaveCount(6);
    await card.evaluate(el => el.scrollIntoView({ block: "center" }));
    await shot("shortage");
    await card.locator(".vl").last().click();
    await expect(sheet).toContainText("First entry not covered");
    await expect(sheet).toContainText("5.6 mg · 14 entries");
    await shot("breakdown");
    await sheet.getByRole("button", { name: "I have another", exact: true }).click();
    await expect(card.locator(".ans")).toContainText("1 more");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(card.locator(".ans")).toContainText("2 more");
    await expect(builder.getByLabel("Name", { exact: true })).toHaveValue(cycleName);
    await expect(plans).toHaveCount(6);
    // Hovering the Undo toast intentionally holds it open above the dock.
    await page.mouse.move(0, 0);
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0, { timeout: 8000 });
    const save = builder.getByRole("button", { name: "Save cycle" });
    await save.evaluate(el => el.scrollIntoView({ block: "center" }));
    await save.click();

    await expect(page.getByRole("heading", { name: cycleName, exact: true })).toBeVisible({ timeout: 15000 });
    await expect(card.locator(".ans")).toContainText("2 more");
    await card.evaluate(el => el.scrollIntoView({ block: "center" }));
    await shot("detail");
    const cycleId = page.url().split("/").pop()!;
    const saved = await ok(db.from("cycle_plans").select("peptide_id,planned_vial_mg").eq("cycle_id", cycleId), "saved plans");
    expect(saved).toHaveLength(6);
    expect(saved.find(plan => plan.peptide_id === ids[5])?.planned_vial_mg).toBe(10);
    // Saving a schedule never changes which vials are open or counted.
    expect(await activeVials()).toEqual(expect.arrayContaining(before));
    expect(await activeVials()).toHaveLength(before.length);

    await page.goto(APP_ORIGIN + "/app/today");
    const warning = page.getByTestId("supply-warning").filter({ hasText: names[5] });
    await expect(warning).toContainText("1 more vial");
    await warning.scrollIntoViewIfNeeded();
    await shot("today");
    await warning.click();
    await expect(page).toHaveURL(new RegExp("/app/supplies.*" + ids[5]));
    await expect(page.getByTestId("supply-shortage").filter({ hasText: names[5] })).toContainText("1 more vial");
    await expect(page.getByTestId("supply-shortage").filter({ hasText: names[0] })).toContainText("1 more vial");
    await expect(page.getByRole("button", { name: "I have another " + names[5] + " vial" })).toBeVisible();
    await shot("supplies");
  });
}
