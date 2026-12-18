// Signal stays in its centered phone frame on narrow and wide viewports.
// Both OS color preferences must render the default dark Volt palette.
// Check the complete private route set with populated and empty accounts.
// Set SHOTS_DIR to keep screenshots of every screen.
import { expect, test, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import { APP_ORIGIN } from "../../playwright.config";
import { saveTemplateAs } from "../support/admin-writers";
import { ensureAccount, seedInvitation, serviceClient, signedInClient, signInAs, uniqueEmail } from "../support/local-supabase";
import { recordPreviewedSale } from "../support/sales";
import { shot, STATIC_TAB_BAR } from "../support/shots";
import { seedEmpty, seedToday } from "../support/today";

const DEVICES = [
  { device: "phone", viewport: { width: 390, height: 844 } },
  { device: "laptop", viewport: { width: 1280, height: 820 } },
] as const;
const SCHEMES = ["light", "dark"] as const;

/** The Signal shell's own class hooks (the tab bar and the shell frame); any other `app-*` class is the old app's. */
const SHELL_HOOKS = new Set(["app-tabbar", "app-shell"]);

type Seed = {
  researcher: { email: string; id: string; cycleId: string; peptideId: string; templateId: string };
  empty: { email: string };
  admin: { email: string; itemId: string; peptideId: string; templateId: string; researcherId: string };
  invitation: string;
};
let seed: Seed;

test.beforeAll(async () => {
  const t = randomBytes(3).toString("hex");
  const today = await seedToday(`sweep-${t}`, { vial: { mg: "10", ml: "2" }, supplements: [{ name: `Magnesium ${t}`, time: "21:00" }] });
  const empty = await seedEmpty(`sweep-${t}`);
  const adminEmail = uniqueEmail("e2e-sweep-admin");
  const adminId = await ensureAccount({ email: adminEmail, name: `Sweep Admin ${t}`, role: "admin" });
  const adminDb = await signedInClient(adminEmail);

  const { data: peptide, error: peptideError } = await serviceClient()
    .from("peptides")
    .select("id")
    .eq("name", today.A)
    .single();
  if (peptideError) throw peptideError;
  const template = await saveTemplateAs(adminDb, {
    p_name: `Sweep template ${t}`,
    p_guidance: `Guidance for the sweep template ${t}`,
    p_plans: [
      {
        peptide_id: peptide.id,
        phases: [
          { kind: "active", offset_days: 0, length_days: 28, dose_mg: "0.4", local_time: "20:00", schedule_type: "interval", every_days: 2 },
          { kind: "break", offset_days: 28, length_days: 7 },
        ],
      },
    ],
  });
  if (template.error) throw new Error(`Could not save the template: ${template.error.message}`);

  const bought = await adminDb
    .rpc("record_business_purchase", {
      p_idempotency_key: randomUUID(),
      p_peptide_id: peptide.id,
      p_strength_mg: "5",
      p_received_on: "2026-09-01",
      p_quantity: 10,
      p_unit_cost: "20",
    })
    .single();
  if (bought.error) throw bought.error;
  const sold = await recordPreviewedSale(adminDb, {
    p_idempotency_key: randomUUID(),
    p_stock_item_id: bought.data.stock_item_id,
    p_sold_on: "2026-09-05",
    p_quantity: 2,
    p_unit_price: "45",
    p_buyer_name: `A very long outside buyer name that has to wrap somewhere ${t}`,
    p_seller_id: adminId,
  });
  if (sold.error) throw sold.error;

  seed = {
    researcher: { email: today.email, id: today.researcherId, cycleId: today.cycleId, peptideId: peptide.id, templateId: template.data! },
    empty: { email: empty.email },
    admin: { email: adminEmail, itemId: bought.data.stock_item_id, peptideId: peptide.id, templateId: template.data!, researcherId: today.researcherId },
    invitation: await seedInvitation({ email: uniqueEmail("e2e-sweep-invite"), name: `Sweep Invitee ${t}` }),
  };
});

const researcherRoutes = (s: Seed) => [
  "/app/today",
  "/app/cycles",
  "/app/cycles/new",
  "/app/cycles/templates",
  `/app/cycles/${s.researcher.cycleId}`,
  `/app/cycles/${s.researcher.cycleId}/edit`,
  `/app/cycles/${s.researcher.cycleId}/history`,
  "/app/calculator",
  "/app/library",
  `/app/library/peptides/${s.researcher.peptideId}`,
  `/app/library/templates/${s.researcher.templateId}`,
  "/app/progress",
  "/app/supplements",
  "/app/supplies",
  "/app/me",
  "/app/me/disclaimer",
  "/app/notifications",
  "/app/install",
];
const EMPTY_ROUTES = ["/app/today", "/app/cycles", "/app/calculator", "/app/progress", "/app/supplements", "/app/supplies", "/app/me"];
const adminRoutes = (s: Seed) => [
  "/admin/business",
  "/admin/inventory",
  `/admin/inventory/${s.admin.itemId}`,
  "/admin/ledger",
  "/admin/ledger/outside",
  `/admin/ledger/outside?${new URLSearchParams({ q: "outside buyer" })}`,
  "/admin/library",
  "/admin/library/peptides/new",
  `/admin/library/peptides/${s.admin.peptideId}`,
  `/admin/library/peptides/${s.admin.peptideId}/preview`,
  "/admin/library/templates",
  "/admin/library/templates/new",
  `/admin/library/templates/${s.admin.templateId}`,
  "/admin/people",
  `/admin/people/${s.admin.researcherId}`,
  "/admin/design",
];
const signedOutRoutes = (s: Seed) => ["/auth", "/auth/recover", `/auth/invite/${s.invitation}`, "/auth/invite/not-a-real-token", "/auth/confirm"];

/** What is wrong with the page as rendered: legacy styling, a page wider than the screen, or a box cutting its content off. */
async function problems(page: Page): Promise<string[]> {
  return page.evaluate((hooks) => {
    const found: string[] = [];
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.getAttribute("data-testid") ? `[data-testid=${el.getAttribute("data-testid")}]` : ""} “${(el.textContent ?? "").trim().slice(0, 40)}”`;

    if (!document.querySelector("body > .alpha")) found.push("not rendered in the private root (body > .alpha)");
    for (const el of document.querySelectorAll("[data-legacy-page], [data-legacy-host], .app-root")) found.push(`legacy marker: ${describe(el)}`);
    for (const el of document.querySelectorAll("[class]")) {
      const legacy = [...el.classList].filter((name) => name.startsWith("app-") && !hooks.includes(name));
      if (legacy.length) found.push(`old app class ${legacy.join(" ")}: ${describe(el)}`);
    }

    // The Signal app root clips sideways overflow (the fixed bars need a page
    // one screen wide), which would hide a page that is too wide: measure
    // with the clip lifted.
    const body = document.body;
    const app = document.querySelector<HTMLElement>("body > .alpha") ?? body;
    if (document.documentElement.dataset.signal !== "volt" || !document.documentElement.classList.contains("dark")) {
      found.push("expected Signal with dark Volt defaults");
    }
    const frame = app.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    if (Math.abs(frame.width - Math.min(width, 430)) > 1 || Math.abs(frame.left + frame.right - width) > 1) {
      found.push(`phone frame at ${frame.left}px is ${frame.width}px wide in a ${width}px viewport`);
    }
    const clip = app.style.overflowX;
    app.style.overflowX = "visible";
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) {
      found.push(`page is ${root.scrollWidth}px wide on a ${root.clientWidth}px screen`);
      for (const el of body.querySelectorAll("*")) {
        const box = el.getBoundingClientRect();
        if (box.width > 0 && box.right > root.clientWidth + 0.5 && getComputedStyle(el).position !== "fixed") {
          const parent = el.parentElement?.getBoundingClientRect();
          if (!parent || parent.right <= root.clientWidth + 0.5) found.push(`  runs off the side (right ${Math.round(box.right)}px): ${describe(el)}`);
        }
      }
    }
    app.style.overflowX = clip;

    // On a phone, iOS zooms into a field whose text is under 16 px when it takes focus.
    if (window.innerWidth < 760) {
      for (const el of body.querySelectorAll("input, textarea, select")) {
        if (el instanceof HTMLInputElement && ["checkbox", "radio", "range", "hidden", "file"].includes(el.type)) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size < 16 && el.getBoundingClientRect().width > 0) found.push(`field text ${size}px (iOS zooms under 16px): ${describe(el)}`);
      }
    }

    // A box that hides overflow and has more content than room, other than
    // an intended one-line ellipsis, a scroller, or a visually hidden label.
    for (const el of body.querySelectorAll("*")) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      // The dial deliberately masks part of its rotating disc. Continue
      // checking the individual controls and labels inside the mask.
      if (el.matches(".signal-today .ob-m, .signal-cycles .ob-m")) continue;
      // Cycle date and time pickers are transparent targets over formatted
      // text. Only the label is painted. Both inputs still get the iOS check.
      if (
        style.opacity === "0" &&
        el.matches("input.cycle-native:is([type=date],[type=time])") &&
        el.closest("label")?.querySelector("b")?.textContent?.trim()
      ) continue;
      const sideways = style.overflowX === "hidden" || style.overflowX === "clip";
      const downwards = style.overflowY === "hidden" || style.overflowY === "clip";
      if (sideways && style.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 1) {
        // Native text inputs move horizontally with the caret. Verify the
        // end of a long value is reachable, then restore the original view.
        let reachable = false;
        if (el instanceof HTMLInputElement && el.type === "text" && el.value && !el.disabled && !el.readOnly) {
          const initial = el.scrollLeft;
          el.scrollLeft = el.scrollWidth;
          reachable = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
          el.scrollLeft = initial;
        }
        if (!reachable) found.push(`cut off sideways (${el.scrollWidth} in ${el.clientWidth}px): ${describe(el)}`);
      }
      if (downwards && !style.webkitLineClamp.match(/^\d/) && el.scrollHeight > el.clientHeight + 1)
        found.push(`cut off below (${el.scrollHeight} in ${el.clientHeight}px): ${describe(el)}`);
    }
    return found;
  }, [...SHELL_HOOKS]);
}

/** Opens each route and collects every problem found, so one run lists them all. */
async function sweep(page: Page, routes: string[], name: string) {
  const report: string[] = [];
  for (const route of routes) {
    const response = await page.goto(`${APP_ORIGIN}${route}`);
    expect(response?.status(), route).toBeLessThan(400);
    // The full-screen preview is the editor's secondary pane.
    const heading = route.endsWith("/preview")
      ? page.getByTestId("peptide-preview-pane").locator("header h2")
      : page.locator("h1:visible").first();
    await expect(heading, route).toBeVisible({ timeout: 15_000 });
    // A signed-out redirect can render a valid screen. It cannot stand in
    // for the destination. An absent recovery token intentionally redirects.
    const expected = route === "/auth/confirm" ? "/auth/recover" : route.split("?")[0];
    expect(new URL(page.url()).pathname, route).toBe(expected);
    await page.evaluate(() => document.fonts.ready);
    // A route's loading state streams first: when it is still up, check it too.
    // (The component gallery shows the skeletons themselves, busy for good.)
    const busy = page.locator(route === "/admin/design" ? "main:not(main)" : '[aria-busy="true"]');
    if (await busy.count()) for (const problem of await problems(page)) report.push(`${route} (loading): ${problem}`);
    await expect(busy, `${route} finishes loading`).toHaveCount(0, { timeout: 15_000 });
    await expect(heading, route).toBeVisible({ timeout: 15_000 });
    // A route that failed to load would show its error block instead (the gallery shows it on purpose).
    if (route !== "/admin/design") await expect(page.getByRole("alert").filter({ hasText: /Couldn.t load/ }), route).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    for (const problem of await problems(page)) report.push(`${route}: ${problem}`);
    if (process.env.SHOTS_DIR) {
      // The whole page, the tab bar in the flow so it hides nothing.
      const bar = await page.addStyleTag({ content: ".alpha " + STATIC_TAB_BAR });
      await shot(page, `sweep/${name}${route.replace(/[/?=&]+/g, "_")}`, { fullPage: true });
      await bar.evaluate((node) => (node as Element).remove());
    }
  }
  expect(report, `problems on ${name}`).toEqual([]);
}

// Each test opens up to 18 screens.
test.describe.configure({ timeout: 180_000 });

for (const { device, viewport } of DEVICES) {
  for (const scheme of SCHEMES) {
    test.describe(`${device}, ${scheme}`, () => {
      test.use({ viewport, colorScheme: scheme, reducedMotion: "reduce" });

      test("researcher screens, with a cycle, a mixture, a vial and a supplement", async ({ page }) => {
        await signInAs(page, APP_ORIGIN, seed.researcher.email);
        await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
        await sweep(page, researcherRoutes(seed), `${device}-${scheme}-researcher`);
      });

      test("researcher screens with nothing yet", async ({ page }) => {
        await signInAs(page, APP_ORIGIN, seed.empty.email);
        await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
        await sweep(page, EMPTY_ROUTES, `${device}-${scheme}-empty`);
      });

      test("admin screens", async ({ page }) => {
        await signInAs(page, APP_ORIGIN, seed.admin.email);
        await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
        await sweep(page, adminRoutes(seed), `${device}-${scheme}-admin`);
      });

      test("sign-in screens, signed out", async ({ page }) => {
        await sweep(page, signedOutRoutes(seed), `${device}-${scheme}-signed-out`);
      });
    });
  }
}
