"use client";

import { Moon } from "lucide-react";
import { Action, Notice, Tag, TextAction } from "@/components/ScreenKit";
import { DayStrip } from "@/components/account/DayStrip";
import { useCallback, useEffect, useId, useState } from "react";
import {
  WEEK,
  loadScheduleSettings,
  savedLine,
  saveScheduleSettings,
  slotChoices,
  slotNote,
  wallClock,
  type LoadResult,
  type SaveResult,
  type ScheduleForm,
} from "@/lib/preferences/schedule-settings";
import { DEFAULT_SCHEDULE, type Slot } from "@/lib/preferences/schedule";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { deviceTimezone } from "@/lib/timezone";
import {
  PageHeader,
  SwitchRow,
  compactFieldClass,
  fieldLabelClass,
} from "@/components/ScreenKitForms";
import { TelegramTimes } from "@/components/notifications/TelegramTimes";

/**
 * Message times, drawn as account-schedule-v3.html: the day as one strip, then a card for Morning and one for Evening
 * (a time and the seven days under it), Quiet hours with From and Until, and Save. The strip is drawn from the same
 * values as the fields. On a laptop the day and the quiet hours are on the left, the two reads and Save on the right.
 * Each control is the one that was here before, so what is saved and where it is kept do not change.
 */

const control = `${compactFieldClass} disabled:cursor-not-allowed disabled:opacity-50`;
const card = "terminal-panel rounded-panel p-4";
const cardTitle = "text-body font-[650] text-ink";
const muted = "text-sub text-ink-3";

/**
 * One column on a phone, in the order it is read. On a laptop two: the day, quiet hours and the zone line on the left,
 * the reads and Save on the right. The rows overlap so that each column closes up on its own.
 */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)] gap-[12px] xl:grid-cols-2 xl:items-start xl:gap-x-[16px]";
const PLACE = {
  day: "xl:col-start-1 xl:row-start-1",
  reads: "xl:col-start-2 xl:row-start-1 xl:row-span-2",
  quiet: "xl:col-start-1 xl:row-start-2 xl:row-span-2",
  save: "xl:col-start-2 xl:row-start-3",
  foot: "xl:col-start-1 xl:row-start-4",
} as const;

const SLOT_LABELS: Record<Slot, string> = {
  morning: "Morning",
  evening: "Evening",
};
const DAYS_KEY: Record<Slot, "morningDays" | "days"> = {
  morning: "morningDays",
  evening: "days",
};

/** "Australia/Sydney" reads "Sydney". */
const placeOf = (zone: string) =>
  (zone.split("/").pop() ?? zone).replaceAll("_", " ");

function SlotCard({
  slot,
  form,
  change,
  notSendingYet,
}: {
  slot: Slot;
  form: ScheduleForm;
  change: (patch: Partial<ScheduleForm>) => void;
  notSendingYet: boolean;
}) {
  const titleId = useId();
  const key = DAYS_KEY[slot];
  const note = slotNote(form, slot);
  // Off, a read has no days on it. The ones chosen are kept, and come back with a time.
  const off = !form[slot];
  return (
    <section className={`${card} space-y-[12px]`}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className={cardTitle}>
          {SLOT_LABELS[slot]}
        </h2>
        {notSendingYet ? <Tag kind="caution">Not sending yet</Tag> : null}
      </div>
      <div>
        <select
          id={`slot-${slot}`}
          aria-labelledby={titleId}
          className={control}
          value={form[slot] ?? ""}
          onChange={(event) => change({ [slot]: event.target.value || null })}
        >
          <option value="">Off</option>
          {slotChoices(slot, form[slot]).map((time) => (
            <option key={time} value={time}>
              {wallClock(time)}
            </option>
          ))}
        </select>
        {note ? <p className={`mt-[4px] ${muted}`}>{note}</p> : null}
      </div>
      <fieldset>
        <legend className="sr-only">{`${SLOT_LABELS[slot]} days`}</legend>
        {/* Seven across from 375px wide, four on a smaller phone, so a day is never under 44px to tap. The 6px between two
            days is part of both buttons, which is what makes seven fit. */}
        <div data-days className="-mx-[3px] grid grid-cols-4 gap-y-[8px] min-[375px]:grid-cols-7">
          {WEEK.map((day) => {
            const on = !off && form[key].includes(day.id);
            return (
              <button
                key={day.id}
                type="button"
                aria-pressed={on}
                aria-label={day.long}
                disabled={off}
                onClick={() =>
                  change({
                    [key]: on
                      ? form[key].filter((id) => id !== day.id)
                      : [...form[key], day.id].sort(),
                  })
                }
                className="grid min-h-[44px] min-w-0 px-[3px] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span
                  className={`grid place-items-center whitespace-nowrap rounded-full border text-sub ${
                    on
                      ? "border-transparent bg-blue-tint font-semibold text-blue-info"
                      : "border-line-strong bg-panel text-ink-2"
                  }`}
                >
                  <span className="min-[375px]:hidden">{day.short}</span>
                  <span className="max-[374px]:hidden">{day.short[0]}</span>
                </span>
              </button>
            );
          })}
        </div>
        {!off && form[key].length === 0 ? (
          <p className={`mt-[4px] ${muted}`}>
            No days picked, so nothing is scheduled.
          </p>
        ) : null}
      </fieldset>
    </section>
  );
}

