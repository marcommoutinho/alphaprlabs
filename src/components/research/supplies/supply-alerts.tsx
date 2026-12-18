"use client";

import { ChevronLeft } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useRef, useState } from "react";
import { saveSupplyLeadDays } from "@/app/(private)/app/supplies/alerts/actions";
import Link from "@/components/alpha/link";
import { useOnline, OFFLINE_REASON } from "@/components/alpha/online";
import { useAlphaToast } from "@/components/alpha/toast";
import { useSupplyAlerts } from "@/components/push/use-supply-alerts";
import { shortDate } from "@/lib/alpha/format";
import { REFRESH_STALLED, SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { SUPPLY_ALERT_TEXT, supplyWarningDay } from "@/lib/supplies/alerts";
import type { SupplyRow } from "@/lib/supplies/forecast";
import "./supply-alerts.css";

const PHONE_STATE = {
  unsupported: "Not available on this device",
  blocked: "Blocked in this phone's settings",
  on: "On · private on the lock screen",
  off: "Off",
  failed: REFRESH_STALLED,
};

type Props = { userId: string; lead: number; warning: SupplyRow | null; vapid: string };

export function SupplyAlerts({ userId, lead, warning, vapid }: Props) {
  const phone = useSupplyAlerts(userId, vapid);
  const online = useOnline();
  const toast = useAlphaToast();
  const [shown, setShown] = useState<number | null>(null);
  const requested = useRef<number | null>(null);
  const current = shown ?? lead;
  const day = warning && supplyWarningDay(warning, current);
  const enabled = phone.state === "on";
  const blocked = phone.state === "blocked";

  // Keep rapid taps responsive while writing only the latest requested value.
  async function changeLead(value: number) {
    const writing = requested.current !== null;
    requested.current = value;
    setShown(value);
    if (writing) return;
    try {
      while (requested.current !== null) {
        const days: number = requested.current;
        if (!(await saveSupplyLeadDays(userId, days))) {
          toast.error({ message: SAVE_FAILED_MESSAGE });
          break;
        }
        if (requested.current === days) break;
      }
    } catch (error) {
      unstable_rethrow(error);
      toast.error({ message: SAVE_FAILED_MESSAGE });
    } finally {
      requested.current = null;
      setShown(null);
    }
  }

  const toggle = async () => {
    const result = await phone.toggle();
    if (result === "failed") toast.error({ message: SAVE_FAILED_MESSAGE });
    else if (enabled && result === "off") toast.success({ message: "Phone alerts off · in-app warnings stay on" });
  };

  return (
    <main className="signal-research zs supply-alerts">
      <nav className="zb">
        <Link className="bk" href="/app/supplies"><ChevronLeft size={18} aria-hidden />Vials</Link>
      </nav>
      <h1 className="zh">Supply alerts</h1>
      <div className="zrow mt-[22px]">
        <div aria-live="polite">
          <small>Warn me</small>
          <b>{current} {current === 1 ? "day" : "days"} ahead</b>
          {warning && day && <p>{warning.name.split(" ")[0]} warning {shortDate(day)}</p>}
        </div>
        <span className="zn" aria-busy={shown !== null}>
          <button type="button" aria-label="Fewer days" disabled={!online || current === 1} onClick={() => changeLead(current - 1)}>−</button>
          <button type="button" aria-label="More days" disabled={!online || current === 60} onClick={() => changeLead(current + 1)}>+</button>
        </span>
      </div>
      <div className="zl mt-3.5">
        <div className="zr"><span className="nm"><b>In the app</b></span><span className="v">Always on</span></div>
        <div className="zr">
          <span className="nm">
            <b>Phone alerts</b>
            <small id="supply-phone-state" aria-live="polite">{phone.state ? PHONE_STATE[phone.state] : "…"}</small>
          </span>
          <button type="button" className="zt" role="switch" aria-checked={enabled} aria-label="Phone alerts"
            aria-describedby="supply-phone-state" disabled={!online || phone.busy || !phone.state || blocked || phone.state === "unsupported"}
            onClick={toggle}><i /></button>
        </div>
      </div>
      {blocked && (
        <button type="button" className="zp mt-2.5" onClick={() => toast.error({
          message: "Permission was denied. To restore it, open your phone's Settings → Notifications → Alpha PR Labs and allow notifications, then return here. The app can't turn this on for you.",
        })}>Open phone settings</button>
      )}
      {enabled && <Preview />}
      <p className="zfn">Dose reminders are set separately.</p>
      {!online && <p className="zfn">{OFFLINE_REASON}</p>}
    </main>
  );
}

/** A local preview only. No call to the push service, app badge or device notification APIs. */
function Preview() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState<Date | null>(null);
  function show() {
    setOpened(new Date());
    dialog.current?.showModal();
  }
  return (
    <>
      <button type="button" className="zx q" onClick={show}>Preview a phone alert</button>
      <dialog ref={dialog} className="supply-preview" aria-label="Simulated lock screen">
        <span className="tg">Simulated lock screen · nothing is sent</span>
        <time>{opened?.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).split(" ")[0]}</time>
        <span>{opened?.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>
        <Link className="nt" href="/app/supplies" onClick={() => dialog.current?.close()}>
          <i>αPR</i>
          <p><b>Alpha PR<small>now</small></b>{SUPPLY_ALERT_TEXT}</p>
        </Link>
        <button type="button" className="cl" onClick={() => dialog.current?.close()}>Close preview</button>
      </dialog>
    </>
  );
}
