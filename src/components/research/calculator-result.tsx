import { Info, TriangleAlert } from "lucide-react";
import { syringeScale } from "@/lib/alpha/syringe-scale";
import { type CalculatorResult, type LineSpacing, type SyringeCapacity } from "@/lib/calculator/calculator";
import { cn } from "@/lib/utils";

/** All errors, in the same order as the input fields. */
export function CalculatorErrors({ errors }: { errors: string[] }) {
  return (
    <div role="alert" className="zc">
      <div className="text-[17px] leading-[22px] font-semibold">Can&apos;t calculate yet</div>
      <ul className="zld">
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The result, as the screen's Now block: the draw in units (never rounded to
 * a line; "≈" only past 6 decimals), the volume and concentration, the draw
 * on the syringe's real lines, and the summary. The flags (over capacity,
 * between lines, unknown lines) follow it as notes.
 */
export function CalculatorResultView({
  result,
  syringe,
  spacing,
}: {
  result: Extract<CalculatorResult, { ok: true }>;
  syringe: SyringeCapacity;
  spacing: LineSpacing;
}) {
  const flagged = result.flags.length > 0;
  const scale = syringeScale({ units: result.units, unitsText: result.display.units, capacity: syringe, lineSpacing: spacing });
  return (
    <>
      <section aria-label="Result" data-testid="calculator-result" className="zc">
        <div className="zq2">
          <strong
            className="reading"
            style={{ "--digits": result.display.units.length } as React.CSSProperties}
            data-testid="calc-units"
            data-flagged={flagged || undefined}
          >
            {result.display.units}
          </strong>
          <p>
            <b>units</b>
            <span data-testid="calc-volume">{result.display.volume}</span> mL ·{" "}
            <span data-testid="calc-concentration">{result.display.concentration}</span> mg/mL
          </p>
        </div>
        {scale ? (
          <div data-slot="syringe-ruler" role="img" aria-label={scale.unitsText + " units on a " + syringe + "-unit syringe"}>
            <div className={cn("zbr", scale.overCapacity && "ov")} style={{ "--p": scale.fillPercent / 100 } as React.CSSProperties}>
              {scale.ticks.map((tick) => (
                <span key={tick.units} style={{ left: tick.percent + "%" }} data-tick={tick.kind} />
              ))}
              <i />
            </div>
            <div className="zax">
              <span>0</span>
              <span>{syringe}-unit syringe</span>
              <span>{syringe}</span>
            </div>
          </div>
        ) : null}
        <p className="zfn">{result.summary}</p>
      </section>
      {result.flags.map((flag) => {
        const over = flag.kind === "over-capacity";
        const Icon = over ? TriangleAlert : Info;
        return (
          <div
            key={flag.kind}
            role="alert"
            data-flag={flag.kind}
            className={cn(
              "mt-3 flex items-start gap-2 rounded-[14px] px-3.5 py-2.5 text-[14px] leading-5",
              over ? "bg-missed-tint text-missed" : "border border-line bg-surface text-ink-2",
            )}
          >
            <Icon className="mt-0.5 size-[15px] shrink-0" aria-hidden />
            <span>
              <b className="font-semibold">Flagged · </b>
              {flag.message}
            </span>
          </div>
        );
      })}
    </>
  );
}
