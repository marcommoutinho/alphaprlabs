import { expect, test } from "@playwright/test";
import { APP_ORIGIN } from "../../playwright.config";
import { ensureAccount, hydrated, signInAs, uniqueEmail } from "../support/local-supabase";
import { shot } from "../support/shots";

test("Business stays in phone view, View exports the Ledger and More returns to Research", async ({ page }) => {
  test.setTimeout(120000);
  const email = uniqueEmail("signal-biz");
  await ensureAccount({ name: "Jordan Reese", email, role: "admin" });
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  await page.setViewportSize({ width: 320, height: 800 });
  for (const [path, title] of [
    ["inventory", "Stock"],
    ["library", "Library"],
    ["library/templates", "Library"],
    ["people", "People"],
    ["ledger", "Ledger"],
    ["business", "Business"],
  ]) {
    await page.goto(APP_ORIGIN + "/admin/" + path);
    // The loading route can already have a title. Measure only the populated view.
    const heading = page.locator(".zs").getByRole("heading", { name: title, exact: true }).first();
    await expect(heading).toBeVisible();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      await expect(heading).toBeVisible();
      const bounds = await heading.evaluate((el) => {
        const main = el.closest(".zs")!;
        return [main.clientWidth, main.scrollWidth, document.documentElement.scrollWidth];
      });
      expect(bounds[0], path).toBeLessThanOrEqual(430);
      expect(bounds[1], path + " at " + width).toBeLessThanOrEqual(bounds[0] + 1);
      expect(bounds[2], path).toBeLessThanOrEqual(width);
      if (width === 390) await shot(page, "signal-" + path.replace("/", "-"), { animations: "disabled" });
    }
    if (path === "people") {
      await (await hydrated(page.getByTestId("quick-invite"))).click();
      await expect(page.getByTestId("invite-form-sheet")).toBeVisible();
    }
    if (path === "ledger") {
      await (await hydrated(page.getByTestId("ledger-view"))).click();
      const dialog = page.getByRole("dialog");
      const csv = dialog.getByRole("link", { name: "Export CSV" });
      const [download] = await Promise.all([page.waitForEvent("download"), csv.click()]);
      expect(download.suggestedFilename()).toMatch(/^alpha-sales_.*\.csv$/);
      expect(await download.failure()).toBeNull();
      await dialog.getByRole("button", { name: /Seller/ }).click();
      await expect(dialog.getByRole("link", { name: "All sellers" })).toBeVisible();
    }
  }
  await (await hydrated(page.getByRole("button", { name: "More", exact: true }).first())).click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /Research/ })
    .click();
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
});

test("a researcher cannot export the Ledger or read a Business receipt", async ({ page }) => {
  const email = uniqueEmail("signal-research");
  await ensureAccount({ name: "Researcher", email, role: "researcher" });
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  for (const path of ["/admin/ledger/export", "/admin/records/receipt"]) {
    const response = await page.evaluate(async (url) => {
      const r = await fetch(url);
      return { status: r.status, cache: r.headers.get("cache-control") };
    }, path);
    expect(response.status).toBe(403);
    expect(response.cache).toContain("no-store");
  }
});
