"use client";

import { TagFilterBar } from "@/components/ui/TagFilterBar";
import { useAppState } from "@/contexts/StateContext";
import { useComposer } from "@/contexts/ComposerContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { dayName, dur, plural, PRIORITY, shortDate, when } from "@/lib/format";
import { openTasks } from "@/lib/week";
import { activeTag, dueInfo, noRoomMinutes, waiting, whyNoRoom } from "@/lib/wording";
import type { State, Task } from "@/types/api";

/** Everything still to do, most important first, and what was finished this week. */
export function TaskList({ state: S }: { state: State }) {
  const { act, toast } = useAppState();
  const { edit, editing } = useComposer();
  const { tagFilter } = useUi();
  const zone = S.settings.zone;
  const mine = S.tasks.filter((t) => !t.habitId && !t.fixedAt);
  const tag = activeTag(mine, tagFilter);
  const has = (t: Task) => !tag || t.tags.includes(tag);
  const open = openTasks(S).filter(({ task }) => has(task));
  const finished = mine
    .filter((t) => t.status === "done" && has(t))
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  const noRoom = noRoomMinutes(S);

  const finish = async (t: Task) => {
    if (!(await act(() => api.tasks.finish(t.id)))) return;
    toast(`Finished ${t.title}`, {
      label: "Undo",
      run: () => void act(() => api.tasks.reopen(t.id), "Taken back"),
    });
  };

  const row = ({ task: t, next }: { task: Task; next?: number }) => {
    const due = dueInfo(t, S);
    const short = noRoom.get(t.id);
    const at = next
      ? when(next, S.now, zone)
      : waiting(t, S.now, zone)
        ? `Starts ${shortDate(t.startDate!)}`
        : short
          ? ""
          : "Not planned yet";
    const why = short ? whyNoRoom(S, t) : null;
    const facts = [at, `${dur(t.durationMin - t.doneMin)}${t.doneMin ? " left" : ""}`];
    return (
      <li key={t.id} className={editing?.id === t.id ? "on" : ""}>
        <button
          className="tick"
          type="button"
          aria-label={`Finish ${t.title}`}
          onClick={() => void finish(t)}
        >
          <i />
        </button>
        <button className="what" type="button" onClick={() => edit(t)}>
          <b>{t.title}</b>
          <span>{facts.filter(Boolean).join(", ")}</span>
          {due && <span className={due.warn ? "warn" : ""}>{due.text}</span>}
          {short && (
            <span className="warn">
              {next
                ? `No room for ${dur(short)} of it`
                : `No room in the next ${S.settings.horizonDays} days`}
              {why && `. ${why}`}
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <section className="tasklist" aria-label="Tasks">
      <h2>{open.length ? plural(open.length, "open task") : "No open tasks"}</h2>
      <TagFilterBar items={mine} />
      {!open.length && !finished.length && (
        <p className="muted">Type what needs doing above and it gets a time.</p>
      )}
      {[1, 2, 3, 4].map((p) => {
        const group = open.filter(({ task }) => task.priority === p);
        return (
          group.length > 0 && (
            <div key={p}>
              <h3>{PRIORITY[p]}</h3>
              <ul>{group.map(row)}</ul>
            </div>
          )
        );
      })}
      {finished.length > 0 && (
        <details className="finished">
          <summary>{`${finished.length} finished this week`}</summary>
          <ul>
            {finished.map((t) => (
              <li key={t.id}>
                <span className="what">
                  <b>{t.title}</b>
                  <span>{dayName(t.completedAt ?? S.now, S.now, zone)[0]}</span>
                </span>
                <button
                  className="quiet"
                  type="button"
                  onClick={() => void act(() => api.tasks.reopen(t.id), "Reopened")}
                >
                  Reopen
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
