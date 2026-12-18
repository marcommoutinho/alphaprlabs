import { expect, test, type Page } from "@playwright/test";
import { APP_ORIGIN, PUBLIC_ORIGIN, SERVER_ORIGIN } from "../../playwright.config";
import { ensureAccount, hydrated, signInAs, uniqueEmail } from "../support/local-supabase";

// Signal uses the approved phone layout across widths.
// Real accounts (unique per worker) signed in through the C1 form.
const ADMIN = { email: uniqueEmail("shell-admin"), name: "Shell Admin" };
const RESEARCHER = { email: uniqueEmail("shell-researcher"), name: "Shell Researcher" };

test.beforeAll(async () => {
  await ensureAccount({ ...ADMIN, role: "admin" });
  await ensureAccount({ ...RESEARCHER, role: "researcher" });
});

const LAPTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main" });
const more = (page: Page) => mainNav(page).getByRole("button", { name: "More" });

test.describe("public site (regression control)", () => {
  for (const path of ["/", "/peptides/semaglutide"]) {
    test(`${path} keeps the public header, footer and look`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: "dark" });
      const response = await page.goto(`${PUBLIC_ORIGIN}${path}`);
      await expect(page.getByRole("banner").getByRole("link", { name: "Peptide Library" })).toBeVisible();
      await expect(page.getByRole("contentinfo")).toBeVisible();
      await expect(page.locator(".alpha")).toHaveCount(0);
      // None of the private app's tokens, fonts or theme reach the public site.
      const look = await page.evaluate(() => ({
        paper: getComputedStyle(document.documentElement).getPropertyValue("--paper"),
        classes: document.documentElement.className,
        body: getComputedStyle(document.body).backgroundColor,
        font: getComputedStyle(document.body).fontFamily,
      }));
      expect(look.paper).toBe("");
      expect(look.classes).not.toMatch(/\b(dark|light)\b/);
      expect(look.body).toBe("lab(100 0 0)"); // shadcn's oklch(1 0 0) white, as before
      expect(look.font).toMatch(/Inter/);
      await expect(page.locator('meta[name="theme-color"]')).toHaveCount(0);

      // Fonts: Inter only. No Geist @font-face in the page's CSS, and every
      // preloaded font file (in the HTML or a Link header) is one of Inter's.
      const fileName = (url: string) => url.split("/").pop()!.replace(/[)"'].*$/, "");
      const fonts = await page.evaluate(() => {
        const faces: { family: string; src: string }[] = [];
        for (const sheet of Array.from(document.styleSheets)) {
          for (const rule of Array.from(sheet.cssRules)) {
            if (rule instanceof CSSFontFaceRule) {
              faces.push({ family: rule.style.getPropertyValue("font-family"), src: rule.style.getPropertyValue("src") });
            }
          }
        }
        const preloads = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]')).map(
          (link) => link.href,
        );
        return { faces, preloads };
      });
      const headerPreloads = [...(response?.headers()["link"] ?? "").matchAll(/<([^>]+\.woff2)>/g)].map((match) => match[1]);
      const preloaded = [...fonts.preloads, ...headerPreloads].map(fileName);
      expect(fonts.faces.length).toBeGreaterThan(0);
      expect(fonts.faces.filter((face) => /geist/i.test(face.family))).toEqual([]);
      expect(preloaded.length).toBeGreaterThan(0);
      const interFiles = fonts.faces.filter((face) => /Inter/.test(face.family)).map((face) => face.src);
      for (const file of preloaded) {
        expect(interFiles.some((src) => src.includes(file)), `${file} is an Inter font`).toBe(true);
      }
      // No design v3 utilities in the public CSS.
      const v3Rules = await page.evaluate(() =>
        Array.from(document.styleSheets)
          .flatMap((sheet) => Array.from(sheet.cssRules).map((rule) => rule.cssText))
          .filter((text) => /\.(bg-paper|text-ink|rounded-btn|laptop\\:)/.test(text)).length,
      );
      expect(v3Rules).toBe(0);
    });
  }
});

