"use client";

import { Info } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { isOnline } from "@/components/alpha/online";
import { useAlphaToast } from "@/components/alpha/toast";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { cn } from "@/lib/utils";

/** Shared Signal layout for sign-in and onboarding. */
export function AuthFrame({ step, children, className }: { step?: 1 | 2 | 3; children: React.ReactNode; className?: string }) {
  return (
    <main className="signal-auth">
      <div className={cn("flex w-full flex-1 flex-col", className)}>
        {step ? <AuthSteps step={step} /> : null}
        {children}
      </div>
    </main>
  );
}

/** R14–R16's three-step progress: 4 px bars, done and current in `ink`. */
export function AuthSteps({ step }: { step: 1 | 2 | 3 }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={3}
      aria-valuenow={step}
      aria-label={`Step ${step} of 3`}
      className="zdots"
      data-testid="auth-steps"
    >
      {[1, 2, 3].map((n) => (
        <i key={n} className={n <= step ? "on" : undefined} />
      ))}
    </div>
  );
}

/** The 56 px logo, a mono kicker, the title and the lead. */
export function AuthHeading({
  logo = false,
  kicker,
  title,
  lead,
  className,
}: {
  logo?: boolean;
  kicker?: React.ReactNode;
  title: React.ReactNode;
  lead?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("auth-heading", logo && "zen", className)}>
      {logo && <b className="zmk" role="img" aria-label="Alpha PR Labs">APR</b>}
      {kicker && <div className="mb-2 text-[11px] font-semibold tracking-widest text-signal-ink uppercase">{kicker}</div>}
      <h1 className="zh">{title}</h1>
      {lead && <div className="zld">{lead}</div>}
    </div>
  );
}

/** The bottom action area: pinned to the foot of the phone screen, after the content on a laptop. */
export function AuthActions({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("auth-actions pt-5", className)}>
      {children}
    </div>
  );
}

/** A form-level error (role="alert"), 13/500 `missed` with the info icon. */
export function FormError({ children, className }: { children?: React.ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <p role="alert" data-testid="form-error" className={cn("flex items-start gap-1.5 text-[13px] leading-[18px] font-medium text-missed", className)}>
      <Info className="mt-px size-[15px] shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** A notice above a form ("Your session expired…"), on `signal-tint`. */
export function AuthNotice({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p role="status" className={cn("mx-4 mt-5 rounded-[14px] bg-signal-tint px-4 py-3 text-[14px] leading-[20px] text-signal-ink laptop:mx-0", className)}>
      {children}
    </p>
  );
}

type SubmitResult = { error?: string; toast?: string; tone?: "error" | "success" | "info"; redirectTo?: string } | undefined | void;

/**
 * Calls an auth server action without resetting the form: an inline error,
 * or a v3 toast; a redirect or `redirectTo` navigates (still pending until
 * the page arrives); a failed request shows the save-failure toast and keeps
 * what was typed. Offline nothing is sent (the submit buttons wait for the
 * connection, with the reason).
 */
export function useAuthSubmit<Input, Result extends SubmitResult>(action: (input: Input) => Promise<Result>) {
  const toast = useAlphaToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | undefined>();

  function submit(input: Input, onResult?: (result: Result) => void) {
    if (!isOnline()) return; // offline: the button says so (needsConnection); nothing is sent
    startTransition(async () => {
      let result: Result;
      try {
        result = await action(input);
      } catch (caught) {
        unstable_rethrow(caught);
        toast.error({ message: SAVE_FAILED_MESSAGE });
        return;
      }
      setError(result?.error);
      if (result?.toast) (result.tone && result.tone !== "error" ? toast.success : toast.error)({ message: result.toast });
      onResult?.(result);
      if (result?.redirectTo) router.push(result.redirectTo);
    });
  }

  return { pending, error, setError, submit };
}
