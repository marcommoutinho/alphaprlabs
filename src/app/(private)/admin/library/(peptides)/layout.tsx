import { LibraryHeader } from "@/components/admin/library/library-header";
import { PeptideList } from "@/components/admin/library/peptide-list";
import { requireAdmin } from "@/lib/auth/session";
import { listAdminPeptides } from "@/lib/library/service";
import { createClient } from "@/lib/supabase/server";
import { countTemplates } from "@/lib/templates/service";

/** Keep the filter in place when an editor opens. Draft and withdrawn
 * entries remain restricted to admins by the server and database reads. */
export default async function PeptidesLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin("/admin/library");
  const db = await createClient();
  const [entries, templates] = await Promise.all([listAdminPeptides(db), countTemplates(db)]);
  return (
    <div className="w-full" data-testid="library">
      <section aria-label="Peptide list" className="zs go">
        <LibraryHeader tab="peptides" counts={{ peptides: entries.length, templates }} />
        <PeptideList entries={entries} />
      </section>
      {children}
    </div>
  );
}
