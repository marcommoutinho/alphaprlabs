// The calculator is reached from Cycles or More › Me on every width.
// Back returns to the calling page, with Cycles as the new-tab fallback.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { APP_ORIGIN } from "../../playwright.config";
import { ensureAccount, hydrated, signInAs, uniqueEmail } from "../support/local-supabase";
import { shot as saveShot, STATIC_TAB_BAR } from "../support/shots";

const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 820 };
const TABS = ["Today", "Cycles", "Progress", "Library", "Me"];

const shot = async (page: Page, name: string) => {
  await saveShot(page, `calculator-${name}`, { fullPage: true, style: STATIC_TAB_BAR });
};
const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main" });

async function signedIn(browser: Browser, label: string, viewport: typeof PHONE) {
  const email = uniqueEmail(`calc-reach-${label}`);
  await ensureAccount({ email, name: "Jordan Reyes", role: "researcher" });
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  return { context, page };
}

/** The calculator, opened with nothing filled in. */
async function expectBlankCalculator(page: Page) {
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/calculator`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vial calculator");
  await expect(page.getByRole("combobox", { name: "Saved mixture" })).toHaveValue("");
  await expect(page.getByRole("alert").filter({ hasText: "Can't calculate yet" })).toContainText(
    "Enter the vial strength in mg.Enter the liquid added in mL.Enter your intended dose in mg.",
  );
  // It belongs to Cycles.
  await expect(mainNav(page).locator('[aria-current="page"]')).toHaveText("Cycles");
}

for (const [device, viewport] of [
  ["phone", PHONE],
  ["laptop", LAPTOP],
] as const) {
  test(`on a ${device}: Cycles' Calculator button and Me's row open a blank calculator, and Back returns`, async ({ browser }) => {
    const { context, page } = await signedIn(browser, device, viewport);

    // Cycles: the header action beside +.
    await page.goto(`${APP_ORIGIN}/app/cycles`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cycles");
    const button = page.getByRole("link", { name: "Vial calculator" });
    await expect(button).toHaveAttribute("href", "/app/calculator");
    await expect(page.getByRole("link", { name: "New cycle" }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, `cycles-header-${device}`);
    await (await hydrated(button)).click();
    await expectBlankCalculator(page);
    await expect(mainNav(page).getByRole("link")).toHaveText(TABS.slice(0, 2));
    const more = mainNav(page).getByRole("button", { name: "More" });
    await more.click();
    await expect(mainNav(page).getByRole("link")).toHaveText(TABS);
    await more.click();
    await (await hydrated(page.getByTestId("back-link"))).click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/app/cycles`);

    // Me: Tools › Vial calculator; Back returns to Me.
    await more.click();
    await mainNav(page).getByRole("link", { name: "Me" }).click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/app/me`);
    const row = page.getByTestId("me-calculator");
    await expect(row).toContainText("Vial calculator");
    await expect(page.getByRole("region", { name: "Tools" })).toContainText("Vial calculator");
    await shot(page, `me-list-${device}`);
    await (await hydrated(row)).click();
    await expectBlankCalculator(page);
    await (await hydrated(page.getByTestId("back-link"))).click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/app/me`);
    await expect(page.getByTestId("me-calculator")).toBeVisible();

    // Opened on its own (a new tab): Back goes to Cycles.
    const fresh = await context.newPage();
    await fresh.goto(`${APP_ORIGIN}/app/calculator`);
    await expectBlankCalculator(fresh);
    await (await hydrated(fresh.getByTestId("back-link"))).click();
    await expect(fresh).toHaveURL(`${APP_ORIGIN}/app/cycles`);
    await context.close();
  });
}
