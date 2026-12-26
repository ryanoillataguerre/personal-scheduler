"use client";

import { useEffect, useMemo, useRef, FormEvent } from "react";
import { VoiceButton } from "@/components/composer/VoiceButton";
import { useAppState } from "@/contexts/StateContext";
import { useComposer } from "@/contexts/ComposerContext";
import { useUi } from "@/contexts/UiContext";
import { dayWord, landing } from "@/lib/draft";
import { api } from "@/lib/endpoints";
import { dayKey, dur, PRIORITY } from "@/lib/format";
import { addDays } from "@/lib/parse";

const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480];
const EXAMPLES = [
  "Draft the launch email 45m by thursday p1",
  "Dentist tomorrow at 4:15 for 2 hours",
  "Clean the garage any time between saturday and next sunday",
];

/** Whether typing should start in the line straight away: with a real keyboard, yes. */
const hasKeyboard = () => window.matchMedia("(pointer: fine)").matches;

/**
 * The line: type what needs doing, with whatever is known about it, and it
 * says where the work will land before anything is saved.
 */
export function Composer() {
  const { state: S, act } = useAppState();
  const { openTask, openLog, openNotes } = useUi();
  const c = useComposer();
  const line = useRef<HTMLInputElement>(null);
  const { clear, editing, preview } = c;
  const loaded = S !== null;
  const land = useMemo(
    () => (S && preview ? landing(S, preview) : null),
    [S, preview]
  );

  useEffect(() => {
    if (loaded && hasKeyboard()) line.current?.focus();
  }, [loaded]);
  useEffect(() => {
    if (editing) line.current?.focus();
  }, [editing]);

  // "/" goes to the line from anywhere on the page; Escape empties it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") clear();
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        line.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clear]);

  if (!S) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (hasKeyboard()) line.current?.focus();
    await c.save();
  };

  const { input } = c;
  const today = dayKey(S.now, S.settings.zone);
  const lengths = input
    ? [...new Set([...LENGTHS, input.durationMin])].sort((a, b) => a - b)
    : [];
  const dues = input
    ? [
        ...new Set([
          ...Array.from({ length: 14 }, (_, i) => addDays(today, i)),
          ...(input.dueDate ? [input.dueDate] : []),
        ]),
      ].sort()
    : [];

  return (
    <div className="composer">
      <form onSubmit={submit}>
        <input
          ref={line}
          id="line"
          type="text"
          value={c.text}
          onChange={(e) => c.setText(e.target.value)}
          onPaste={(e) => {
            // A line has no room for several. They go where they can be read.
            const pasted = e.clipboardData.getData("text/plain");
            const lines = pasted.split("\n").filter((l) => l.trim());
            if (!S.helpers.reader || editing || c.text || lines.length < 2) return;
            e.preventDefault();
            openNotes(pasted);
          }}
          placeholder="What needs doing?"
          aria-label={editing ? "Change this task" : "Add a task or an event"}
          autoComplete="off"
          maxLength={300}
          enterKeyHint="done"
        />
        {S.helpers.voice && <VoiceButton onText={c.setSpoken} />}
        {c.text && (
          <button className="btn" type="submit" disabled={!input || c.saving}>
            {editing ? "Save" : "Add"}
          </button>
        )}
      </form>

      {input ? (
        <div className="facts">
          <select
            aria-label="Length"
            className={
              c.facts?.durationMin || c.chosen.durationMin || editing ? "set" : ""
            }
            value={input.durationMin}
            onChange={(e) => c.choose({ durationMin: Number(e.target.value) })}
          >
            {lengths.map((m) => (
              <option key={m} value={m}>
                {dur(m)}
              </option>
            ))}
          </select>
          {!input.fixedAt && (
            <>
              <select
                aria-label="Deadline"
                className={input.dueDate ? "set" : ""}
                value={input.dueDate ?? ""}
                onChange={(e) => c.choose({ dueDate: e.target.value || null })}
              >
                <option value="">No deadline</option>
                {dues.map((d) => (
                  <option key={d} value={d}>
                    {d === input.dueDate && input.startDate === d
                      ? `On ${dayWord(d, today)}`
                      : `Due ${dayWord(d, today)}`}
                  </option>
                ))}
              </select>
              {input.startDate && input.startDate !== input.dueDate && (
                <span className="fact">{`From ${dayWord(input.startDate, today)}`}</span>
              )}
              <select
                aria-label="Priority"
                className={
                  c.facts?.priority || c.chosen.priority || editing ? "set" : ""
                }
                value={input.priority}
                onChange={(e) => c.choose({ priority: Number(e.target.value) })}
              >
                {[1, 2, 3, 4].map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY[p]}
                  </option>
                ))}
              </select>
            </>
          )}
          {input.blocks.length > 0 && (
            <span className="fact">{`In ${input.blocks.join(" or ")}`}</span>
          )}
          {input.tags.map((t) => (
            <span className="fact" key={t}>{`#${t}`}</span>
          ))}
          {c.reading && <span className="reading">Reading…</span>}
          <p className={`lands ${land?.warn || c.problem ? "warn" : ""} ${c.outdated ? "outdated" : ""}`} role="status">
            <b>{c.problem ?? land?.text}</b>
            {land && !c.problem && land.detail && ` ${land.detail}`}
          </p>
          <span className="also">
            {editing && !editing.fixedAt && (
              <button
                className="quiet"
                type="button"
                onClick={() => {
                  openLog({ kind: "task", task: editing });
                  clear();
                }}
              >
                Log time
              </button>
            )}
            <button
              className="quiet"
              type="button"
              onClick={() => {
                openTask(editing, input);
                clear();
              }}
            >
              More
            </button>
            {editing && (
              <button
                className="quiet"
                type="button"
                onClick={async () => {
                  if (!confirm(`Delete "${editing.title}"?`)) return;
                  if (await act(() => api.tasks.remove(editing.id), "Deleted")) {
                    clear();
                  }
                }}
              >
                Delete
              </button>
            )}
            {editing && (
              <button className="quiet" type="button" onClick={clear}>
                Cancel
              </button>
            )}
          </span>
        </div>
      ) : (
        <p className="examples">
          {S.helpers.reader && (
            <button type="button" onClick={() => openNotes()}>
              Find tasks in notes
            </button>
          )}
          <span>Try</span>
          {EXAMPLES.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => {
                c.setText(x);
                line.current?.focus();
              }}
            >
              {x}
            </button>
          ))}
        </p>
      )}
    </div>
  );
}
