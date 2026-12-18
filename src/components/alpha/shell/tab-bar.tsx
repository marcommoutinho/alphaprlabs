"use client";

import Link from "@/components/alpha/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { AppRole } from "@/lib/app/identity";
import { activeKey, businessItems, isUnder, tabsFor, type NavItem } from "@/lib/alpha/nav";
import { useNavCounts } from "./nav-counts";
import { NavLinkPending, usePendingNav } from "./pending-nav";

const glyphs: Record<string, React.ReactNode> = {
  overview: <path d="M4 17a8 8 0 0 1 16 0M12 17l4-6" />,
  stock: <path d="M9 3h6M10 3v5l-4.3 9.2A2.6 2.6 0 0 0 8 21h8a2.6 2.6 0 0 0 2.3-3.8L14 8V3M8 15h8" />,
  ledger: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  "admin-library": <path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z" />,
  people: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20a6 6 0 0 1 12 0M17 14.2a4.6 4.6 0 0 1 4 5.8" /><circle cx="17.5" cy="9" r="2.4" /></>,
};

export function TabBar({ role }: { role: AppRole }) {
  const pathname = usePathname();
  const business = role === "admin" && isUnder(pathname, "/admin");
  const tabs = business ? businessItems() : tabsFor(role);
  const counts = useNavCounts();
  const pending = usePendingNav();
  const current = pending?.key ?? activeKey(tabs, pathname);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const more = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        more.current?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function destination(tab: NavItem) {
    const count = counts[tab.key]?.text;
    return (
      <Link key={tab.key} href={tab.href} onClick={() => setOpen(false)}
        aria-current={current === tab.key ? "page" : undefined}
        aria-label={count && tab.key === "stock" ? `Stock, ${count}` : tab.label}>
        {business && <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{glyphs[tab.key]}</svg>}
        <span>{tab.label}</span>
        {count && <i className="signal-badge">{count === "low" ? "1" : count.split(" ")[0]}</i>}
        <NavLinkPending navKey={tab.key} href={tab.href} />
      </Link>
    );
  }

  return (
    <nav aria-label={business ? "Business" : "Main"} className="app-tabbar" ref={root} data-area={business ? "business" : "research"}>
      <div className="signal-tabs">{(business ? tabs : tabs.slice(0, 2)).map(destination)}</div>
      {!business && (
        <>
          <button type="button" ref={more} className="signal-more" aria-label="More" aria-expanded={open}
            aria-controls={menuId} onClick={() => setOpen((value) => !value)}>
            <svg aria-hidden viewBox="0 0 24 24" fill="currentColor">
              <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
            </svg>
          </button>
          <div id={menuId} className="signal-menu" hidden={!open}>{tabs.slice(2).map(destination)}</div>
        </>
      )}
    </nav>
  );
}