/** What a failed save says. It says the choices are on this device only when this device did keep them. */
function failedLines(saved: SaveResult, quietOnly: boolean): string[] {
  if (quietOnly) return ["Could not save quiet hours, please try again."];
  if (!saved.failed) return [savedLine(saved)];
  return [
    saved.deviceOk
      ? "Your choices are kept on this device."
      : "This browser would not keep your choices either.",
    "Try again.",
  ];
}

/** Grey outlines in the shape of what comes: the day, the two reads, quiet hours and Save. */
function ScheduleOutline() {
  const bar = "rounded-control bg-well";
  return (
    <>
      <p className="sr-only">Loading your schedule...</p>
      <div aria-hidden data-schedule-outline className={COLUMNS}>
        <div className={`${card} ${PLACE.day} grid gap-[12px]`}>
          <span className={`${bar} h-[20px] w-[30%]`} />
          <span className={`${bar} h-[44px]`} />
          <span className={`${bar} h-[8px]`} />
          <span className={`${bar} h-[12px]`} />
        </div>
        <div className={`${PLACE.reads} grid gap-[12px]`}>
          {[1, 2].map((read) => (
            <div key={read} className={`${card} grid gap-[12px]`}>
              <span className={`${bar} h-[20px] w-[30%]`} />
              <span className={`${bar} h-[44px]`} />
              <span className={`${bar} h-[44px]`} />
            </div>
          ))}
        </div>
        <div className={`${card} ${PLACE.quiet} grid gap-[12px]`}>
          <span className={`${bar} h-[44px]`} />
          <span className={`${bar} h-[44px]`} />
        </div>
        <span className={`${bar} ${PLACE.save} h-[44px]`} />
      </div>
    </>
  );
}

/** With no account nothing can be kept, so the page shows the times Lyra starts with, whatever this device holds. */
const STARTING: ScheduleForm = {
  morning: DEFAULT_SCHEDULE.morning,
  evening: DEFAULT_SCHEDULE.evening,
  morningDays: DEFAULT_SCHEDULE.morningDays,
  days: DEFAULT_SCHEDULE.days,
  quietHoursEnabled: true,
  quietStart: DEFAULT_SCHEDULE.quietStart,
  quietEnd: DEFAULT_SCHEDULE.quietEnd,
};

