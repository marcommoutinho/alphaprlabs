"use client";

import { Eye, EyeOff, LogOut } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { savePreferencesAction, shareWithTeamAction, stopSharingAction } from "@/app/(private)/app/me/actions";
import { setSupplementTrackingAction } from "@/app/(private)/app/supplements/actions";
import { setTrackingAction } from "@/app/(private)/app/supplies/actions";
import { applyAppearance } from "@/components/alpha/appearance";
import { buttonVariants } from "@/components/alpha/button-variants";
import { Switch } from "@/components/alpha/field";
import Link from "@/components/alpha/link";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
import { Group, GroupLabel } from "@/components/alpha/list";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { useSignOut } from "@/components/app-shell/use-sign-out";
import { useThisDevice } from "@/components/push/use-install";
import { rememberedReminders } from "@/components/push/use-reminders";
import { type Appearance, PALETTES, APPEARANCES, DEFAULT_APPEARANCE } from "@/lib/alpha/appearance";
import { INSTALL_GUIDE_PATH, installItemLabel } from "@/lib/install/detect";
import { SYRINGE_CAPACITIES } from "@/lib/calculator/calculator";
import {
  appearanceRowLabel,
  type PreferencePatch,
  type Preferences,
  SYRINGE_CHOICE_LABEL,
  WEIGHT_UNIT_LABEL,
  WEIGHT_UNITS,
} from "@/lib/preferences/rules";
import { NEVER_ADDS, SUPPLIES_INTRO } from "@/lib/supplies/rules";
import { TERMS_ME_LINK } from "@/lib/auth/terms";
import { R8_COPY, R8_TITLE, type ShareEvent } from "@/lib/support/view";
import { cn } from "@/lib/utils";
import { BackBar } from "@/components/alpha/back-bar";
import { useRequestKey, useSheetAction } from "../supplies/supplies-shared";
import { ShareSheet, StopSheet } from "./me-sheets";
import { SettingRow } from "./setting-row";

export type MeView = {
  id: string;
  name: string;
  initials: string;
  email: string;
  /** "Researcher since Aug 2026" */
  since: string;
  sharing: boolean;
  /** "Shared since Fri, Sep 11, 2026 · 7:30 AM", or null. */
  sharingSince: string | null;
  events: ShareEvent[];
  supplyTracking: boolean;
  supplementTracking: boolean;
  /** "3 routines" (while supplement tracking is on). */
  routines: string;
  preferences: Preferences;
  /** The account's appearance, or null: never chosen on the account. */
  appearance: Appearance | null;
};

const SUPPLEMENTS_NOTE = "Track supplement routines with reminders and Taken, beside your doses. Turning it off keeps every routine and record.";
/** The URL preserves the current settings panel across reloads and saves. */
export function MeScreen({ view, panel }: { view: MeView; panel?: string }) {
  if (panel === "support" || panel === "preferences") {
    return (
      <main className="signal-me">
        <BackBar href="/app/me" label="Me" />
        <h1 className="zh">{panel === "support" ? "Support access" : "Preferences"}</h1>
        {panel === "support" ? <SupportAccess view={view} /> : <PreferencesPanel view={view} />}
      </main>
    );
  }
  return (
    <main className="signal-me">
      <header className="zme">
        <i className="av" aria-hidden>{view.initials}</i>
        <div className="min-w-0 wrap-anywhere">
          <h1>{view.name}</h1>
          <p><span data-testid="me-email">{view.email}</span><br /><span data-testid="me-since">{view.since}</span></p>
        </div>
      </header>
      <Tracking view={view} />
      <section aria-labelledby="me-support">
        <GroupLabel id="me-support">Support access</GroupLabel>
        <SettingRow label={R8_TITLE} value={view.sharing ? "On" : "Off"} href="/app/me?panel=support" testId="me-access" />
      </section>
      <Tools />
      <section aria-labelledby="me-preferences">
        <GroupLabel id="me-preferences">Preferences</GroupLabel>
        <Group>
          <SettingRow label="Default syringe" value={SYRINGE_CHOICE_LABEL[view.preferences.defaultSyringe]} href="/app/me?panel=preferences" testId="pref-syringe" />
          <SettingRow label="Weight unit" value={WEIGHT_UNIT_LABEL[view.preferences.weightUnit]} href="/app/me?panel=preferences" testId="pref-weight" />
          <SettingRow label="Appearance" value={appearanceRowLabel(view.appearance)} href="/app/me?panel=preferences" testId="pref-appearance" />
        </Group>
      </section>
      <Account />
    </main>
  );
}

