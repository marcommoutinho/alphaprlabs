// S2 journeys: invitations (V7 D8 People on a laptop), invitation acceptance,
// sign in, recovery and sign out (C1), against the real local Supabase and
// its Mailpit inbox.
import { expect, test, type Page } from "@playwright/test";
import { APP_ORIGIN } from "../../playwright.config";
import {
  emailCount,
  ensureAccount,
  hydrated,
  latestEmail,
  seedInvitation,
  signInAs,
  TEST_PASSWORD,
  uniqueEmail,
} from "../support/local-supabase";

const ADMIN = { email: uniqueEmail("e2e-admin"), name: "Marco Moutinho" };
const RESEARCHER = { email: uniqueEmail("e2e-known"), name: "Known Researcher" };
let adminId: string;

test.beforeAll(async () => {
  adminId = await ensureAccount({ ...ADMIN, role: "admin" });
  await ensureAccount({ ...RESEARCHER, role: "researcher" });
});

// D8's invite card, its inline error and the toast.
const inviteForm = (page: Page) => page.getByTestId("invite-form-sheet");
const alert = (page: Page) => inviteForm(page).getByRole("alert");
const toast = (page: Page) => page.locator('[data-slot="toast"]');
// Sign-in, recovery and joining are design v3 (V4): their form error and toast.
const formError = (page: Page) => page.getByTestId("form-error");
const v3Toast = (page: Page) => page.locator('[data-slot="toast"]');
const row = (page: Page, email: string) => page.getByTestId("person-row").filter({ hasText: email });
const status = (page: Page, email: string) => row(page, email).getByTestId("person-status");
/** The given emails in the order their rows are listed (a missing row is left out). */
const rowOrder = async (page: Page, emails: string[]) =>
  (await page.getByTestId("person-row").allTextContents()).flatMap((text) => emails.filter((email) => text.includes(email)));

async function invite(page: Page, name: string, email: string) {
  if (!await inviteForm(page).isVisible()) await (await hydrated(page.getByTestId("quick-invite"))).click();
  await (await hydrated(inviteForm(page).getByLabel("Name", { exact: true }))).fill(name);
  await inviteForm(page).getByLabel("Email", { exact: true }).fill(email);
  await inviteForm(page).getByTestId("send-invitation").click();
}

