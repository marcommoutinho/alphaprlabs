"use client";

import { useState } from "react";
import { ChevronRight, Eye, Lock } from "lucide-react";
import { isOnline } from "@/components/alpha/online";
import { Button } from "@/components/alpha/button";
import { Field, TextInput } from "@/components/alpha/field";
import Link from "@/components/alpha/link";
import { Segmented } from "@/components/alpha/segmented";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { useAlphaToast } from "@/components/alpha/toast";
import { SIGNAL_MAIN } from "@/components/business/frame";
import { type InviteActionResult, resendInvitationAction, sendInvitation } from "@/app/(private)/admin/people/actions";
import { ADMIN_CONFIRM_POINTS, ADMIN_CONFIRM_SUBMIT, ADMIN_CONFIRM_TITLE, type InvitationRole, ROLE_LABEL } from "@/lib/invitations/state";
import { INVITE_NOTE, type PeopleRow, type PeopleView, type PersonStatus } from "@/lib/people/view";
import { cn } from "@/lib/utils";

const SEND_UNSURE = "Couldn't confirm the invitation was sent. Check the list before sending it again.";

export function PeopleScreen({ view }: { view: PeopleView }) {
  const [sheet, setSheet] = useState<{ email: string; token: number } | null>(null);
  const [quickEmail, setQuickEmail] = useState("");

  return (
    <main className={SIGNAL_MAIN} data-testid="people">
      <header className="zb">
        <h1 className="zh">People</h1>
      </header>
      <form
        className="bqi"
        onSubmit={(event) => {
          event.preventDefault();
          setSheet({ email: quickEmail, token: Date.now() });
        }}
      >
        <label className="zf">
          <input
            aria-label="Email to invite"
            inputMode="email"
            spellCheck={false}
            autoCapitalize="off"
            id="quick-invite-email"
            type="email"
            autoComplete="off"
            value={quickEmail}
            onChange={(event) => setQuickEmail(event.currentTarget.value)}
            placeholder="name@email.com"
          />
        </label>
        <button type="submit" className="zx" data-testid="quick-invite">
          Invite
        </button>
      </form>
      <PeopleGroup label="Researchers" rows={view.researchers} testId="researchers" />
      <AdminsGroup rows={view.admins} />
      <Sheet open={sheet !== null} onOpenChange={(open) => (open ? undefined : setSheet(null))}>
        <SheetContent title="Invite someone" className="biz" size="auto">
          {sheet ? (
            <div className="px-2 pb-[calc(20px+env(safe-area-inset-bottom))]">
              <InviteForm
                key={sheet.token}
                initialEmail={sheet.email}
                idPrefix="sheet"
                onSent={() => {
                  setSheet(null);
                  setQuickEmail("");
                }}
              />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </main>
  );
}

function StatusText({ status, className }: { status: PersonStatus; className?: string }) {
  const tone = {
    shared: "sh",
    private: "",
    invited: "iv",
    expired: "xp",
    failed: "fl",
    admin: "",
  }[status.tone];
  return (
    <span className={cn("bst", tone, className)} data-testid="person-status" data-tone={status.tone}>
      {status.tone === "shared" ? <Eye className="size-3.5 shrink-0" aria-hidden /> : null}
      {status.tone === "private" ? <Lock className="size-3.5 shrink-0" aria-hidden /> : null}
      <span>{status.text}</span>
    </span>
  );
}

function ResendButton({ row, className }: { row: PeopleRow; className?: string }) {
  const toast = useAlphaToast();
  const [sending, setSending] = useState(false);
  return (
    <Button
      needsConnection
      variant="outline"
      size="sm"
      className={cn("zp", className)}
      saving={sending}
      savingLabel="Sending…"
      data-testid="resend"
      onClick={async () => {
        setSending(true);
        let result: InviteActionResult;
        try {
          result = await resendInvitationAction(row.id);
        } catch {
          result = { toast: SEND_UNSURE, tone: "error" };
        }
        setSending(false);
        if (result.toast) (result.tone === "error" ? toast.error : toast.success)({ message: result.toast });
      }}
    >
      Resend
    </Button>
  );
}

function PeopleGroup({ label, rows, testId }: { label: string; rows: PeopleRow[]; testId: string }) {
  return (
    <section aria-label={`${label} · ${rows.length}`} data-testid={testId}>
      <h2 className="kk zg">
        {label} · {rows.length}
      </h2>
      {rows.length === 0 ? (
        <p className="zld">No researchers yet. Invite one above.</p>
      ) : (
        <>
          <ul className="zl">
            {rows.map((row) => (
              <li key={row.key}>
                <PhoneRow row={row} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Avatar({ row }: { row: PeopleRow }) {
  return row.kind === "invite" ? (
    <span aria-hidden className="bav iv" />
  ) : (
    <span aria-hidden className="bav">
      {row.initials}
    </span>
  );
}

function PhoneRow({ row }: { row: PeopleRow }) {
  const body = (
    <>
      <Avatar row={row} />
      <span className="nm">
        {row.kind === "invite" ? (
          <b style={{ fontSize: 14 }}>
            {row.name ? row.name + " · " : ""}
            {row.email}
          </b>
        ) : (
          <b title={row.email}>
            {row.name}
            {row.you ? " (you)" : ""}
            <span className="sr-only"> {row.email}</span>
          </b>
        )}
        <StatusText status={row.status} />
      </span>
    </>
  );
  if (row.historyHref) {
    return (
      <Link href={row.historyHref} className="zr" data-testid="person-row" data-kind={row.kind}>
        {body}
        <ChevronRight className="ic shrink-0 text-ink-3" aria-hidden />
      </Link>
    );
  }
  return (
    <div className="zr" data-testid="person-row" data-kind={row.kind}>
      {body}
      {row.canResend ? <ResendButton row={row} /> : null}
    </div>
  );
}

function AdminsGroup({ rows }: { rows: PeopleRow[] }) {
  const accounts = rows.filter((row) => row.kind === "account");
  const invites = rows.filter((row) => row.kind === "invite");
  return (
    <section aria-label={`Admins · ${rows.length}`} data-testid="admins">
      <h2 className="kk zg">Admins · {rows.length}</h2>
      <p className="badm">
        {accounts.map((row, i) => (
          <span key={row.key} data-testid="person-row" data-kind="account" title={row.email}>
            {i ? " · " : ""}
            {row.historyHref ? (
              <Link href={row.historyHref} className="text-signal-ink">
                {row.name}
              </Link>
            ) : (
              row.name
            )}
            {row.you ? " (you)" : ""}
            <span className="sr-only">
              {" "}
              {row.email} <StatusText status={row.status} />
            </span>
          </span>
        ))}
      </p>
      {invites.length ? (
        <ul className="zl mt-3">
          {invites.map((row) => (
            <li key={row.key}>
              <PhoneRow row={row} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Name, email, Researcher | Admin, Send invitation; an admin invitation asks for confirmation first (Marco, 2026-09-27). */
function InviteForm({ initialEmail, onSent, idPrefix }: { initialEmail: string; onSent: () => void; idPrefix: string }) {
  const toast = useAlphaToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [role, setRole] = useState<InvitationRole>("researcher");
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    // Offline, a save waits for the connection (the button is disabled; this covers Enter and keyboard submits).
    if (!isOnline()) return;
    setSending(true);
    setError(null);
    let result: InviteActionResult;
    try {
      result = await sendInvitation({ name, email, role });
    } catch {
      result = { toast: SEND_UNSURE, tone: "error" };
    }
    setSending(false);
    setConfirming(false);
    if (result.error) setError(result.error);
    if (result.toast) (result.tone === "error" ? toast.error : toast.success)({ message: result.toast });
    if (result.sent) {
      setName("");
      setEmail("");
      setRole("researcher");
      onSent();
    }
  }

  return (
    <form
      noValidate
      className="mt-3 flex flex-col gap-3"
      data-testid={`invite-form-${idPrefix}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (sending) return;
        if (role === "admin") setConfirming(true);
        else void send();
      }}
    >
      <Field label="Name">
        <TextInput compact value={name} onChange={(event) => setName(event.currentTarget.value)} autoComplete="off" name="name" />
      </Field>
      <Field label="Email" error={error}>
        <TextInput
          compact
          mono
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.currentTarget.value);
            setError(null);
          }}
          autoComplete="off"
          placeholder="name@example.com"
          name="email"
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span id={`${idPrefix}-role`} className="text-[13px] font-semibold text-ink-2">
          Access
        </span>
        <Segmented<InvitationRole>
          aria-labelledby={`${idPrefix}-role`}
          value={role}
          onValueChange={(next) => {
            setRole(next);
            setConfirming(false);
          }}
          options={(["researcher", "admin"] as const).map((value) => ({ value, label: ROLE_LABEL[value] }))}
          size="sm"
        />
      </div>
      {confirming ? (
        <div role="group" aria-label={ADMIN_CONFIRM_TITLE} className="rounded-now bg-low-tint px-4 py-3.5" data-testid="admin-confirm">
          <p className="text-[15px] font-semibold">{ADMIN_CONFIRM_TITLE}</p>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-4 text-[13px] leading-[1.45] text-ink-2">
            {ADMIN_CONFIRM_POINTS.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <Button
              needsConnection
              variant="ink"
              size="md"
              className="flex-1 text-[14px]"
              saving={sending}
              savingLabel="Sending…"
              onClick={() => void send()}
            >
              {ADMIN_CONFIRM_SUBMIT}
            </Button>
            <Button variant="outline" size="md" className="text-[14px]" disabled={sending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button
          needsConnection
          type="submit"
          variant="ink"
          size="md"
          className="text-[15px]"
          saving={sending}
          savingLabel="Sending…"
          data-testid="send-invitation"
        >
          Send invitation
        </Button>
      )}
      <p className="text-[13px] leading-[1.45] text-ink-3">{INVITE_NOTE}</p>
    </form>
  );
}