export function SchedulePicker() {
  const accounts = isSupabaseConfigured();
  const [loaded, setLoaded] = useState<LoadResult | null>(null);
  const [form, setForm] = useState<ScheduleForm | null>(null);
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [whySaturday, setWhySaturday] = useState(false);

  const load = useCallback(async () => {
    setLoaded(null);
    const result = await loadScheduleSettings(accounts);
    setLoaded(result);
    setForm(
      result.status === "ready"
        ? result.signedOut
          ? STARTING
          : result.form
        : null,
    );
  }, [accounts]);

  useEffect(() => {
    void load();
  }, [load]);

  // A "Saved" line belongs to what was saved: any change takes it away.
  const change = (patch: Partial<ScheduleForm>) => {
    setSaved(null);
    setForm((current) => (current ? { ...current, ...patch } : current));
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setSaved(await saveScheduleSettings(form, accounts, fetch, Boolean(fixed)));
    setSaving(false);
  };

  const fixed = loaded?.status === "ready" && loaded.briefingsOnly;
  const zone = fixed
    ? "Australia/Sydney"
    : (typeof window !== "undefined" && deviceTimezone()) ||
      DEFAULT_SCHEDULE.timezone;
  const failed = Boolean(saved && (saved.failed || saved.deviceOk === false));

  return (
    <div
      className={`mx-auto max-w-xl space-y-[12px] ${fixed ? "" : "xl:max-w-[960px]"}`}
    >
      <PageHeader
        backHref="/account"
        title="Message times"
        sub={
          accounts
            ? undefined
            : "Solo does not send messages. You can save these preferences on this device."
        }
      />

      {loaded === null && <ScheduleOutline />}

      {loaded?.status === "unavailable" && (
        <section
          aria-label="Schedule: data unavailable"
          className="space-y-[12px]"
        >
          <Notice
            kind="trouble"
            headline="Schedule: data unavailable"
            lines={[
              "Lyra could not read what you have saved, so nothing is shown and nothing will be overwritten.",
            ]}
          />
          <Action quiet wide onClick={() => void load()}>
            Try again
          </Action>
        </section>
      )}

      {loaded?.status === "ready" && form && loaded.signedOut && (
        <div data-testid="schedule-signed-out" className="space-y-[8px]">
          <Notice
            headline="Sign in to choose your times"
            lines={["These are the times Lyra starts with."]}
          />
          <Action wide href="/auth/login">
            Sign in
          </Action>
        </div>
      )}

      {loaded?.status === "ready" && form && (
        // Signed out on an account deployment, every control below is switched off: there is nowhere to keep it. The
        // quiet hours and Save are left out too, as neither would do anything.
        <fieldset
          disabled={loaded.signedOut}
          className="m-0 min-w-0 border-0 p-0"
        >
          <div className={fixed ? "space-y-[12px]" : COLUMNS}>
            {fixed ? (
              <TelegramTimes />
            ) : (
              <>
                <div className={`min-w-0 ${PLACE.day}`}>
                  <DayStrip form={form} faded={loaded.signedOut} />
                </div>
                <div className={`grid min-w-0 gap-[12px] ${PLACE.reads}`}>
                  <SlotCard
                    slot="morning"
                    form={form}
                    change={change}
                    notSendingYet={accounts && !loaded.signedOut}
                  />
                  <SlotCard
                    slot="evening"
                    form={form}
                    change={change}
                    notSendingYet={accounts && !loaded.signedOut}
                  />
                </div>
              </>
            )}

            {loaded.signedOut ? null : (
              <>
                <section
                  aria-label="Quiet hours"
                  className={`terminal-panel min-w-0 rounded-panel px-4 ${PLACE.quiet}`}
                >
                  <ul>
                    <SwitchRow
                      icon={Moon}
                      name="Quiet hours"
                      second={
                        !form.quietHoursEnabled
                          ? "Off"
                          : fixed
                            ? "Briefings are skipped in these hours"
                            : `Alerts wait until ${wallClock(form.quietEnd)}`
                      }
                      checked={form.quietHoursEnabled}
                      onChange={(on) => change({ quietHoursEnabled: on })}
                    />
                  </ul>
                  {form.quietHoursEnabled ? (
                    <div data-stack className="grid grid-cols-2 gap-[12px] pb-[16px] pt-[4px]">
                      {(
                        [
                          ["quietStart", "From"],
                          ["quietEnd", "Until"],
                        ] as const
                      ).map(([key, label]) => (
                        <div key={key} className="min-w-0">
                          <label htmlFor={key} className={fieldLabelClass}>
                            {label}
                          </label>
                          <input
                            id={key}
                            type="time"
                            className={control}
                            value={form[key]}
                            onChange={(event) =>
                              event.target.value &&
                              change({ [key]: event.target.value })
                            }
                          />
                        </div>
                      ))}
                      {/* Someone could expect silence: the scheduled reads are not held (briefings-only skips them instead). */}
                      {fixed || !accounts ? null : (
                        <p className="col-span-full text-xs text-ink-3">
                          Scheduled summaries still arrive in these hours.
                        </p>
                      )}
                    </div>
                  ) : null}
                </section>

                <div className={`grid min-w-0 gap-[12px] ${PLACE.save}`}>
                  {/* Where a save goes. Once one has worked, the line under Save says so, and this would repeat it. */}
                  {saved && !failed ? null : (
                    <div className="space-y-[4px]">
                      {loaded.storedZone && loaded.storedZone !== zone ? (
                        <p
                          className={muted}
                        >{`Saving moves your times from ${loaded.storedZone.replaceAll("_", " ")}.`}</p>
                      ) : null}
                      <p className={muted}>
                        {fixed
                          ? "Quiet hours are kept with your account."
                          : loaded.timesFrom === "account" &&
                              loaded.quietFrom === "account"
                            ? "Kept with your account."
                            : loaded.quietFrom === "account"
                              ? "Quiet hours are kept with your account. Times and days are on this device only."
                              : "Saved on this device only."}
                      </p>
                    </div>
                  )}

                  {/* Beside the button that failed, where the reader is looking. */}
                  {failed && saved ? (
                    <Notice
                      kind="trouble"
                      headline={
                        fixed
                          ? "Quiet hours not saved"
                          : saved.failed
                            ? "Not saved to your account"
                            : "Not saved"
                      }
                      lines={failedLines(saved, Boolean(fixed))}
                    />
                  ) : null}

                  <Action wide onClick={() => void save()} disabled={saving}>
                    {saving ? "Saving..." : failed ? "Try again" : "Save"}
                  </Action>
                  <p role="status" className="text-sub text-positive">
                    {saved && !failed
                      ? fixed
                        ? "Quiet hours saved."
                        : savedLine(saved)
                      : ""}
                  </p>
                </div>

                <div className={`min-w-0 space-y-[4px] ${PLACE.foot}`}>
                  <p
                    className="text-xs leading-relaxed text-ink-3"
                    data-testid="schedule-zone"
                  >
                    {`${placeOf(zone)} time.`}
                    {accounts ? " Urgent safety messages always arrive." : ""}
                    {fixed ? null : (
                      <>
                        {" "}
                        <TextAction
                          label="Why Saturday?"
                          onClick={() => setWhySaturday((open) => !open)}
                        />
                      </>
                    )}
                  </p>
                  {whySaturday && !fixed ? (
                    <p className={muted}>
                      Saturday is on by default because Saturday morning in
                      Sydney is when Friday&apos;s US session is reported.
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </fieldset>
      )}
    </div>
  );
}
