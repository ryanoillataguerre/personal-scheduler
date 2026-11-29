"use client";

import { useState, FormEvent } from "react";
import { BlockPicker } from "@/components/ui/BlockPicker";
import { DateField } from "@/components/ui/DateField";
import { PriorityPicker } from "@/components/ui/PriorityPicker";
import { TagPicker, useTagPicker } from "@/components/ui/TagPicker";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { allTags, blockNames } from "@/lib/wording";
import type { State, Task, TaskInput } from "@/types/api";

/**
 * The form for a new task or an existing one. Its fields are filled in once,
 * when the sheet opens, and are its own from then on: a refresh of the state
 * in the background never resets what is being typed.
 */
export function TaskSheet({ task, state: S }: { task: Task | null; state: State }) {
  const { act } = useAppState();
  const { closeSheet, tagFilter } = useUi();
  const isNew = !task;

  const [title, setTitle] = useState(task?.title ?? "");
  const [priority, setPriority] = useState(task?.priority ?? 2);
  const [durationMin, setDurationMin] = useState(String(task?.durationMin ?? 60));
  const [minChunkMin, setMinChunkMin] = useState(String(task?.minChunkMin ?? 30));
  const [startDate, setStartDate] = useState(task?.startDate ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [blocks, setBlocks] = useState(task?.blocks ?? []);
  const [notes, setNotes] = useState(task?.notes ?? "");
  // A task added while a tag is selected starts with that tag.
  const tags = useTagPicker(
    allTags(S),
    task?.tags ?? (tagFilter ? [tagFilter] : [])
  );
  const [busy, setBusy] = useState(false);

  /** Run a change and close the sheet if it worked. */
  const submit = async (change: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await change();
    setBusy(false);
    if (ok) closeSheet();
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const body: TaskInput = {
      title,
      priority,
      durationMin: Number(durationMin),
      minChunkMin: Number(minChunkMin),
      blocks,
      tags: tags.add(), // text still in the "New tag" field is taken as a tag
      notes,
      dueDate: dueDate || null,
      startDate: startDate || null,
    };
    void submit(() =>
      task
        ? act(() => api.tasks.update(task.id, body), "Saved")
        : act(() => api.tasks.create(body), "Added and planned")
    );
  };

  return (
    <form onSubmit={save}>
      <h2>{isNew ? "New task" : "Edit task"}</h2>
      <label htmlFor="f-title">What needs doing</label>
      <input
        id="f-title"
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
      <PriorityPicker id="l-pri" value={priority} onChange={setPriority} />
      <div className="row">
        <div>
          <label htmlFor="f-dur">Total time</label>
          <div className="unit">
            <input
              id="f-dur"
              name="durationMin"
              type="number"
              inputMode="numeric"
              min={5}
              max={6000}
              step={5}
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
              required
            />
            <span>min</span>
          </div>
        </div>
        <div>
          <label htmlFor="f-chunk">Smallest piece</label>
          <div className="unit">
            <input
              id="f-chunk"
              name="minChunkMin"
              type="number"
              inputMode="numeric"
              min={5}
              max={6000}
              step={5}
              value={minChunkMin}
              onChange={(e) => setMinChunkMin(e.target.value)}
              required
            />
            <span>min</span>
          </div>
        </div>
      </div>
      <p className="hint">
        The task can be split across open time, but never into pieces shorter
        than the smallest piece. Set both the same to keep it in one sitting.
      </p>
      <label htmlFor="f-start">Start date</label>
      <DateField
        id="f-start"
        name="startDate"
        value={startDate}
        onChange={setStartDate}
      />
      <p className="hint">
        Optional. It isn&apos;t planned on any day before this one.
      </p>
      <label htmlFor="f-due">Deadline</label>
      <DateField id="f-due" name="dueDate" value={dueDate} onChange={setDueDate} />
      <p className="hint">
        Optional. Done by the end of this day. If it&apos;s running out of
        time, it&apos;s planned ahead of everything else, whatever its priority.
      </p>
      <BlockPicker
        names={blockNames(S.hours)}
        selected={blocks}
        onChange={setBlocks}
      />
      <TagPicker tags={tags} />
      <label htmlFor="f-notes">Notes</label>
      <textarea
        id="f-notes"
        name="notes"
        maxLength={2000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <div className="foot">
        <button className="btn" type="submit" disabled={busy}>
          {isNew ? "Add task" : "Save changes"}
        </button>
        {task &&
          (task.status === "done" ? (
            <button
              className="btn ghost"
              type="button"
              disabled={busy}
              onClick={() =>
                submit(() => act(() => api.tasks.reopen(task.id), "Reopened"))
              }
            >
              Reopen
            </button>
          ) : (
            <button
              className="btn ghost"
              type="button"
              disabled={busy}
              onClick={() =>
                submit(() => act(() => api.tasks.finish(task.id), "Marked done"))
              }
            >
              Mark done
            </button>
          ))}
        {task && (
          <button
            className="btn danger"
            type="button"
            disabled={busy}
            onClick={() => {
              if (!confirm(`Delete "${task.title}"?`)) return;
              void submit(() => act(() => api.tasks.remove(task.id), "Deleted"));
            }}
          >
            Delete
          </button>
        )}
        <button className="btn ghost" type="button" onClick={closeSheet}>
          Cancel
        </button>
      </div>
    </form>
  );
}
