"use client";

import { useState, FormEvent } from "react";
import { BlockPicker } from "@/components/ui/BlockPicker";
import { PriorityPicker } from "@/components/ui/PriorityPicker";
import { TagPicker, useTagPicker } from "@/components/ui/TagPicker";
import { TimeSelect } from "@/components/ui/TimeSelect";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { DAY_SHORT, hhmm, toMinutes } from "@/lib/format";
import { allTags, blockNames } from "@/lib/wording";
import type { Habit, HabitInput, HabitKind, State } from "@/types/api";

const KINDS: [HabitKind, string][] = [
  ["daily", "Every day"],
  ["days", "Days a week"],
  ["hours", "Hours a week"],
];

/**
 * The form for a new habit or an existing one. Like the task sheet, its
 * fields are filled in once when it opens and are its own from then on.
 */
export function HabitSheet({ habit, state: S }: { habit: Habit | null; state: State }) {
  const { act } = useAppState();
  const { closeSheet, tagFilter } = useUi();
  const isNew = !habit;

  const [title, setTitle] = useState(habit?.title ?? "");
  const [kind, setKind] = useState<HabitKind>(habit?.kind ?? "daily");
  const [priority, setPriority] = useState(habit?.priority ?? 2);
  const [daysPerWeek, setDaysPerWeek] = useState(String(habit?.daysPerWeek ?? 3));
  const [sessionMin, setSessionMin] = useState(String(habit?.sessionMin ?? 30));
  const [weeklyHours, setWeeklyHours] = useState(
    String((habit?.weeklyMin ?? 300) / 60)
  );
  const [minChunkMin, setMinChunkMin] = useState(String(habit?.minChunkMin ?? 30));
  const [maxPerDayMin, setMaxPerDayMin] = useState(
    habit?.maxPerDayMin == null ? "" : String(habit.maxPerDayMin)
  );
  const [days, setDays] = useState(habit?.days ?? []);
  const [timeFrom, setTimeFrom] = useState(habit?.timeFrom ?? "");
  const [timeTo, setTimeTo] = useState(habit?.timeTo ?? "");
  const [blocks, setBlocks] = useState(habit?.blocks ?? []);
  const tags = useTagPicker(
    allTags(S),
    habit?.tags ?? (tagFilter ? [tagFilter] : [])
  );
  const [notes, setNotes] = useState(habit?.notes ?? "");
  const [busy, setBusy] = useState(false);

  // A set time replaces named blocks, so the block picker steps aside.
  const timed = Boolean(timeFrom && timeTo);

  // The two times go together: choosing a start fills in an end, and clearing
  // either one clears both.
  const changeFrom = (value: string) => {
    setTimeFrom(value);
    if (!value) {
      setTimeTo("");
    } else if (!timeTo || timeTo <= value) {
      const sitting = Number(kind === "hours" ? minChunkMin : sessionMin) || 60;
      const length = Math.max(15, Math.ceil(sitting / 15) * 15);
      setTimeTo(hhmm(Math.min(1439, toMinutes(value) + length)));
    }
  };
  const changeTo = (value: string) => {
    setTimeTo(value);
    if (!value) setTimeFrom("");
  };

  const toggleDay = (d: number) =>
    setDays((list) =>
      list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort()
    );

  /** Run a change and close the sheet if it worked. */
  const submit = async (change: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await change();
    setBusy(false);
    if (ok) closeSheet();
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const max = maxPerDayMin.trim();
    const body: HabitInput = {
      title,
      kind,
      priority,
      sessionMin: Number(sessionMin),
      daysPerWeek: Number(daysPerWeek),
      weeklyMin: Math.round((Number(weeklyHours) * 60) / 5) * 5,
      minChunkMin: Number(minChunkMin),
      maxPerDayMin: max === "" ? null : Number(max),
      blocks,
      tags: tags.add(), // text still in the "New tag" field is taken as a tag
      notes,
      days,
      timeFrom: timeFrom || null,
      timeTo: timeTo || null,
    };
    void submit(() =>
      habit
        ? act(() => api.habits.update(habit.id, body), "Saved")
        : act(() => api.habits.create(body), "Added and planned")
    );
  };

  return (
    <form onSubmit={save}>
      <h2>{isNew ? "New habit" : "Edit habit"}</h2>
      <label htmlFor="h-title">What you want to keep doing</label>
      <input
        id="h-title"
        name="title"
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={200}
        required
        autoComplete="off"
        // A new one starts with the cursor in its name. An existing one opens
        // without it, so the keyboard stays down until you tap a field.
        data-autofocus={isNew ? '' : undefined}
      />
      <span className="label" id="l-kind">
        Repeats
      </span>
      {isNew ? (
        <div className="picks three" role="radiogroup" aria-labelledby="l-kind">
          {KINDS.map(([k, label]) => (
            <label key={k} className="pick k">
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => setKind(k)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      ) : (
        <p className="hint" style={{ margin: 0 }}>
          {`${KINDS.find(([k]) => k === kind)![1]}. To change this, delete the habit and add a new one.`}
        </p>
      )}
      {kind !== "hours" && (
        <div className="row">
          {kind === "days" && (
            <div>
              <label htmlFor="h-days">Days a week</label>
              <input
                id="h-days"
                name="daysPerWeek"
                type="number"
                inputMode="numeric"
                min={1}
                max={7}
                value={daysPerWeek}
                onChange={(e) => setDaysPerWeek(e.target.value)}
              />
            </div>
          )}
          <div>
            <label htmlFor="h-session">Time each day</label>
            <div className="unit">
              <input
                id="h-session"
                name="sessionMin"
                type="number"
                inputMode="numeric"
                min={5}
                max={720}
                step={5}
                value={sessionMin}
                onChange={(e) => setSessionMin(e.target.value)}
              />
              <span>min</span>
            </div>
          </div>
        </div>
      )}
      {kind === "hours" && (
        <div>
          <label htmlFor="h-weekly">Hours a week</label>
          <div className="unit">
            <input
              id="h-weekly"
              name="weeklyHours"
              type="number"
              inputMode="decimal"
              min={0.25}
              max={100}
              step={0.25}
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(e.target.value)}
            />
            <span>h</span>
          </div>
          <div className="row">
            <div>
              <label htmlFor="h-chunk">Smallest piece</label>
              <div className="unit">
                <input
                  id="h-chunk"
                  name="minChunkMin"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={720}
                  step={5}
                  value={minChunkMin}
                  onChange={(e) => setMinChunkMin(e.target.value)}
                />
                <span>min</span>
              </div>
            </div>
            <div>
              <label htmlFor="h-max">Most in one day</label>
              <div className="unit">
                <input
                  id="h-max"
                  name="maxPerDayMin"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={1440}
                  step={5}
                  value={maxPerDayMin}
                  placeholder="No limit"
                  onChange={(e) => setMaxPerDayMin(e.target.value)}
                />
                <span>min</span>
              </div>
            </div>
          </div>
        </div>
      )}
      {kind === "daily" && (
        <p className="hint">
          Planned once a day. If the day ends without it, that day is skipped;
          it doesn&apos;t carry over.
        </p>
      )}
      {kind === "days" && (
        <p className="hint">
          One sitting a day, on that many different days between Monday and
          Sunday. A missed sitting moves to a later day that week.
        </p>
      )}
      {kind === "hours" && (
        <p className="hint">
          Spread across Monday to Sunday in pieces no shorter than the smallest
          piece. Without a daily limit it&apos;s planned as early in the week as
          it fits.
        </p>
      )}
      <PriorityPicker id="l-hpri" value={priority} onChange={setPriority} />
      <span className="label" id="l-days">
        Only on these days
      </span>
      <div className="chips" role="group" aria-labelledby="l-days">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <label key={d} className="chip">
            <input
              type="checkbox"
              name="days"
              value={d}
              checked={days.includes(d)}
              onChange={() => toggleDay(d)}
            />
            <span>{DAY_SHORT[d]}</span>
          </label>
        ))}
      </div>
      <p className="hint">Leave all off for any day.</p>
      <div className="row">
        <div>
          <label htmlFor="h-from">Only between</label>
          <TimeSelect
            id="h-from"
            name="timeFrom"
            value={timeFrom}
            onChange={changeFrom}
            none="No set time"
          />
        </div>
        <div>
          <label htmlFor="h-to">and</label>
          <TimeSelect
            id="h-to"
            name="timeTo"
            value={timeTo}
            onChange={changeTo}
            none="No set time"
            end
          />
        </div>
      </div>
      {timed && (
        <button
          className="link"
          type="button"
          id="h-clear"
          onClick={() => {
            setTimeFrom("");
            setTimeTo("");
          }}
        >
          Clear times
        </button>
      )}
      <p className="hint">
        Optional. With times set, it&apos;s planned inside that window on its
        days, even outside your hours, and block names don&apos;t apply to it.
      </p>
      {!timed && (
        <div id="h-blocks">
          <BlockPicker
            names={blockNames(S.hours)}
            selected={blocks}
            onChange={setBlocks}
          />
        </div>
      )}
      <TagPicker tags={tags} />
      <label htmlFor="f-notes">Notes</label>
      <textarea
        id="f-notes"
        name="notes"
        maxLength={2000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <p className="hint">
        What to do in it, or anything to remember. Shown on its calendar
        events.
      </p>
      <div className="foot">
        <button className="btn" type="submit" disabled={busy}>
          {isNew ? "Add habit" : "Save changes"}
        </button>
        {habit && (
          <>
            <button
              className="btn ghost"
              type="button"
              disabled={busy}
              onClick={() =>
                submit(() =>
                  habit.active
                    ? act(() => api.habits.pause(habit.id), "Paused")
                    : act(() => api.habits.resume(habit.id), "Resumed and planned")
                )
              }
            >
              {habit.active ? "Pause" : "Resume"}
            </button>
            <button
              className="btn danger"
              type="button"
              disabled={busy}
              onClick={() => {
                const sure = confirm(
                  `Delete "${habit.title}"? Its planned blocks are removed; finished ones stay.`
                );
                if (!sure) return;
                void submit(() =>
                  act(() => api.habits.remove(habit.id), "Deleted")
                );
              }}
            >
              Delete
            </button>
          </>
        )}
        <button className="btn ghost" type="button" onClick={closeSheet}>
          Cancel
        </button>
      </div>
    </form>
  );
}