async function signOut(page: Page) {
  await page.goto(`${APP_ORIGIN}/app/me`);
  await (await hydrated(page.getByRole("button", { name: "Sign out" }))).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/auth`);
}

test("admin invites; the researcher accepts, sets a password, acknowledges and reaches Today", async ({
  browser,
  page,
}) => {
  const email = uniqueEmail("e2e-invitee");
  await signInAs(page, APP_ORIGIN, ADMIN.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(`${APP_ORIGIN}/admin/people`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("People");

  await invite(page, "Jordan Reyes", "not-an-email");
  await expect(alert(page)).toHaveText("Enter a valid email address.");
  await invite(page, "Jordan Reyes", email.toUpperCase());
  await expect(toast(page)).toContainText(`Invitation sent to ${email}`);
  await expect(row(page, email)).toContainText("Jordan Reyes");
  await expect(status(page, email)).toHaveText(/^Invited · expires \w{3} \d+$/);
  await invite(page, "Jordan Reyes", email);
  await expect(alert(page)).toHaveText(`${email} already has a pending invitation.`);

  // The researcher opens the emailed link in their own browser.
  const mail = await latestEmail(email);
  const link = /http:\/\/\S+\/auth\/invite\/[A-Za-z0-9_-]{43}/.exec(mail.text)?.[0];
  expect(link).toContain(`${APP_ORIGIN}/auth/invite/`);
  expect(mail.subject).toBe("Your invitation to Alpha PR Labs Research");
  expect(mail.text).toContain("You've been invited to Alpha PR Labs Research.");
  for (const part of [mail.subject, mail.text, mail.html]) expect(part).not.toContain("Marco");
  const researcher = await (await browser.newContext()).newPage();
  await researcher.goto(link!);
  // R14 (V4): the invitation page asks for the password itself.
  await expect(researcher.getByText("You've been invited")).toBeVisible();
  await expect(researcher.getByRole("heading", { level: 1 })).toHaveText("Join Alpha Research");
  await expect(researcher.getByTestId("invite-role-note")).toHaveText(
    "An Alpha PR Labs admin invited you. Accepting creates a researcher account; roles are assigned by admins.",
  );
  // The invitee never learns which admin it is (the email, sent by that admin, may name them).
  await expect(researcher.getByText("Marco")).toHaveCount(0);

  await expect(researcher.getByRole("progressbar", { name: "Step 1 of 3" })).toBeVisible();
  await expect(researcher.getByLabel("Name")).toHaveValue("Jordan Reyes");
  await expect(researcher.getByLabel("Email · from your invitation")).toHaveValue(email);
  await expect(researcher.getByLabel("Email · from your invitation")).not.toBeEditable();
  await (await hydrated(researcher.getByLabel("Password · 8 characters or more"))).fill("short");
  await researcher.getByRole("button", { name: "Continue" }).click();
  await expect(formError(researcher)).toHaveText("Password needs at least 8 characters.");
  await researcher.getByLabel("Password · 8 characters or more").fill(TEST_PASSWORD);
  await researcher.getByRole("button", { name: "Continue" }).click();

  // R15: the research terms; Agree stays disabled until the box is ticked.
  await expect(researcher.getByRole("progressbar", { name: "Step 2 of 3" })).toBeVisible();
  await expect(researcher.getByRole("heading", { level: 1 })).toHaveText("Research terms");
  // Until acknowledged, the app routes back here.
  await researcher.goto(`${APP_ORIGIN}/app/today`);
  await expect(researcher).toHaveURL(`${APP_ORIGIN}/auth/acknowledge`);
  const agree = researcher.getByRole("button", { name: "Agree and continue" });
  await expect(await hydrated(agree)).toBeDisabled();
  await expect(researcher.getByRole("region", { name: "Research terms" })).toContainText("Research use only. Compounds are research materials, not supplied as drugs");
  await researcher.getByRole("checkbox", { name: "I am a researcher using this app for my own research, and I have read and accept these terms." }).click();
  await expect(agree).toBeEnabled();
  await agree.click();
  // R16: on a laptop, "Get the app on your phone"; later goes on to Today.
  await expect(researcher).toHaveURL(`${APP_ORIGIN}/auth/install`);
  await expect(researcher.getByRole("heading", { level: 1 })).toHaveText("Get the app on your phone");
  await (await hydrated(researcher.getByRole("button", { name: "I'll do it later" }))).click();
  await expect(researcher).toHaveURL(`${APP_ORIGIN}/app/today`);
  await expect(researcher.getByRole("heading", { level: 1 })).toHaveText("Today");
  await expect(v3Toast(researcher)).toHaveCount(0);

  // A researcher cannot open admin screens; the used link now says so.
  await researcher.goto(`${APP_ORIGIN}/admin/people`);
  await expect(researcher).toHaveURL(`${APP_ORIGIN}/app/today`);
  await researcher.goto(link!);
  await expect(researcher.getByRole("heading", { level: 1 })).toHaveText("This invitation was already used");
  await expect(researcher.getByText(`An account for ${email} already exists.`)).toBeVisible();

  // Accepted: the invitation becomes the researcher's account, private until they share.
  await page.reload();
  await expect(row(page, email)).toHaveAttribute("data-kind", "account");
  await expect(status(page, email)).toHaveText("Private");
  await invite(page, "Jordan Reyes", email);
  await expect(alert(page)).toHaveText(`${email} already has an account. They can sign in or recover access.`);

  // Sign out (both roles) returns to sign in; the new password works.
  await researcher.goto(`${APP_ORIGIN}/app/today`);
  await signOut(researcher);
  await signOut(page);
  await signInAs(researcher, APP_ORIGIN, email);
  await expect(researcher).toHaveURL(`${APP_ORIGIN}/app/today`);
});

test("expired, unknown and failed invitations; resend", async ({ page }) => {
  const expiredEmail = uniqueEmail("e2e-expired");
  const failedEmail = uniqueEmail("e2e-failed");
  const expiredToken = await seedInvitation({
    email: expiredEmail,
    name: "Lee Tran",
    sentDaysAgo: 31,
    invitedBy: adminId,
  });
  await seedInvitation({ email: failedEmail, name: "Sam Okafor", state: "failed" });

  await page.goto(`${APP_ORIGIN}/auth/invite/${expiredToken}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This invitation has expired");
  await expect(
    page.getByText(
      `Invitations are valid for 30 days. Ask an Alpha PR Labs admin to send a new one to ${expiredEmail}. Nothing else is needed from you.`,
    ),
  ).toBeVisible();
  await page.goto(`${APP_ORIGIN}/auth/invite/${"x".repeat(43)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This invitation was already used");
  await expect(page.getByText("already exists")).toHaveCount(0);

  await signInAs(page, APP_ORIGIN, ADMIN.email);
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(`${APP_ORIGIN}/admin/people`);
  await expect(status(page, expiredEmail)).toHaveText(/^Invite expired \w{3} \d+$/);
  await expect(status(page, expiredEmail)).toHaveAttribute("data-tone", "expired");
  await expect(status(page, failedEmail)).toHaveText("Invite not sent");
  await expect(status(page, failedEmail)).toHaveAttribute("data-tone", "failed");
  // Newest first by the "Sent" date.
  await expect.poll(() => rowOrder(page, [failedEmail, expiredEmail])).toEqual([failedEmail, expiredEmail]);

  await (await hydrated(row(page, failedEmail).getByRole("button", { name: "Resend" }))).click();
  await expect(toast(page)).toContainText(`Invitation resent to ${failedEmail}`);
  await expect(status(page, failedEmail)).toHaveText(/^Invited · expires \w{3} \d+$/);
  await expect(row(page, failedEmail).getByRole("button", { name: "Resend" })).toHaveCount(0);
  const resent = await latestEmail(failedEmail);
  expect(resent.text).toContain("You've been invited to Alpha PR Labs Research.");
  // The email never names the inviting admin.
  for (const part of [resent.subject, resent.text, resent.html]) expect(part).not.toContain("Marco");

  await row(page, expiredEmail).getByRole("button", { name: "Resend" }).click();
  await expect(status(page, expiredEmail)).toHaveText(/^Invited · expires \w{3} \d+$/);
  // Resending moves the older invitation above the newer one.
  await expect.poll(() => rowOrder(page, [failedEmail, expiredEmail])).toEqual([expiredEmail, failedEmail]);
  // The old link died with the resend.
  await page.goto(`${APP_ORIGIN}/auth/invite/${expiredToken}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This invitation was already used");
});