test("host routing redirects between the public site and the app host", async ({ request, page }) => {
  const response = await request.get(`${SERVER_ORIGIN}/admin/sales?x=1`, { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers()["location"]).toBe(`${APP_ORIGIN}/admin/sales?x=1`);
  // Node may not resolve *.localhost, so the rest goes through Chromium.
  await page.goto(`${PUBLIC_ORIGIN}/auth`);
  await expect(page).toHaveURL(`${APP_ORIGIN}/auth`);
  // Signed out, the app host's home asks for sign-in and comes back to Today afterwards.
  await page.goto(`${APP_ORIGIN}/`);
  await expect(page).toHaveURL(`${APP_ORIGIN}/auth?next=%2Fapp%2Ftoday`);
  await page.goto(`${APP_ORIGIN}/about`);
  await expect(page).toHaveURL(`${PUBLIC_ORIGIN}/about`);
  await expect(page.getByRole("contentinfo")).toBeVisible();
});

for (const viewport of [PHONE, LAPTOP]) {
  for (const role of ["admin","researcher"] as const) {
    test(`Signal navigation for ${role} at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await signInAs(page, APP_ORIGIN, role === "admin" ? ADMIN.email : RESEARCHER.email);
      const nav = mainNav(page);
      await expect(nav.getByRole("link")).toHaveText(["Today","Cycles"]);
      await expect(nav.locator("[aria-current]")).toHaveText("Today");
      expect(await nav.evaluate(n => n.clientWidth)).toBeLessThanOrEqual(402);
      await (await hydrated(more(page))).click();
      await expect(nav.getByRole("link")).toHaveText(["Today","Cycles","Progress","Library","Me", ...(role === "admin" ? ["Business"] : [])]);
      await page.keyboard.press("Escape");
      await expect(more(page)).toBeFocused();
      await expect(more(page)).toHaveAttribute("aria-expanded", "false");
      await more(page).click();
      await nav.getByRole("link", {name:"Me"}).click();
      await expect(page).toHaveURL(APP_ORIGIN + "/app/me");
      await expect(more(page)).toHaveAttribute("aria-expanded", "false");
      await more(page).click();
      await expect(nav.locator('[aria-current="page"]')).toHaveText("Me");
      if (role === "admin") {
        await nav.getByRole("link", {name:"Business"}).click();
        const business = page.getByRole("navigation", {name:"Business"});
        await expect(business.locator("a > span")).toHaveText(["Overview","Stock","Ledger","Library","People"]);
        for (const label of ["Stock","Ledger","Library","People","Overview"]) {
          await business.getByRole("link", {name:new RegExp(`^${label}`)}).click();
          await expect(business.locator('[aria-current="page"] > span')).toHaveText(label);
        }
        await page.getByRole("button", {name:"More",exact:true}).click();
        await page.getByRole("link",{name:/Research/}).click();
        await expect(page).toHaveURL(APP_ORIGIN+"/app/today");
      }
    });
  }
}

test("a researcher never sees Business and is refused the admin area and the gallery", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await signInAs(page, APP_ORIGIN, RESEARCHER.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  await expect(mainNav(page).getByRole("link", { name: "Overview" })).toHaveCount(0);
  for (const path of ["/admin", "/admin/inventory", "/admin/invitations", "/admin/people", "/admin/library", "/admin/library/templates", "/admin/design"]) {
    await page.goto(`${APP_ORIGIN}${path}`);
    await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
    await expect(mainNav(page).locator("[aria-current]")).toHaveText("Today");
  }
});

for (const scheme of ["light","dark"] as const) {
  test(`Volt on the ${scheme} OS from the server response through hydration`, async ({ page,context }) => {
    await page.emulateMedia({colorScheme:scheme});
    const hydration: string[] = [];
    page.on("console", msg => { if (/hydrat|#418|#425/i.test(msg.text())) hydration.push(msg.text()); });
    for (const stale of ["light","dark","system","unknown"]) {
      await context.addCookies([{name:"alpha-appearance",value:stale,url:APP_ORIGIN}]);
      const response = await page.goto(APP_ORIGIN + "/auth");
      expect(await response!.text()).toMatch(/<html[^>]+data-signal="volt"/);
      await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      await expect(page.locator("html")).toHaveCSS("color-scheme","dark");
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content","#070907");
      await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content","dark");
      await expect(page.locator('.alpha').first()).toHaveCSS("font-family",/sora/i);
      await expect(page.getByRole("button",{name:"Sign in"})).toBeVisible();
    }
    expect(hydration).toEqual([]);
  });
}

test("the component gallery uses Signal tokens, toasts and a bottom sheet", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await signInAs(page, APP_ORIGIN, ADMIN.email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  await page.goto(`${APP_ORIGIN}/admin/design`);
  await expect(page.getByRole("heading", {level:1})).toHaveText("Components");
  await expect(page.locator("html")).toHaveAttribute("data-signal","volt");
  // The syringe ruler says when a value falls between lines, never rounding it.
  await expect(
    page.getByText("On a 100-unit syringe, 5 units falls between the 4 and 6 lines."),
  ).toBeVisible();

  // Toasts: success is a status with Undo that leaves by itself; an error is an alert that stays.
  await page.getByRole("button", { name: "Success toast" }).click();
  const success = page.getByRole("status").filter({ hasText: "TB-500 · 2.5 mg logged at 9:12 AM" });
  await expect(success).toBeVisible();
  await expect(success.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(success).toBeHidden({ timeout: 6_000 });
  await page.getByRole("button", { name: "Error toast" }).click();
  const error = page.getByRole("alert").filter({ hasText: "Couldn't save. Your entry is still here." });
  await expect(error).toBeVisible();
  await page.waitForTimeout(4_500);
  await expect(error).toBeVisible();
  await error.getByRole("button", { name: "Dismiss" }).click();
  await expect(error).toBeHidden();

  // The sheet stays in the phone layout on a laptop; Esc closes it.
  await page.getByRole("button", { name: "Open a sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "BPC-157" });
  await expect(sheet).toBeVisible();
  expect((await sheet.boundingBox())!.width).toBeLessThanOrEqual(430);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});
