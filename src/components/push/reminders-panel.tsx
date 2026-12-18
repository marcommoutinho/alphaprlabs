"use client";

import { useTransition } from "react";
import Link from "@/components/alpha/link";
import { useRouter } from "next/navigation";
import { sendTestNotification } from "@/app/(private)/app/notifications/actions";
import { ChevronRight, ChevronLeft } from "lucide-react";
import { Button } from "@/components/alpha/button";
import { isOnline, useOnline, OFFLINE_REASON } from "@/components/alpha/online";
import { useAlphaToast } from "@/components/alpha/toast";
import { AuthActions } from "@/components/auth/auth-frame";
import { RESEARCH_HOME } from "@/lib/auth/paths";
import { INSTALL_GUIDE_PATH } from "@/lib/install/detect";
import type { HeadsUpMinutes } from "@/lib/preferences/rules";
import { STATUS_LABEL, statusTone } from "@/lib/push/readiness";
import { cn } from "@/lib/utils";
import { HeadsUpSetting } from "./heads-up-setting";
import { readinessSeen, useReminders, type Reminders } from "./use-reminders";

// C2 copy is the prototype's, except "I've added it": installation is detected.
const COPY = {
  unsupportedStep: "This browser can't deliver push notifications. You can still use the schedule here; open the app to see what's due.",
  unsupportedSettings: "This browser can't deliver push notifications. Everything else works.",
  deniedStep:
    "Permission was denied. To restore it, open your phone's Settings → Notifications → Alpha PR Labs and allow notifications, then return here. The app can't turn this on for you.",
  deniedSettings:
    "Denied at the OS level. Restore it in Settings → Notifications → Alpha PR Labs, then return here. The app can't change this for you; your schedule still works without reminders.",
  failedSettings:
    "Permission was granted but this device couldn't be registered for reminders. Try again; if it keeps failing, reminders stay off and Today still shows what's due.",
  install: "On iPhone, reminders need the app on your Home Screen.",
  on: "Reminders on for this device.",
  off: "Reminders off. Your schedule is unchanged.",
  failed: "Permission granted, but registering this device failed. Try again.",
  offFailed: "Could not turn reminders off. Try again.",
};

type Props = { userId: string; vapidPublicKey: string; headsUpMinutes: HeadsUpMinutes };

/** Relative offsets stay accurate across multiple dose times and devices. */
function ReminderRail({ minutes, on }: { minutes: HeadsUpMinutes; on: boolean }) {
  const marker = on ? undefined : "of";
  return (
    <div className="zr3" data-testid="reminder-timing">
      {minutes ? (
        <span className={marker}>
          <i aria-hidden />−{minutes} min<b>Heads-up</b>
        </span>
      ) : null}
      <span className={on ? "du" : "of"}>
        <i aria-hidden />0 min<b>Due</b>
      </span>
      <span className={marker}>
        <i aria-hidden />
        +1 h<b>Follow-up</b>
      </span>
    </div>
  );
}

/** "Needs install": the one line, and the install guide (/app/install) for the steps. */
function InstallNote() {
  return (
    <>
      {COPY.install}{" "}
      <Link href={INSTALL_GUIDE_PATH} className="font-semibold text-signal-ink" data-testid="reminders-install-guide">
        See how to install it
      </Link>
    </>
  );
}

type Tone = "good" | "bad" | "neutral";

/**
 * The three device facts, as a group of rows (the prompt and Dose
 * reminders). Each row: data-testid "reminder-status", its label in
 * data-label, the value in "reminder-status-value".
 */
