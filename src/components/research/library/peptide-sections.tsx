import Link from "@/components/alpha/link";
import { SECTION_EMPTY } from "@/lib/library/screen";

/**
 * R12's company content: research summary, cycling off and supporting
 * supplements. Shared by the researcher's peptide page and the admin's
 * "Preview as researcher" (D6), so the preview is exactly what researchers
 * read. `preview` leaves out the link into the researcher's own supplements.
 */
export function PeptideSections({
  peptide,
  preview = false,
}: {
  peptide: { information: string; cyclingOff: string; supplement: string };
  preview?: boolean;
}) {
  return (
    <div className="signal-research">
      <Section title="Research summary" text={peptide.information} empty={SECTION_EMPTY.summary} testId="peptide-summary" />
      <Section title="Cycling off" text={peptide.cyclingOff} empty={SECTION_EMPTY.cyclingOff} testId="peptide-cycling-off" />
      <Section title="Supporting supplements" text={peptide.supplement} empty={SECTION_EMPTY.supplement} testId="peptide-supplements">
        {peptide.supplement ? (
          <p className="mt-2 text-[13px] leading-[19px] text-ink-3">
            Reading this doesn&apos;t start anything.{" "}
            {preview ? (
              <span className="font-semibold text-signal-ink">Create a supplement routine</span>
            ) : (
              <Link href="/app/supplements" className="font-semibold text-signal-ink">
                Create a supplement routine
              </Link>
            )}{" "}
            if you want reminders.
          </p>
        ) : null}
      </Section>
    </div>
  );
}

function Section({
  title,
  text,
  empty,
  testId,
  children,
}: {
  title: string;
  text: string;
  empty: string;
  testId: string;
  children?: React.ReactNode;
}) {
  return (
    <section data-testid={testId}>
      <h2 className="kk zg">{title}</h2>
      {text ? <p className="zld whitespace-pre-line">{text}</p> : <p className="zfn">{empty}</p>}
      {children}
    </section>
  );
}
