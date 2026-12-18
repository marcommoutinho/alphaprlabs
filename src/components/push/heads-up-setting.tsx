"use client";

import { useState } from "react";
import { savePreferencesAction } from "@/app/(private)/app/me/actions";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
import { useRequestKey, useSheetAction } from "@/components/research/supplies/supplies-shared";
import { HEADS_UP_CHOICES, type HeadsUpMinutes, type PreferencePatch } from "@/lib/preferences/rules";
import { HEADS_UP_OPTION_LABEL, SETTING_HINT, SETTING_LABEL } from "@/lib/reminders/copy";

/** Account-wide lead time. Device permission is managed separately. */
export function HeadsUpSetting({ minutes }: { minutes: HeadsUpMinutes }) {
  const save = useSheetAction(savePreferencesAction);
  const request = useRequestKey();
  const online = useOnline();
  const [shown, setShown] = useState<HeadsUpMinutes | null>(null);
  const current = save.pending && shown !== null ? shown : minutes;

  const pick = (headsUpMinutes: HeadsUpMinutes) => {
    if (!online || save.pending || minutes === headsUpMinutes) return;
    const patch: PreferencePatch = { headsUpMinutes };
    setShown(headsUpMinutes);
    save.run({ requestKey: request.keyFor(patch), patch }, () => {
      request.done();
    });
  };

  return (
    <section aria-label={SETTING_LABEL} data-testid="heads-up">
      <h2 className="kk zg">{SETTING_LABEL}</h2>
      <div className="zq" role="group" aria-label={SETTING_LABEL} aria-busy={save.pending}>
        {HEADS_UP_CHOICES.map((value) => (
          <button
            key={value}
            type="button"
            aria-label={HEADS_UP_OPTION_LABEL[value]}
            aria-pressed={value === current}
            onClick={() => pick(value)}
            disabled={save.pending || !online}
          >
            {value ? value + " minutes" : HEADS_UP_OPTION_LABEL[0]}
          </button>
        ))}
      </div>
      <p className="zld" data-testid="heads-up-hint">
        {SETTING_HINT}
      </p>
      {!online ? <p className="zfn">{OFFLINE_REASON}</p> : null}
      {save.error ? (
        <p className="zer" role="alert">
          {save.error}
        </p>
      ) : null}
    </section>
  );
}
