"use client";

import { ChevronLeft } from "lucide-react";
import Link from "@/components/alpha/link";
import { InstallGuide, installLead, installTitle } from "./install-guide";
import { useInstallDevice } from "./use-install";

/**
 * Me › Install the app (/app/install; "Get the app on your phone" on a
 * laptop): the install guide for every signed-in person, reached from Me and
 * the account menu while not in the installed app.
 */
export function InstallScreen() {
  const { device, acceptedHere, install } = useInstallDevice();
  return (
    <main className="signal-research zs">
      <nav aria-label="Install the app" className="zb">
        <Link href="/app/me" className="bk">
          <ChevronLeft size={18} aria-hidden /> Me
        </Link>
      </nav>
      <header>
        {device ? (
          <>
            <h1 className="zh">{installTitle(device)}</h1>
            <p className="zld">{installLead(device)}</p>
          </>
        ) : (
          <div aria-busy="true" className="mt-1">
            <div className="h-[37px] w-2/3 animate-pulse rounded-[10px] bg-sunken" />
            <div className="mt-3 h-5 w-full animate-pulse rounded-[8px] bg-sunken" />
          </div>
        )}
      </header>
      {device ? <InstallGuide device={device} install={install} acceptedHere={acceptedHere} /> : null}
    </main>
  );
}