function StatusGroup({ reminders, labels }: { reminders: Reminders; labels: [string, string, string] }) {
  const { checking, status, installed } = reminders;
  const supported = status !== "unsupported";
  const rows: [string, string, Tone][] = [
    [labels[0], supported ? "Yes" : "No", supported ? "good" : "bad"],
    [labels[1], installed ? "Yes" : "Not yet", "neutral"],
    [labels[2], STATUS_LABEL[status], statusTone(status)],
  ];
  return (
    <div className="zl">
      {rows.map(([label, value, tone]) => (
        <div key={label} className="zr" data-testid="reminder-status" data-label={label}>
          <span className="nm">
            <b>{label}</b>
          </span>
          <span
            className={cn(
              "text-right text-[13px] font-semibold",
              !checking && tone === "good" && "text-done",
              !checking && tone === "bad" && "text-missed",
            )}
            data-testid="reminder-status-value"
          >
            {checking ? "Checking…" : value}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The push permission prompt: opened once by itself on the first
 * launch from the Home Screen (PushSync), and whenever asked for. Turning
 * reminders on asks the browser for permission; Not now goes on to Today.
 */
export function RemindersStep({ userId, vapidPublicKey, headsUpMinutes }: Props) {
  const reminders = useReminders(userId, vapidPublicKey);
  const toast = useAlphaToast();
  const router = useRouter();
  const { checking, status, canInstall } = reminders;
  const turnOn = async () => {
    if (!isOnline()) return; // offline: the button says so; nothing is sent
    const outcome = await reminders.turnOn();
    if (outcome === "enabled") toast.success({ message: COPY.on });
    else if (outcome === "failed") toast.error({ message: COPY.failed });
  };
  const toToday = () => {
    readinessSeen.mark();
    router.push(RESEARCH_HOME);
  };
  const note =
    status === "unsupported" ? COPY.unsupportedStep : status === "denied" ? COPY.deniedStep : status === "needs-install" ? <InstallNote /> : null;

  return (
    <>
      <section className="signal-research pt-9">
        <h1 className="zh">Dose reminders</h1>
        <p className="zld">
          A reminder names the peptide, the planned amount and the syringe units. A reminder never marks anything as taken — you confirm that
          yourself.
        </p>
        <ReminderRail minutes={headsUpMinutes} on />
        <h2 className="kk zg">On this phone</h2>
        <StatusGroup reminders={reminders} labels={["Push supported on this browser", "Installed to home screen", "Notification permission"]} />
        {note ? <p className="zno">{note}</p> : null}
      </section>
      <AuthActions className="flex flex-col gap-2.5">
        {!checking && (status === "not-requested" || status === "failed") ? (
          <Button variant="primary" size="lg" block saving={reminders.busy === "on"} savingLabel="Turning on…" needsConnection onClick={turnOn}>
            Turn on reminders
          </Button>
        ) : null}
        {status === "enabled" ? (
          <Button variant="ink" size="lg" block onClick={toToday}>
            Continue to Today
          </Button>
        ) : null}
        {canInstall ? (
          <Button variant="outline" size="lg" block onClick={reminders.install}>
            Install app
          </Button>
        ) : null}
        {status !== "enabled" ? (
          <Button variant="outline" size="lg" block onClick={toToday}>
            Not now
          </Button>
        ) : null}
      </AuthActions>
    </>
  );
}

/**
 * R8 Tracking › Dose reminders (/app/notifications): reminders on this
 * device, in Signal. Turning them on asks the browser
 * for permission; the device facts, and the ways out of a denied or
 * unsupported state, as on the prompt. Per device: a new phone asks again.
 */
export function RemindersSettings({ userId, vapidPublicKey, testEnabled, headsUpMinutes }: Props & { testEnabled: boolean }) {
  const reminders = useReminders(userId, vapidPublicKey);
  const toast = useAlphaToast();
  const [testing, startTest] = useTransition();
  const { checking, status, canInstall } = reminders;

  const turnOn = async () => {
    if (!isOnline()) return; // offline: the button says so; nothing is sent
    const outcome = await reminders.turnOn();
    if (outcome === "enabled") toast.success({ message: COPY.on });
    else if (outcome === "failed") toast.error({ message: COPY.failed });
  };
  const turnOff = async () => {
    if (!isOnline()) return; // offline: the button says so; nothing is sent
    if (await reminders.turnOff()) toast.success({ message: COPY.off });
    else toast.error({ message: COPY.offFailed });
  };
  const sendTest = () => {
    if (!isOnline()) return; // offline: the button says so; nothing is sent
    startTest(async () => {
      try {
        const result = await sendTestNotification();
        if (result.tone === "error") toast.error({ message: result.toast });
        else toast.success({ message: result.toast });
      } catch {
        toast.error({ message: "Could not send the test notification. Try again." });
      }
    });
  };
  const warning = status === "denied" ? COPY.deniedSettings : status === "failed" ? COPY.failedSettings : null;
  const note = status === "unsupported" ? COPY.unsupportedSettings : status === "needs-install" ? <InstallNote /> : null;

  const online = useOnline();
  const enabled = status === "enabled";
  const canToggle = !checking && (enabled || status === "not-requested" || status === "failed");
  return (
    <main className="signal-research zs">
      <nav aria-label="Dose reminders" className="zb">
        <Link href="/app/me" className="bk">
          <ChevronLeft size={18} aria-hidden />
          Me
        </Link>
      </nav>
      <header className="zrow">
        <h1 className="zh">Dose reminders</h1>
        {canToggle ? (
          <button
            type="button"
            aria-pressed={enabled}
            aria-label={enabled ? "Turn off reminders" : "Turn on reminders"}
            className="zt"
            onClick={enabled ? turnOff : turnOn}
            disabled={!online || Boolean(reminders.busy)}
            aria-busy={Boolean(reminders.busy)}
          >
            <i />
          </button>
        ) : null}
      </header>
      {warning ? (
        <p role={status === "failed" ? "alert" : undefined} className="zer" data-testid="reminders-warning">
          {warning}
        </p>
      ) : null}
      {note ? <p className="zno">{note}</p> : null}
      {!online && canToggle ? <p className="zfn">{OFFLINE_REASON}</p> : null}
      <ReminderRail minutes={headsUpMinutes} on={enabled} />
      <HeadsUpSetting minutes={headsUpMinutes} />
      <h2 className="kk zg">On this phone</h2>
      <div className="zl">
        <div className="zr">
          <span className="nm">
            <b>Follow-up</b>
          </span>
          <span className="v">1 hour after, once</span>
        </div>
        <div className="zr">
          <span className="nm">
            <b>Supplements</b>
          </span>
          <span className="v">No heads-up</span>
        </div>
        {!reminders.installed ? (
          <Link href={INSTALL_GUIDE_PATH} className="zr">
            <span className="nm">
              <b>Install the app</b>
            </span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        ) : null}
      </div>
      <StatusGroup reminders={reminders} labels={["Push supported", "Installed to home screen", "Permission on this device"]} />
      <p className="zfn" data-testid="reminders-delivery">
        Advance heads-up lets you change or disable the default reminder 15 minutes before each planned dose. Reminders also arrive when it’s due and
        an hour later if you haven’t logged it, showing the peptide, planned amount and syringe units with a saved mix. Reminders never log doses for
        you, and each device needs permission, so new phones ask again.
      </p>
      {canInstall ? (
        <Button variant="outline" className="mt-5" size="lg" block onClick={reminders.install}>
          Install app
        </Button>
      ) : null}
      {testEnabled ? (
        <Button variant="outline" className="mt-5" size="lg" block saving={testing} savingLabel="Sending…" needsConnection onClick={sendTest}>
          Send test notification
        </Button>
      ) : null}
    </main>
  );
}
