"use client";

import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { useComposer } from "@/contexts/ComposerContext";
import { DayTypeSelect } from "@/components/hours/DayTypes";
import { useUi } from "@/contexts/UiContext";
import { withPreview } from "@/lib/draft";
import {
  clockText,
  dayKey,
  dayName,
  hhmm,
  hourLabel,
  minuteOfDay,
  shortDate,
} from "@/lib/format";
import { hourSpan, planDays, type Item } from "@/lib/week";
import type { State } from "@/types/api";

const NARROW = "(max-width: 52rem)";
const watch = (change: () => void) => {
  const media = window.matchMedia(NARROW);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
};
/** A phone has room for one day. */
const useNarrow = () =>
  useSyncExternalStore(watch, () => window.matchMedia(NARROW).matches, () => false);

/** Below this many minutes a block has room for its title only. */
const ONE_LINE = 50;

/**
 * The days ahead, side by side, with everything planned on them. While
 * something is being typed it shows the plan with that already in it.
 */
export function WeekGrid({ state }: { state: State }) {
  const { preview, edit } = useComposer();
  const { openBlock, openKept } = useUi();
  const narrow = useNarrow();
  const [first, setFirst] = useState(0);

  const S = preview ? withPreview(state, preview) : state;
  const draft = preview?.task.id;
  const zone = S.settings.zone;
  const today = dayKey(S.now, zone);
  const now = minuteOfDay(S.now, zone);
  const all = planDays(S);
  const size = narrow ? 1 : 5;
  // A draft is always on screen: the view goes to the day it lands on, and
  // comes back when the line is empty again.
  const landsOn = draft
    ? all.findIndex((d) =>
        d.items.some((i) => i.task?.id === draft && i.block?.status === "planned")
      )
    : -1;
  const chosen = Math.min(first, Math.max(0, all.length - 1));
  const away = landsOn >= 0 && (landsOn < chosen || landsOn >= chosen + size);
  const from = away ? landsOn - (landsOn % size) : chosen;
  const days = all.slice(from, from + size);
  const [lo, hi] = hourSpan(days, days[0]?.date === today ? now : null);
  const lines = Array.from({ length: hi - lo - 1 }, (_, i) => lo + i + 1);
  const at = (minute: number) =>
    `${((Math.min(hi * 60, Math.max(lo * 60, minute)) - lo * 60) / ((hi - lo) * 60)) * 100}%`;
  const tall = (a: number, b: number) =>
    `${((Math.min(b, hi * 60) - Math.max(a, lo * 60)) / ((hi - lo) * 60)) * 100}%`;

  const calendars = new Map(
    S.accounts.flatMap((a) => a.calendars.map((c) => [c.id, c] as const))
  );

  const title =
    days.length > 1
      ? `${shortDate(days[0].date)} to ${shortDate(days.at(-1)!.date)}`
      : days.length
        ? shortDate(days[0].date)
        : "";

  const piece = (i: Item) => {
    const style = {
      top: at(i.a),
      height: tall(i.a, i.b),
      left: `${(i.lane / i.lanes) * 100}%`,
      width: `${100 / i.lanes}%`,
    } as CSSProperties;
    const time = `${clockText(hhmm(i.a))} to ${i.b >= 1440 ? "midnight" : clockText(hhmm(i.b))}`;
    const short = i.b - i.a < ONE_LINE;
    if (i.event) {
      const { event } = i;
      const from = calendars.get(event.calendarId);
      return (
        <div key={i.key} className="slot" style={style}>
          <div
            className={`piece outside ${event.blocks ? "" : "free"} ${short ? "short" : ""}`}
            style={from?.color ? ({ "--cal": from.color } as CSSProperties) : undefined}
            title={`${event.title}, ${time}${from ? `, ${from.name}` : ""}`}
          >
            <b>{event.title}</b>
            {!short && <span>{clockText(hhmm(i.a))}</span>}
          </div>
        </div>
      );
    }
    if (i.kept) {
      const { kept } = i;
      return (
        <div key={i.key} className="slot" style={style}>
          <button
            type="button"
            className={`piece kept ${kept.clash ? "clash" : ""} ${short ? "short" : ""}`}
            title={`Kept for ${kept.name}, ${time}`}
            onClick={() => openKept(kept.personId, kept)}
          >
            <b>{kept.name}</b>
            {!short && <span>{clockText(hhmm(i.a))}</span>}
          </button>
        </div>
      );
    }
    if (!i.block || !i.task) {
      return (
        <div key={i.key} className="slot" style={style}>
          <div className="piece busy" title={`Busy on your calendar, ${time}`}>
            Busy
          </div>
        </div>
      );
    }
    const { block, task } = i;
    const mine = task.id === draft;
    const kind = task.fixedAt ? "event" : task.habitId ? "habit" : "work";
    const waiting =
      kind !== "event" && block.status === "planned" && block.start <= S.now;
    return (
      <div key={i.key} className="slot" style={style}>
        <button
          type="button"
          className={`piece ${kind} ${mine ? "draft" : ""} ${block.status === "done" && kind !== "event" ? "done" : ""} ${waiting ? "live" : ""} ${short ? "short" : ""}`}
          title={`${task.title}, ${time}`}
          disabled={mine}
          onClick={() =>
            task.fixedAt && task.status === "open"
              ? edit(task)
              : task.fixedAt
                ? undefined
                : openBlock(block, task)
          }
        >
          <b>{task.title}</b>
          {!short && <span>{clockText(hhmm(i.a))}</span>}
        </button>
      </div>
    );
  };

  return (
    <section className="week-view" aria-label="Plan">
      <div className="week-nav">
        <h2>{title}</h2>
        <button
          className="quiet"
          type="button"
          aria-label="Earlier"
          disabled={away || from === 0}
          onClick={() => setFirst(Math.max(0, from - size))}
        >
          ‹
        </button>
        <button className="quiet" type="button" onClick={() => setFirst(0)}>
          Today
        </button>
        <button
          className="quiet"
          type="button"
          aria-label="Later"
          disabled={away || from + size >= all.length}
          onClick={() => setFirst(from + size)}
        >
          ›
        </button>
      </div>
      <div
        className="grid"
        style={{ "--n": days.length, "--hours": hi - lo } as CSSProperties}
      >
        <div />
        {days.map((d) => {
          const [name] = dayName(Date.parse(`${d.date}T12:00:00Z`), Date.parse(`${today}T12:00:00Z`), "UTC");
          return (
            <h3 key={d.date} className={d.date === today ? "today" : ""}>
              {name} <span>{Number(d.date.slice(8))}</span>
              <DayTypeSelect state={S} date={d.date} />
              {d.allDay.map((e) => {
                const color = calendars.get(e.calendarId)?.color;
                return (
                  <small
                    key={e.id}
                    title={`${e.title}, all day`}
                    style={color ? ({ "--cal": color } as CSSProperties) : undefined}
                  >
                    {e.title}
                  </small>
                );
              })}
            </h3>
          );
        })}
        <div className="axis" aria-hidden>
          {lines.map((h) => (
            <span key={h} style={{ top: at(h * 60) }}>
              {hourLabel(h)}
            </span>
          ))}
        </div>
        {days.map((d) => (
          <div key={d.date} className="col">
            {d.hours.map((r) => (
              <div
                key={r.start}
                className="open"
                style={{ top: at(r.a), height: tall(r.a, r.b) }}
              />
            ))}
            {lines.map((h) => (
              <div key={h} className="line" style={{ top: at(h * 60) }} />
            ))}
            {d.items.map(piece)}
            {d.date === today && <div className="nowline" style={{ top: at(now) }} />}
          </div>
        ))}
      </div>
    </section>
  );
}
