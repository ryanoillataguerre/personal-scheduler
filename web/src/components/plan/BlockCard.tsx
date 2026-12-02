"use client";

import { useState, CSSProperties, KeyboardEvent, MouseEvent } from "react";
import { TagPills } from "@/components/ui/TagPills";
import { clockTime, dur } from "@/lib/format";
import { shortBlock } from "@/lib/plan";
import { dueInfo } from "@/lib/wording";
import type { Block, State, Task } from "@/types/api";

/**
 * One block on the Plan tab. A block under way offers Done, Did part and Not
 * now; one that has ended asks whether you did it; a later one opens when tapped.
 */
export function BlockCard({
  block: b,
  task: t,
  state: S,
  open,
  onToggle,
  onDone,
  onPart,
  onSkip,
  onEdit,
}: {
  block: Block;
  task: Task;
  state: State;
  /** Its actions are showing because it was tapped. */
  open: boolean;
  onToggle: () => void;
  onDone: () => Promise<unknown>;
  /** Opens the sheet for doing part of it. Left out for a block too short to split. */
  onPart?: () => void;
  onSkip: () => Promise<unknown>;
  onEdit: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const zone = S.settings.zone;
  const planned = b.status === "planned";
  const live = planned && b.start <= S.now && S.now < b.end;
  const ask = planned && b.end <= S.now;
  const showActions = planned && (live || ask || open);
  const mins = (b.end - b.start) / 60000;
  const stateClass = b.status === "done" ? "done" : live ? "now" : ask ? "ask" : "";
  const due = planned ? dueInfo(t, S) : null;
  const lead = ask ? "Did you do this? " : live ? "Now, " : "";
  // A later block is itself a button: tapping it shows or hides its actions.
  const tappable = planned && !live && !ask;

  const run = (action: () => Promise<unknown>) => async (e: MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`block p${t.priority} ${stateClass}${shortBlock(mins) ? " short" : ""}`}
      style={{ "--mins": mins } as CSSProperties}
    >
      <div className="time">
        <b>{clockTime(b.start, zone)}</b>
        <span>{clockTime(b.end, zone)}</span>
      </div>
      <div
        className="body"
        {...(tappable && {
          role: "button",
          tabIndex: 0,
          onClick: onToggle,
          onKeyDown: (e: KeyboardEvent) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggle();
            }
          },
        })}
      >
        <div className="title">{t.title}</div>
        <div className="meta">{`${lead}${dur(mins)}`}</div>
        <TagPills tags={t.tags} />
        {due && (
          <div className={`meta due ${due.warn ? "warn" : ""}`}>{due.text}</div>
        )}
        {showActions && (
          <div className="actions">
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={run(onDone)}
            >
              {live ? "Done" : ask ? "I did it" : "Done already"}
            </button>
            {(live || ask) && onPart && (
              <button
                className="btn ghost"
                type="button"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  onPart();
                }}
              >
                Did part
              </button>
            )}
            {live || ask ? (
              <button
                className="btn ghost"
                type="button"
                disabled={busy}
                onClick={run(onSkip)}
              >
                {live ? "Not now" : "Didn't do it"}
              </button>
            ) : (
              <button
                className="btn ghost"
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit();
                }}
              >
                {t.habitId ? "Edit habit" : "Edit task"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