/** R8 "Support access": the switch (on → R17; off → the stop confirmation) and every share and stop since. */
function SupportAccess({ view }: { view: MeView }) {
  const share = useSheetAction(shareWithTeamAction);
  const stop = useSheetAction(stopSharingAction);
  const shareKey = useRequestKey();
  const stopKey = useRequestKey();
  const [sheet, setSheet] = useState<"share" | "stop" | null>(null);
  const labelId = useId();
  const pending = share.pending || stop.pending;

  const allow = () =>
    share.run({ requestKey: shareKey.keyFor({ kind: "share" }) }, () => {
      shareKey.done();
      setSheet(null);
    });
  const stopNow = () =>
    stop.run({ requestKey: stopKey.keyFor({ kind: "stop" }) }, () => {
      stopKey.done();
      setSheet(null);
    });

  return (
    <section>
      <div data-testid="support-card" data-sharing={view.sharing}>
        <div className="zsh">
          <span aria-hidden className={cn("status-ring", view.sharing && "on")}>{view.sharing ? "On" : "Off"}</span>
          <div className="min-w-0 flex-1">
            <div id={labelId} className="mb-2 text-[15px] font-semibold">{R8_TITLE}</div>
            <Switch checked={view.sharing} disabled={pending} onCheckedChange={(on) => setSheet(on ? "share" : "stop")} aria-labelledby={labelId} />
          </div>
        </div>
        <p className="mt-5 text-[13px] leading-normal text-ink-2">{R8_COPY}</p>
        {view.sharingSince ? (
          <p className="mt-2 flex items-center gap-1.5 text-[13px] font-semibold text-done" data-testid="support-since">
            <Eye className="size-4 shrink-0" aria-hidden />
            {view.sharingSince}
          </p>
        ) : null}
      </div>

      {view.events.length ? (
        <section aria-labelledby="me-sharing-history" className="mt-6">
          <GroupLabel id="me-sharing-history" className="laptop:px-0">
            Sharing history
          </GroupLabel>
          <Group className="mx-3 laptop:mx-0" data-testid="sharing-history">
            {view.events.map((event) => (
              <div key={event.key} className="flex min-h-14 items-center gap-3 px-4 py-2.5" data-testid="share-event" data-kind={event.kind}>
                <span
                  className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", event.kind === "shared" ? "bg-done-tint text-done" : "bg-sunken text-ink-2")}
                  aria-hidden
                >
                  {event.kind === "shared" ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{event.label}</span>
                  <span className="mt-0.5 block font-mono text-[12px] text-ink-3">{event.time}</span>
                </span>
              </div>
            ))}
          </Group>
        </section>
      ) : null}

      <ShareSheet open={sheet === "share"} pending={share.pending} onAllow={allow} onClose={() => setSheet(null)} />
      <StopSheet open={sheet === "stop"} pending={stop.pending} onStop={stopNow} onClose={() => setSheet(null)} />
    </section>
  );
}

/** "At dose time" while this device has reminders on for this account, else "Off" (read on the device). */
function useDeviceReminders(userId: string): string {
  const [value, setValue] = useState("");
  useEffect(() => {
    const read = () => setValue(rememberedReminders(userId) ? "At dose time" : "Off");
    read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [userId]);
  return value;
}

/** R8 "Tracking": the vial and supplement switches (moved here from Supplies) and dose reminders. */
function Tracking({ view }: { view: MeView }) {
  const [sheet, setSheet] = useState<"vials" | "supplements" | null>(null);
  const reminders = useDeviceReminders(view.id);
  return (
    <section className="ztl" aria-label="Tracking">
      <button className={view.supplyTracking ? "on" : ""} onClick={() => setSheet("vials")} data-testid="me-supplies">
        <i aria-hidden /><b>Vials and supplies</b><small data-testid="me-supplies-value">{view.supplyTracking ? "On" : "Off"}</small>
      </button>
      <button className={view.supplementTracking ? "on" : ""} onClick={() => setSheet("supplements")} data-testid="me-supplements">
        <i aria-hidden /><b>Supplements</b><small data-testid="me-supplements-value">{view.supplementTracking ? view.routines : "Off"}</small>
      </button>
      <Link className={reminders === "At dose time" ? "on" : ""} href="/app/notifications" data-testid="me-reminders">
        <i aria-hidden /><b>Dose reminders</b><small data-testid="me-reminders-value">{reminders}</small>
      </Link>
      <TrackingSheet
        open={sheet === "vials"}
        title="Vials and supplies"
        label="Track vials"
        on={view.supplyTracking}
        note={`${SUPPLIES_INTRO} ${NEVER_ADDS}`}
        action={setTrackingAction}
        link={{ href: "/app/supplies", label: "Open Supplies" }}
        onClose={() => setSheet(null)}
      />
      <TrackingSheet
        open={sheet === "supplements"}
        title="Supplements"
        label="Track supplements"
        on={view.supplementTracking}
        note={SUPPLEMENTS_NOTE}
        action={setSupplementTrackingAction}
        link={{ href: "/app/supplements", label: "Open Supplements" }}
        onClose={() => setSheet(null)}
      />
    </section>
  );
}

function TrackingSheet({
  open,
  title,
  label,
  on,
  note,
  action,
  link,
  onClose,
}: {
  open: boolean;
  title: string;
  label: string;
  on: boolean;
  note: string;
  action: (input: { enabled: boolean }) => Promise<{ saved?: boolean; toast?: string; tone?: string; error?: string }>;
  link: { href: string; label: string };
  onClose: () => void;
}) {
  const save = useSheetAction(action);
  const [target, setTarget] = useState(on);
  const checked = save.pending ? target : on;
  const labelId = useId();
  const online = useOnline();
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <SheetContent size="auto" title={title}>
        <Group>
          <div className="flex min-h-14 items-center gap-3 px-4 py-2">
            <span className="min-w-0 flex-1 text-base" id={labelId}>
              {label}
            </span>
            <Switch
              checked={checked}
              disabled={save.pending || !online}
              onCheckedChange={(next) => {
                setTarget(next);
                save.run({ enabled: next });
              }}
              aria-labelledby={labelId}
            />
          </div>
        </Group>
        <p className="mx-2 text-[13px] leading-[19px] text-ink-3">{note}</p>
        {checked ? (
          <Link href={link.href} className={cn(buttonVariants({ variant: "outline", size: "md", block: true }), "mt-1")} onClick={onClose}>
            {link.label}
          </Link>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** "Tools": the vial calculator (Marco, 2026-09-29), also a Cycles header action and in the account menu. */
function Tools() {
  return (
    <section aria-labelledby="me-tools" className="mt-6">
      <GroupLabel id="me-tools" className="laptop:px-0">
        Tools
      </GroupLabel>
      <Group className="mx-3 laptop:mx-0">
        <SettingRow label="Vial calculator" value="" href="/app/calculator" testId="me-calculator" />
      </Group>
    </section>
  );
}

function PreferencesPanel({ view }: { view: MeView }) {
  const save = useSheetAction(savePreferencesAction);
  const request = useRequestKey();
  const online = useOnline();
  const { defaultSyringe, weightUnit, appearance } = view.preferences;
  const pick = (patch: PreferencePatch) => {
    save.run({ requestKey: request.keyFor(patch), patch }, () => {
      request.done();
      if (patch.appearance) applyAppearance(patch.appearance);
    });
  };
  return (
    <fieldset disabled={save.pending || !online} aria-busy={save.pending} title={online ? undefined : OFFLINE_REASON}>
      <GroupLabel id="syringes">Default syringe</GroupLabel>
      <div className="zq f" role="group" aria-labelledby="syringes">
        {[...SYRINGE_CAPACITIES].reverse().map((value) => (
          <button key={value} aria-pressed={defaultSyringe === value} onClick={() => pick({ defaultSyringe: value })}>
            {SYRINGE_CHOICE_LABEL[value]}
          </button>
        ))}
      </div>
      <div aria-hidden className="zbr"><i style={{ width: `${1000 / defaultSyringe}%` }} /></div>
      <div className="zax"><span>0</span><span>10 units shown</span><span>{defaultSyringe}</span></div>
      <GroupLabel id="weights">Weight unit</GroupLabel>
      <div className="zq f" role="group" aria-labelledby="weights">
        {WEIGHT_UNITS.map((unit) => (
          <button key={unit} aria-pressed={weightUnit === unit} onClick={() => pick({ weightUnit: unit })}>
            {WEIGHT_UNIT_LABEL[unit]}
          </button>
        ))}
      </div>
      <GroupLabel id="palette">Appearance</GroupLabel>
      <div className="zq" role="group" aria-labelledby="palette">
        {APPEARANCES.map((key) => (
          <button key={key} className="flex items-center gap-2" aria-pressed={(appearance ?? DEFAULT_APPEARANCE) === key} onClick={() => pick({ appearance: key })}>
            <span aria-hidden className="size-4 rounded-full border border-black/10" style={{background: PALETTES[key].accent}} />
            {PALETTES[key].label}
          </button>
        ))}
      </div>
      {save.error && <p role="alert">{save.error}</p>}
    </fieldset>
  );
}

/**
 * "Install the app" (a phone or tablet) or "Get the app on your phone" (a
 * laptop): the install guide. Only in a browser tab: decided in the browser,
 * so the installed app never shows it, not even for a moment.
 */
function InstallRow() {
  const device = useThisDevice();
  if (!device || device.installed) return null;
  return <SettingRow label={installItemLabel(device)} value="" href={INSTALL_GUIDE_PATH} testId="me-install" />;
}

/** R8 "Account": the install guide (in a browser tab), the research terms (read-only) and Sign out. */
function Account() {
  const { pending, offline, signOut } = useSignOut();
  return (
    <section aria-labelledby="me-app">
      <GroupLabel id="me-app">App</GroupLabel>
      <Group>
      <InstallRow />
      <SettingRow label={TERMS_ME_LINK} value="" href="/app/me/disclaimer" testId="me-disclaimer" />
      </Group>
      <button
        type="button"
        disabled={pending || offline}
        aria-busy={pending || undefined}
        title={offline ? OFFLINE_REASON : undefined}
        onClick={signOut}
        className="mt-7 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-[var(--fut)] px-4 text-[13px] font-semibold text-missed hover:bg-[color-mix(in_oklab,var(--ink)_3%,transparent)] disabled:opacity-60"
      >
        <LogOut className="size-[18px]" aria-hidden />
        Sign out
      </button>
    </section>
  );
}
