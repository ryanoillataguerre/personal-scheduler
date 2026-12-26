"use client";

import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { dayKey, dur, rangesOn, shortDate, weekdayOf } from "@/lib/format";
import { addDays } from "@/lib/parse";
import { fitText } from "@/lib/wording";
import type { DayTypeId, Hours, State } from "@/types/api";

/** What a date is set to: a kind of day, one-off hours, or neither. */
const setTo = (hours: Hours, date: string): DayTypeId | "own" | "" =>
  date in hours.overrides ? "own" : (hours.days?.[date] ?? "");

/** Set a date's kind of day. Edits on the Hours page that are not saved yet follow it. */
function useSetDay() {
  const { act } = useAppState();
  const { hoursDraft, setHoursDraft } = useUi();
  return async (date: string, value: string) => {
    const type = (value || null) as DayTypeId | null;
    const ok = await act(() => api.hours.setDay(date, type));
    if (ok && hoursDraft) {
      const overrides = { ...hoursDraft.overrides };
      const days = { ...hoursDraft.days };
      delete overrides[date];
      delete days[date];
      if (type) days[date] = type;
      setHoursDraft({ ...hoursDraft, overrides, days });
    }
  };
}

/** A date's kind of day, above its column in the week. */
export function DayTypeSelect({ state: S, date }: { state: State; date: string }) {
  const set = useSetDay();
  const value = setTo(S.hours, date);
  return (
    <select
      value={value}
      aria-label={`Kind of day, ${shortDate(date)}`}
      onChange={(e) => void set(date, e.target.value)}
    >
      <option value="">Usual</option>
      {S.hours.types?.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
      {value === "own" && (
        <option value="own" disabled>
          One-off
        </option>
      )}
    </select>
  );
}

/** Work hours on a date: what is not reserved for something by name. */
const workMin = (hours: Hours, date: string) =>
  rangesOn(hours, date)
    .filter((r) => !r.strict)
    .reduce((sum, r) => sum + r.b - r.a, 0);

/** This week and the next, one tap for each day. */
export function DayTypes({ state: S }: { state: State }) {
  const set = useSetDay();
  const today = dayKey(S.now, S.settings.zone);
  const monday = addDays(today, 1 - weekdayOf(today));
  const choices = [
    { id: "", name: "Usual" },
    ...(S.hours.types ?? []).map(({ id, name }) => ({ id: id as string, name })),
  ];
  return (
    <>
      {[0, 7].map((offset) => {
        const week = Array.from({ length: 7 }, (_, i) => addDays(monday, offset + i));
        const fit = S.plan.weeks?.find((w) => w.start === week[0]);
        const says = fit && fitText(fit);
        const total = week.reduce((sum, d) => sum + workMin(S.hours, d), 0);
        return (
          <section key={offset}>
            <h2>{offset ? "Next week" : "This week"}</h2>
            <div className="card">
              {week
                .filter((d) => d >= today)
                .map((date) => {
                  const value = setTo(S.hours, date);
                  return (
                    <div
                      key={date}
                      className="daytype"
                      role="radiogroup"
                      aria-label={shortDate(date)}
                    >
                      <span>{shortDate(date)}</span>
                      <div>
                        {choices.map((c) => (
                          <label key={c.id} className="pick k">
                            <input
                              type="radio"
                              name={`day-${date}`}
                              checked={value === c.id}
                              onChange={() => void set(date, c.id)}
                            />
                            <span>{c.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              <p className={`small daysum ${says?.over ? "warn" : "muted"}`}>
                {says
                  ? `${offset ? "In all" : "From now"}: ${says.text}`
                  : `${dur(total)} of work hours.`}
              </p>
            </div>
          </section>
        );
      })}
    </>
  );
}
