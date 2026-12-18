import { Eye, Lock, Check } from "lucide-react";
import { BackBar } from "@/components/alpha/back-bar";
import { SIGNAL_MAIN } from "@/components/business/frame";
import { deniedHistory, PEOPLE_PATH, type RecentRow, type ResearcherHistory } from "@/lib/people/view";
import { cn } from "@/lib/utils";

/**
 * A12 Researcher history, read-only: the pinned band says whose permission
 * this is; the researcher's own numbers (adherence this cycle, feeling,
 * weight in the viewing admin's unit, effect days) and their recent doses
 * and check-ins, with every action removed.
 */
export function ResearcherHistoryScreen({ history }: { history: ResearcherHistory }) {
  const { now } = history;
  return (
    <main className={SIGNAL_MAIN} data-testid="researcher-history">
      <BackBar href={PEOPLE_PATH} label="People" />
      <div className="bban" role="note" data-testid="history-banner">
        <Eye className="ic shrink-0" aria-hidden />
        {history.banner}
      </div>
      <header className="pt-4">
        <h1 className="zh">{history.name}</h1>
        <div className="mt-1.5 text-[13px] text-ink-2" data-testid="history-sub">
          {history.sub}
        </div>
      </header>
      <section className="zc mt-4" aria-label={now.label} data-testid="history-now">
        <div className="kk">
          <span>{now.label}</span>
          {now.count && <span>{now.count}</span>}
        </div>
        <p className="bbig lf">
          <strong style={{ fontSize: 64 }} data-testid="history-adherence">
            {now.percent}
          </strong>
          {now.percent !== "—" && <small>%</small>}
        </p>
        <div className="zk3">
          <Reading term="Feeling" value={now.feeling ?? "—"} unit={now.feeling ? "/ 5" : ""} />
          <Reading term="Weight" value={now.weight?.value ?? "—"} unit={now.weight?.unit ?? ""} testId="history-weight" />
          <Reading term="Effects" value={String(now.effectDays)} unit={now.effectDays === 1 ? "day" : "days"} />
        </div>
      </section>
      <div className="bh">
        <h2>Recent</h2>
      </div>
      {history.recent.length === 0 ? (
        <p className="zld">No doses or check-ins recorded yet.</p>
      ) : (
        <ul className="zl" data-testid="history-recent">
          {history.recent.map((row) => (
            <RecentItem key={row.key} row={row} />
          ))}
        </ul>
      )}
    </main>
  );
}

function Reading({ term, value, unit, testId }: { term: string; value: string; unit: string; testId?: string }) {
  return (
    <div>
      <small>{term}</small>
      <b data-testid={testId}>
        {value} {unit && <i>{unit}</i>}
      </b>
    </div>
  );
}

function RecentItem({ row }: { row: RecentRow }) {
  return (
    <li className="zr" data-testid="recent-row" data-kind={row.kind}>
      <i className={cn("bgl", row.kind === "check-in" ? "c" : row.kind === "done" ? "d" : row.kind === "skipped" ? "k" : "o")} aria-hidden>
        {row.kind === "check-in" ? row.feeling : row.kind === "done" ? <Check className="size-4" /> : null}
      </i>
      <span className="nm">
        <b>
          {row.title}
          {row.flag && <span className={row.kind === "missed" ? "text-missed" : "text-ink-3"}> {row.flag}</span>}
        </b>
        <small>{row.sub}</small>
      </span>
    </li>
  );
}

/** A12 without a share now: the name, the email and that only they can share. Nothing else about them. */
export function HistoryDenied({ name, email }: { name: string; email: string }) {
  return (
    <main className={SIGNAL_MAIN} data-testid="history-denied">
      <BackBar href={PEOPLE_PATH} label="People" />
      <div>
        <header className="pt-3">
          <h1 className="zh">{name}</h1>
          <div className="mt-1.5 text-[13px] text-ink-2">{email}</div>
        </header>
        <section className="zc mt-5">
          <span aria-hidden className="bav">
            <Lock className="size-5" />
          </span>
          <h2 className="mt-4 text-[20px] font-normal tracking-[-0.02em]">History is private</h2>
          <p className="zld" data-testid="denied-text">
            {deniedHistory(name)}
          </p>
        </section>
      </div>
    </main>
  );
}
