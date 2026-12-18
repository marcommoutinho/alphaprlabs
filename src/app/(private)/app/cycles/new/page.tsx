import { notFound } from "next/navigation";
import { CycleBuilder } from "@/components/research/cycles/builder/cycle-builder";
import { requireResearcher } from "@/lib/auth/session";
import { blankMix, type BuilderMix, builderFromForm, mixFrom, newBuilderPlan, togglePlan } from "@/lib/cycles/builder";
import { timeZoneOptions } from "@/lib/cycles/display";
import { type CycleForm, type CyclePeptide, DATES_ZONE, formFromTemplate, tomorrowIn } from "@/lib/cycles/rules";
import { getTemplateForCopy, listCyclePeptides } from "@/lib/cycles/service";
import { loadSupplyData } from "@/lib/supplies/planning";
import { supplyContext } from "@/lib/supplies/forecast";
import { createClient } from "@/lib/supabase/server";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

const CUSTOM: CycleForm = { cycleId: null, version: null, templateId: null, name: "", timeZone: "", goal: "", baseline: "", plans: [] };

/**
 * R4a–c New cycle (design v3): custom, or `?template=<id>` to start from a
 * supplied template, prefilled (R10 "Browse templates", the Library's "Use
 * as starting point"). Day 1 is tomorrow in the cycle's time zone until the
 * researcher picks a start (it may be in the past); the copy is the
 * researcher's own, including any peptide the template names that is no
 * longer offered (Marco, 2026-09-26). A peptide the researcher already has a
 * saved mix for starts from it; any other starts on R8's default syringe.
 * `?peptide=<id>` (R12 "Add to a cycle") starts a custom cycle with that
 * peptide checked.
 */
export default async function NewCyclePage({ searchParams }: { searchParams: SearchParams }) {
  const { template: templateParam, peptide: peptideParam } = await searchParams;
  const templateId = typeof templateParam === "string" ? templateParam : null;
  const peptideId = !templateId && typeof peptideParam === "string" ? peptideParam.toLowerCase() : null;
  const query = templateId ? `?template=${encodeURIComponent(templateId)}` : peptideId ? `?peptide=${encodeURIComponent(peptideId)}` : "";
  const person = await requireResearcher(`/app/cycles/new${query}`);
  const { defaultSyringe } = person.preferences;
  const db = await createClient();
  const [library, data] = await Promise.all([
    listCyclePeptides(db),
    loadSupplyData(db, person.id),
  ]);
  let peptides: CyclePeptide[] = library;
  // The server renders before it knows the device's zone: day 1 starts as
  // tomorrow in DATES_ZONE, and the builder moves it to the chosen zone's.
  const now = new Date().toISOString();
  const start = tomorrowIn(now, DATES_ZONE);

  // The newest saved mix per peptide (listMixtures is newest first).
  const savedMixes: Record<string, BuilderMix> = {};
  for (const mixture of data.mixtures) savedMixes[mixture.peptideId] ??= mixFrom(mixture, false);

  let form = CUSTOM;
  let templateName: string | null = null;
  if (templateId) {
    const template = await getTemplateForCopy(db, templateId);
    if (!template) notFound();
    form = formFromTemplate(template, start, "");
    templateName = template.name;
    // Names for the template's peptides the library no longer lists.
    const known = new Set(peptides.map((peptide) => peptide.id));
    peptides = [...peptides, ...template.peptides.filter((peptide) => !known.has(peptide.id))];
  }
  const supply = supplyContext({ ...data, now, editingCycleId: null, peptides: new Map(peptides.map(p => [p.id, p])) });
  let initial = builderFromForm(form, start, { mixes: new Map(Object.entries(savedMixes)), syringe: defaultSyringe });
  // R12's "Add to a cycle": that peptide starts checked (one the library offers; anything else is ignored).
  if (peptideId && library.some((peptide) => peptide.id === peptideId && peptide.available)) {
    initial = togglePlan(initial, peptideId, () => newBuilderPlan(peptideId, savedMixes[peptideId] ?? blankMix(defaultSyringe)));
  }

  return (
    <CycleBuilder
      supply={supply}
      initial={initial}
      peptides={peptides}
      zones={timeZoneOptions(["UTC"])}
      now={now}
      datesZone={DATES_ZONE}
      templateName={templateName}
      savedMixes={savedMixes}
      defaultSyringe={defaultSyringe}
    />
  );
}
