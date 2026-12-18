import { test, expect, type Page } from "@playwright/test";
import { APP_ORIGIN } from "../../playwright.config";
import { ensureAccount, hydrated, signInAs, uniqueEmail } from "../support/local-supabase";
import { seedPeptide, seedToday } from "../support/today";
import { createCycle, interval, plan } from "../support/cycles";
import { d, NOON } from "../support/noon";
import { APPEARANCES, PALETTES } from "../../src/lib/alpha/appearance";

const shot = async (page: Page, id: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ animations: "disabled", scale: "css", path: `${process.env.SHOTS_DIR}/${test.info().project.name}-${id}.png` });
};
const menu = (page: Page) => page.getByRole("navigation", { name: "Main" });
async function more(page: Page) {
  await (await hydrated(menu(page).getByRole("button", { name: "More" }))).click();
}

test.use({ colorScheme: "light", viewport: { width: 390, height: 844 } });
test.setTimeout(75_000);

test("Signal dial, reviewed day and individual skip with Undo", async ({ page }) => {
  const { email, db, A } = await seedToday("signal");
  const peptide = await seedPeptide(`BPC-157 ${Date.now()}`);
  await createCycle(db, { timeZone: NOON, plans: [plan(peptide, [interval(d(-1), d(8), "0.4", 2, "11:00")])] });
  await page.goto(APP_ORIGIN + "/auth");
  await expect(page.locator("html")).toHaveAttribute("data-signal", "volt");
  await shot(page, "signin");
  await signInAs(page, APP_ORIGIN, email);
  await expect(page.getByTestId("hero-name")).toHaveText(A);
  await expect(page.getByTestId("hero-units")).toHaveText("8");
  await expect(page.locator(".ob-hub")).toBeInViewport();
  await expect(page.getByTestId("today-overdue")).toHaveCount(3);
  await page.waitForTimeout(1450);
  await shot(page, "today");
  await more(page);
  await expect(menu(page).getByRole("link", { name: "Business" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Skip day…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Will be skipped")).toHaveCount(2);
  await shot(page, "review");
  await dialog.getByText("Keep open").click();
  await expect(page.getByTestId("today-overdue")).toHaveCount(3);
  await page.getByRole("button", { name: "Skip day…" }).click();
  await dialog.getByRole("button", { name: "Skip 2 items" }).click();
  await expect(page.getByTestId("today-overdue")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("today-overdue")).toHaveCount(3);
  await page.getByTestId("today-overdue").last().getByRole("button", { name: /^Skip / }).click();
  await expect(page.getByTestId("today-overdue")).toHaveCount(2);
  await page.reload();
  await expect(page.getByTestId("today-overdue")).toHaveCount(2);
  await (await hydrated(page.locator(".ob-hub"))).click();
  await expect(page.getByTestId("hero-name")).not.toHaveText(A);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("hero-name")).toHaveText(A);
});

test("Signal admin has one Business route in More and can set every account palette", async ({ page, browser }) => {
  const email = uniqueEmail("signal-admin");
  await ensureAccount({ email, name: "Jordan Smith", role: "admin" });
  await page.setViewportSize({ width: 320, height: 667 });
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  await expect(menu(page).getByRole("link", { name: "Business" })).toHaveCount(0);
  await more(page);
  await shot(page,"more");
  await menu(page).getByRole("link", { name: "Me" }).click();
  await expect(page.getByTestId("pref-appearance-value")).toHaveText("Volt");
  await shot(page,"me");
  await (await hydrated(page.getByTestId("pref-appearance"))).click();
  const palettes = page.getByRole("group", { name: "Appearance" });
  await expect(palettes.getByRole("button")).toHaveCount(8);
  for (const choice of APPEARANCES) {
    if (choice === "volt") await shot(page,"palettes");
    const button = palettes.getByRole("button", { name: PALETTES[choice].label, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed","true");
    await expect(page.locator("html")).toHaveAttribute("data-signal",choice);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", PALETTES[choice].background);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-signal","sand");
  await more(page);
  await menu(page).getByRole("link", { name: "Business" }).click();
  await expect(page).toHaveURL(APP_ORIGIN + "/admin/business");
  await expect(page.locator("html")).toHaveAttribute("data-signal","sand");
  await shot(page, "business");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByText("Research", {exact:true}).first().click();
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  const other = await browser.newPage({ colorScheme: "dark", reducedMotion: "reduce" });
  await signInAs(other, APP_ORIGIN, email);
  await expect(other).toHaveURL(APP_ORIGIN + "/app/today");
  await expect(other.locator("html")).toHaveAttribute("data-signal", "sand");
  await other.close();
});
