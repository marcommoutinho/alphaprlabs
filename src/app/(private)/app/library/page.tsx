import { LibraryScreen } from "@/components/research/library/library-screen";
import { RestoreGate } from "@/components/research/restore-gate";
import { requireResearcher } from "@/lib/auth/session";
import { listCycles } from "@/lib/cycles/service";
import { listAvailablePeptides } from "@/lib/library/research";
import { libraryMeta, libraryRows, peptidesInCycles } from "@/lib/library/screen";
import { createClient } from "@/lib/supabase/server";
import LibraryLoading from "./loading";

/**
 * R11 Library: the peptides still offered (entries marked "Not
 * offered" never appear here; Marco, 2026-09-26), each tagged when one of
 * the caller's own current cycles uses it. Supplied templates are browsed
 * from Cycles (R10 "Browse templates"). Loading and error: ./loading.tsx,
 * ./error.tsx. Put back by back or forward, it shows the loading placeholders
 * while the server is asked again (RestoreGate), never the list from before.
 */
export default async function LibraryPage() {
  const person = await requireResearcher("/app/library");
  const db = await createClient();
  // The list links to the template browser. Count published templates without
  // loading every plan and phase or resolving withdrawn peptides on this screen.
  const [peptides, cycles, templates] = await Promise.all([
    listAvailablePeptides(db),
    listCycles(db, person.id),
    db.from("cycle_templates").select("id", { count: "exact", head: true }).not("published_at", "is", null),
  ]);
  if (templates.error) throw new Error(`Could not count templates: ${templates.error.message}`);
  const rows = libraryRows(peptides, peptidesInCycles(cycles, new Date()));
  return (
    <RestoreGate id={crypto.randomUUID()} placeholder={<LibraryLoading />} failed={{ title: "Library", heading: "Couldn't load the library" }}>
      <LibraryScreen meta={libraryMeta(peptides)} rows={rows} templateCount={templates.count ?? 0} />
    </RestoreGate>
  );
}