test("sign in errors, session-expired notice and return path", async ({ page, context }) => {
  for (const [email, password] of [
    [RESEARCHER.email, "wrong-password"],
    [uniqueEmail("e2e-nobody"), TEST_PASSWORD],
  ]) {
    await signInAs(page, APP_ORIGIN, email, password);
    await expect(formError(page)).toHaveText("Email or password is incorrect. Passwords are case-sensitive.");
  }

  // A lapsed session cookie: protected pages send you to sign in, with the notice.
  await context.addCookies([{ name: "sb-127-auth-token", value: "base64-bm90LWEtc2Vzc2lvbg", url: APP_ORIGIN }]);
  await page.goto(`${APP_ORIGIN}/app/progress`);
  await expect(page).toHaveURL(`${APP_ORIGIN}/auth?expired=1&next=%2Fapp%2Fprogress`);
  await expect(page.getByText("Your session expired. Sign in again to continue.")).toBeVisible();
  await page.getByLabel("Email").fill(RESEARCHER.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/progress`);
});

test("recovery shows the same confirmation for known and unknown emails and resets the password", async ({
  browser,
  page,
}) => {
  const account = { email: uniqueEmail("e2e-recover"), name: "Recover Me" };
  await ensureAccount({ ...account, role: "researcher" });
  const unknown = uniqueEmail("e2e-unknown");

  for (const email of [unknown, account.email]) {
    await page.goto(`${APP_ORIGIN}/auth`);
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Recover access");
    await (await hydrated(page.getByLabel("Email"))).fill(email);
    await page.getByRole("button", { name: "Send recovery link" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Sent to" })).toContainText(
      `Sent to ${email}. Check your inbox.`,
    );
  }

  // Emails go out after the response; the unknown address (asked first) gets none.
  const mail = await latestEmail(account.email);
  expect(await emailCount(unknown)).toBe(0);
  const link = /href="([^"]+)"/.exec(mail.html)?.[1].replaceAll("&amp;", "&");
  expect(link).toContain(`${APP_ORIGIN}/auth/confirm?token_hash=`);

  // A mail scanner opening the link (GET, no click) must not use up the token.
  const scanner = await (await browser.newContext()).newPage();
  await scanner.goto(link!);
  await expect(scanner.getByRole("button", { name: "Continue to reset password" })).toBeVisible();
  await scanner.close();

  // Record any toast shown, even one a full page load wipes (locally the action's
  // redirect is a full load; in production it keeps the page, and the toast).
  await page.addInitScript(() =>
    new MutationObserver(() => {
      const shown = document.querySelector('[data-slot="toast"]')?.textContent;
      if (shown) sessionStorage.setItem("toast-seen", shown);
    }).observe(document, { childList: true, subtree: true }),
  );
  await page.goto(link!);
  await expect(page).toHaveURL(link!);
  await (await hydrated(page.getByRole("button", { name: "Continue to reset password" }))).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/auth/reset`);
  // Locally the redirect is a full page load: type only once the form is hydrated.
  const newPassword = await hydrated(page.getByLabel("New password · 8 characters or more"));
  // A redirecting action is a success: no save-failure toast at any point.
  expect(await page.evaluate(() => sessionStorage.getItem("toast-seen"))).toBeNull();
  await expect(v3Toast(page)).toHaveCount(0);
  // A genuine failure (request dropped) still shows it and keeps the input.
  await page.route("**/auth/reset", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await newPassword.fill("a-brand-new-password");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(v3Toast(page)).toContainText("Could not save. Nothing was lost");
  await expect(newPassword).toHaveValue("a-brand-new-password");
  await page.unroute("**/auth/reset");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);

  // The link works once; the new password signs in.
  await page.goto(link!);
  await (await hydrated(page.getByRole("button", { name: "Continue to reset password" }))).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/auth/recover?link=invalid`);
  await page.goto(`${APP_ORIGIN}/app/today`);
  await signOut(page);
  await signInAs(page, APP_ORIGIN, account.email, "a-brand-new-password");
  await expect(page).toHaveURL(`${APP_ORIGIN}/app/today`);
});
