"use client";

import { createContext, useContext, useRef, type RefObject } from "react";
import { cn } from "@/lib/utils";
import { ToastProvider } from "./toast";

const PortalContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

/**
 * Where sheets and menus portal to: inside the root, so they keep
 * its fonts (the document's own font is the public site's).
 */
export function useAlphaPortal(): RefObject<HTMLDivElement | null> | undefined {
  return useContext(PortalContext) ?? undefined;
}

/**
 * The private layout provides the palette on <html>. Portals and toasts
 * stay inside this root so they also inherit the local Sora font.
 */
export function AlphaRoot({ className, children }: { className?: string; children: React.ReactNode }) {
  const portalRef = useRef<HTMLDivElement>(null);
  return (
    <div className={cn("alpha", className)}>
      <PortalContext value={portalRef}>
        <ToastProvider>{children}</ToastProvider>
      </PortalContext>
      <div ref={portalRef} className="contents" data-alpha-portals="" />
    </div>
  );
}
