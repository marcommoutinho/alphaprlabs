import { Plus } from "lucide-react";
import Link from "@/components/alpha/link";

export const LIBRARY_PATH = "/admin/library";
export const TEMPLATES_PATH = "/admin/library/templates";
export const NEW_PEPTIDE_PATH = "/admin/library/peptides/new";
export const NEW_TEMPLATE_PATH = "/admin/library/templates/new";
export const peptidePath = (id: string) => `/admin/library/peptides/${id}`;
export const templatePath = (id: string) => `/admin/library/templates/${id}`;

export type LibraryTab = "peptides" | "templates";

export function LibraryHeader({ tab, counts }: { tab: LibraryTab; counts: { peptides: number; templates: number } }) {
  const add = tab === "peptides" ? { href: NEW_PEPTIDE_PATH, label: "Add peptide" } : { href: NEW_TEMPLATE_PATH, label: "Add template" };
  return (
    <>
      <header className="zb">
        <h1 className="zh">Library</h1>
        <i className="sp" />
        <Link href={add.href} aria-label={add.label} className="zi a" data-testid="library-add">
          <Plus className="ic" aria-hidden />
        </Link>
      </header>
      <nav aria-label="Library" className="zq f">
        <Link href={LIBRARY_PATH} aria-current={tab === "peptides" ? "page" : undefined}>
          Peptides · {counts.peptides}
        </Link>
        <Link href={TEMPLATES_PATH} aria-current={tab === "templates" ? "page" : undefined}>
          Templates · {counts.templates}
        </Link>
      </nav>
    </>
  );
}
