import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { APP_ORIGIN } from "../../playwright.config";
import { money } from "../../src/lib/alpha/format";
import { businessToday } from "../../src/lib/inventory/screens";
import { ensureAccount, hydrated, serviceClient, signedInClient, signInAs, uniqueEmail } from "../support/local-supabase";
import { recordPreviewedSale } from "../support/sales";
import { shot } from "../support/shots";

// This decision covers the entire local pool. No other spec can write
// sales or purchases between review and confirmation. Run with --workers=1.
test("cash from sale to review, reserve, purchase and Ledger", async ({ page }, info) => {
  test.skip(info.config.workers !== 1, "Run the shared cash journey with --workers=1");
  const email = uniqueEmail("cash");
  const admin = await ensureAccount({ email, name: "Cash Tester", role: "admin" });
  const db = await signedInClient(email);
  const read = async () => (await db.rpc("admin_business_cash").single().throwOnError()).data;
  // The local inventory suites can leave a large deficit. Cover it with
  // sales of this fixture's own free stock before reviewing a new split.
  const cover = Decimal.max(0, new Decimal((await read()).collected).negated())
    .div(1_000_000)
    .ceil()
    .toNumber();
  const today = businessToday();
  const peptide = await serviceClient()
    .from("peptides")
    .insert({
      name: "Cash " + randomUUID().slice(0, 8),
      information: "Fixture",
      available: true,
    })
    .select("id")
    .single()
    .throwOnError();
  const item = await db
    .rpc("record_business_purchase", {
      p_idempotency_key: randomUUID(),
      p_received_on: today,
      p_quantity: 3 + cover,
      p_unit_cost: "0",
      p_peptide_id: peptide.data.id,
      p_strength_mg: "10",
    })
    .single()
    .throwOnError();
  const itemId = item.data.stock_item_id;
  async function sell(quantity = 1, price = "5000.99") {
    const { error } = await recordPreviewedSale(db, {
      p_idempotency_key: randomUUID(),
      p_stock_item_id: itemId,
      p_sold_on: today,
      p_quantity: quantity,
      p_unit_price: price,
      p_buyer_name: "Fixture",
      p_seller_id: admin,
    });
    if (error) throw error;
  }
  if (cover) await sell(cover, "1000000");
  await sell();
  await page.setViewportSize({ width: 375, height: 812 });
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  await page.goto(APP_ORIGIN + "/admin/business");
  // The Next dev toolbar can otherwise cover the sheet's secondary button.
  await page.addStyleTag({ content: "nextjs-portal { display:none !important }" });
  const panel = page.getByTestId("cash-panel");
  const dialog = page.getByRole("dialog");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const open = panel.getByRole("button", { name: "Redistribute cash" });
  for (const width of [320, 800, 1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  await (await hydrated(open)).click();
  await button("Review").click();
  await sell();
  await button("Record").click();
  await expect(dialog.getByRole("alert")).toContainText("Cash changed");
  await dialog.getByRole("button", { name: "Close" }).first().click();
  const before = await read();
  const target = new Decimal(before.reserve).plus("4000.01");
  const payout = new Decimal(before.collected).minus("4000.01");
  await open.click();
  const input = dialog.getByRole("textbox", { name: "Final reserve" });
  await input.fill(target.toFixed(2));
  await expect(dialog.getByRole("slider")).toHaveValue(target.toString());
  await shot(page, "cash-decide", { animations: "disabled" });
  await button("Review").click();
  await expect(dialog).toContainText(money(payout, payout.isInteger() ? 0 : 2));
  await button("Edit").click();
  await expect(input).toHaveValue(target.toFixed(2));
  await button("Review").click();
  await button("Record").click();
  await expect(dialog.getByRole("heading")).toHaveText("Recorded");
  await expect(panel.getByTestId("cash-counter")).toContainText("$0");
  await expect(panel.getByTestId("cash-reserve")).toHaveText(money(target, target.isInteger() ? 0 : 2));
  expect(await read()).toMatchObject({ collected: "0.00", reserve: target.toFixed(2), all_time_sales: before.all_time_sales });
  await shot(page, "cash-recorded", { animations: "disabled" });
  await button("Record purchase").click();
  await dialog.getByTestId("purchase-item").selectOption(itemId);
  await dialog.getByTestId("purchase-vials").fill("2");
  await dialog.getByTestId("purchase-cost").fill(target.toFixed(2));
  await expect(dialog.getByTestId("purchase-short")).toContainText(money(target));
  await expect(dialog.getByTestId("purchase-cash")).toContainText(money(target.negated()));
  await dialog.getByTestId("purchase-cost").fill("500");
  const after = target.minus(1000);
  await expect(dialog.getByTestId("purchase-reserve")).toContainText(money(after));
  await dialog.getByTestId("record-purchase").click();
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeDisabled();
  expect(await read()).toMatchObject({ collected: "0.00", reserve: after.toFixed(2), all_time_sales: before.all_time_sales });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(APP_ORIGIN + "/admin/business?range=week");
  await expect(page.getByTestId("cash-reserve")).toHaveText(money(after, after.isInteger() ? 0 : 2));
  await shot(page, "cash-business", { animations: "disabled" });
  await (await hydrated(page.getByRole("button", { name: "Record purchase" }).first())).click();
  await dialog.getByTestId("purchase-item").selectOption(itemId);
  await dialog.getByTestId("purchase-vials").fill("1");
  await dialog.getByTestId("purchase-cost").fill(after.plus("25.50").toFixed(2));
  await expect(dialog.getByTestId("purchase-reserve")).toContainText("$0.00");
  await expect(dialog.getByTestId("purchase-short")).toContainText("$25.50");
  await expect(dialog.getByTestId("purchase-cash")).toContainText(money("-25.50"));
  await dialog.getByTestId("record-purchase").click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByTestId("cash-counter")).toContainText(money("-25.50"));
  await expect(panel).toContainText("Available to distribute$0");
  await expect(open).toBeDisabled();
  expect(await read()).toMatchObject({ collected: "-25.50", reserve: "0.00", all_time_sales: before.all_time_sales });
  await sell(1, "30.00");
  await page.reload();
  await expect(panel.getByTestId("cash-counter")).toContainText("$4.50");
  await expect(open).toBeEnabled();
  await page.goto(APP_ORIGIN + "/admin/ledger");
  const history = page.getByTestId("cash-history");
  await (await hydrated(page.getByTestId("ledger-view"))).click();
  await dialog.getByRole("button", { name: /Redistributions/ }).click();
  await expect(history).toContainText("Distributed" + money(payout));
  await expect(history).toContainText("Reserve held" + money(target));
});
