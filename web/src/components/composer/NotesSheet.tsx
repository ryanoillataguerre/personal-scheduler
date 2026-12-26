"use client";

import { useState } from "react";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { fromFound, pieceFor } from "@/lib/draft";
import { api } from "@/lib/endpoints";
import { clockText, dayKey, dur, plural, shortDate } from "@/lib/format";
import type { State, TaskInput } from "@/types/api";

const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480];
/** What the server takes. */
const MOST = 12_000;

interface Row {
  input: TaskInput;
  who: string | null;
  chosen: boolean;
}

/**
 * Turn pasted notes, a message or an email into tasks. A model finds them;
 * nothing is added until each has been looked at here.
 */
export function NotesSheet({ text: pasted, state: S }: { text: string; state: State }) {
  const { act, toast } = useAppState();
  const { tagFilter, closeSheet } = useUi();
  const [text, setText] = useState(pasted);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const today = dayKey(S.now, S.settings.zone);
  const chosen = rows?.filter((r) => r.chosen) ?? [];

  const find = async () => {
    setBusy(true);
    try {
      const found = await api.helpers.readMany(text);
      setRows(
        found.map((f) => ({
          input: fromFound(f, tagFilter),
          who: f.who,
          // Someone else's is there to see, not to do.
          chosen: f.who === null,
        }))
      );
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };
  const add = async () => {
    setBusy(true);
    const ok = await act(
      () => api.tasks.createMany(chosen.map((r) => r.input)),
      `Added ${plural(chosen.length, "task")}`
    );
    setBusy(false);
    if (ok) closeSheet();
  };
  const set = (i: number, change: Partial<Row>) =>
    setRows((now) => now && now.map((r, n) => (n === i ? { ...r, ...change } : r)));
  const setInput = (i: number, row: Row, change: Partial<TaskInput>) =>
    set(i, { input: { ...row.input, ...change } });

  if (rows === null) {
    return (
      <div>
        <h2>Find tasks in notes</h2>
        <label htmlFor="notes">Meeting notes, a message or an email</label>
        <textarea
          id="notes"
          data-autofocus
          rows={10}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className={`hint ${text.length > MOST ? "warn" : ""}`}>
          {text.length > MOST
            ? `That is ${(text.length - MOST).toLocaleString()} characters too long. Take some out.`
            : "The text goes to a language model through OpenRouter, to hosts that agree not to store it. Leave out anything that should not."}
        </p>
        <div className="foot">
          <button
            className="btn"
            type="button"
            disabled={busy || !text.trim() || text.length > MOST}
            onClick={() => void find()}
          >
            {busy ? "Reading…" : "Find tasks"}
          </button>
          <button className="btn ghost" type="button" onClick={closeSheet}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h2>{rows.length ? `${plural(rows.length, "task")} found` : "No tasks found"}</h2>
      <ul className="found">
        {rows.map((row, i) => {
          const { input: t } = row;
          return (
            <li key={i}>
              <input
                type="checkbox"
                aria-label={`Add "${t.title}"`}
                checked={row.chosen}
                onChange={(e) => set(i, { chosen: e.target.checked })}
              />
              <div>
                <input
                  type="text"
                  aria-label="Task"
                  value={t.title}
                  maxLength={200}
                  onChange={(e) => setInput(i, row, { title: e.target.value })}
                />
                <div className="foundfacts">
                  <select
                    aria-label="Length"
                    value={t.durationMin}
                    onChange={(e) => {
                      const durationMin = Number(e.target.value);
                      setInput(i, row, {
                        durationMin,
                        minChunkMin: t.fixedAt ? durationMin : pieceFor(durationMin),
                      });
                    }}
                  >
                    {[...new Set([...LENGTHS, t.durationMin])]
                      .sort((a, b) => a - b)
                      .map((m) => (
                        <option key={m} value={m}>
                          {dur(m)}
                        </option>
                      ))}
                  </select>
                  {t.fixedAt ? (
                    <span>{`${shortDate(t.fixedAt.slice(0, 10))}, ${clockText(t.fixedAt.slice(11))}`}</span>
                  ) : (
                    <label>
                      Due
                      <input
                        type="date"
                        value={t.dueDate ?? ""}
                        min={t.startDate ?? today}
                        onChange={(e) => setInput(i, row, { dueDate: e.target.value || null })}
                      />
                    </label>
                  )}
                  {row.who && <span className="muted">{`For ${row.who}`}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > 0 && (
        <p className="hint">Lengths the text did not give are set to 1 h.</p>
      )}
      <div className="foot">
        {rows.length > 0 && (
          <button
            className="btn"
            type="button"
            disabled={busy || !chosen.length || chosen.some((r) => !r.input.title.trim())}
            onClick={() => void add()}
          >
            {chosen.length ? `Add ${plural(chosen.length, "task")}` : "Add"}
          </button>
        )}
        <button className="btn ghost" type="button" disabled={busy} onClick={() => setRows(null)}>
          Back
        </button>
      </div>
    </div>
  );
}
