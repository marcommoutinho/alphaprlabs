import { NavCountsProvider } from "@/components/alpha/shell/nav-counts";
import { OfflineBar } from "@/components/alpha/shell/offline-bar";
import { PendingNavProvider, PendingOutlet } from "@/components/alpha/shell/pending-nav";
import { TabBar } from "@/components/alpha/shell/tab-bar";
import type { AppIdentity } from "@/lib/app/identity";
import { ServiceWorker } from "./service-worker";

export function AppShell({ identity, children }: { identity: AppIdentity; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col" data-slot="app-shell">
      <NavCountsProvider>
        <PendingNavProvider>
          <div className="flex min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top)]">
            <OfflineBar />
            <PendingOutlet>{children}</PendingOutlet>
          </div>
          <TabBar role={identity.role} />
          <ServiceWorker />
        </PendingNavProvider>
      </NavCountsProvider>
    </div>
  );
}
