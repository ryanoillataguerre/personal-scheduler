"use client";

import { useState } from "react";
import { DayEditor } from "@/components/hours/DayEditor";
import { DayTypes } from "@/components/hours/DayTypes";
import { WeekChart } from "@/components/hours/WeekChart";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { DAYS, dayKey, fullDate, weekdayOf } from "@/lib/format";
import { blockNames } from "@/lib/wording";
import type { Hours } from "@/types/api";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

/**
 * The Hours page. Everything here edits a draft: the week chart draws from the
 * draft, and nothing is sent to the server until Save.
 */
export default function HoursPage() {
  const { state: S, act, toast } = useAppState();
  const { hoursDraft, setHoursDraft } = useUi();
  const [overrideDate, setOverrideDate] = useState("");

  if (!S) return <Unreachable />;

  const h = hoursDraft ?? S.hours;
  const dirty =
    hoursDraft !== null && JSON.stringify(hoursDraft) !== JSON.stringify(S.hours);

  /** Apply an edit to a copy of the hours and keep it as the draft. */
  const edit = (change: (draft: Hours) => void) => {
    const draft = clone(h);
    change(draft);
    setHoursDraft(draft);
  };

  const changeDay = () => {
    if (!overrideDate) return toast("Pick a date first.");
    // A one-off day starts as a copy of that weekday's usual hours.
    edit((draft) => {
      draft.overrides[overrideDate] ??= clone(
        draft.weekly[String(weekdayOf(overrideDate))] ?? []
      );
    });
  };

  const save = async () => {
    const ok = await act(() => api.hours.save(h), "Hours saved and plan updated");
    if (ok) setHoursDraft(null);
  };

  return (
    <>
      <h1>Hours</h1>
      <p className="sub">
        When work may be planned. Give a block of hours a name, like focus,
        home or review, and each task or habit can then be limited to the
        blocks you pick for it. A named block can also be kept only for the
        work that picks it.
      </p>
      <datalist id="names-h">
        {blockNames(S.hours).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <DayTypes state={S} />
      <h2>Usual week</h2>
      <WeekChart hours={h} now={S.now} zone={S.settings.zone} />
      {[1, 2, 3, 4, 5, 6, 7].map((d) => (
        <DayEditor
          key={d}
          title={DAYS[d]}
          ranges={h.weekly[String(d)] ?? []}
          onChange={(ranges) =>
            edit((draft) => {
              draft.weekly[String(d)] = ranges;
            })
          }
        />
      ))}
      <p>
        <button
          className="link"
          type="button"
          onClick={() =>
            edit((draft) => {
              for (let d = 2; d <= 5; d++) {
                draft.weekly[String(d)] = clone(draft.weekly["1"] ?? []);
              }
            })
          }
        >
          Copy Monday to Tuesday through Friday
        </button>
      </p>
      <h2>Kinds of day</h2>
      <p className="muted small">
        What Short, Long and Off mean when you pick them for a day.
      </p>
      {(h.types ?? []).map((t, i) => (
        <DayEditor
          key={t.id}
          title={t.name}
          ranges={t.ranges}
          onChange={(ranges) =>
            edit((draft) => {
              draft.types![i].ranges = ranges;
            })
          }
        />
      ))}
      <h2>One-off days</h2>
      <p className="muted small">
        Different hours for a single date. They replace that day&apos;s usual
        hours.
      </p>
      {Object.keys(h.overrides)
        .sort()
        .map((date) => (
          <DayEditor
            key={date}
            title={fullDate(date)}
            ranges={h.overrides[date]}
            onChange={(ranges) =>
              edit((draft) => {
                draft.overrides[date] = ranges;
              })
            }
            extra={
              <button
                className="link"
                type="button"
                style={{ marginLeft: ".75rem" }}
                onClick={() =>
                  edit((draft) => {
                    delete draft.overrides[date];
                  })
                }
              >
                Use usual
              </button>
            }
          />
        ))}
      <div className="range" style={{ gridTemplateColumns: "1fr auto" }}>
        <input
          type="date"
          id="o-date"
          min={dayKey(S.now, S.settings.zone)}
          aria-label="Date"
          value={overrideDate}
          onChange={(e) => setOverrideDate(e.target.value)}
        />
        <button className="btn ghost" type="button" onClick={changeDay}>
          Change this day
        </button>
      </div>
      {dirty && (
        <div className="savebar">
          <button className="btn" type="button" onClick={save}>
            Save hours
          </button>
        </div>
      )}
    </>
  );
}
