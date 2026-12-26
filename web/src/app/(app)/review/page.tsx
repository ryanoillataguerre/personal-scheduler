"use client";

import { useEffect, useState } from "react";
import { BlockActions } from "@/components/plan/BlockActions";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { clockTime, dur, longDay, plural, when } from "@/lib/format";
import {
  habitAmount,
  habitPercent,
  habitRows,
  noRoom,
  tomorrowPlan,
  waitingBlocks,
  weekLabel,
} from "@/lib/review";
import type { Review, ReviewOutcome } from "@/types/api";

/**
 * The end-of-day and end-of-week look back: what today's time went on, what
 * came off the plan undone, what tomorrow holds, and how each recent week
 * went habit by habit.
 */
export default function ReviewPage() {
  const { state: S } = useAppState();
  const { openLog } = useUi();
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The review is read again whenever the state is: after every change made
  // here or elsewhere, and on the app's regular refresh.
  const stamp = S?.now;
  useEffect(() => {
    if (stamp === undefined) return;
    let stale = false;
    api.review
      .get()
      .then((r) => {
        if (!stale) {
          setReview(r);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (!stale) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      stale = true;
    };
  }, [stamp]);

  if (!S) return <Unreachable />;
  const zone = S.settings.zone;
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const waiting = waitingBlocks(S);
  const tomorrow = tomorrowPlan(S, zone);
  const short = noRoom(S);

  // "I did it" for a block that was missed or skipped: log the time on its
  // habit or task, if that is still there to log on.
  const logFor = (o: ReviewOutcome) => {
    const habit = o.habitId
      ? S.habits.find((h) => h.id === o.habitId && h.active)
      : undefined;
    if (habit) return () => openLog({ kind: "habit", habit });
    const task = o.taskId ? tasks.get(o.taskId) : undefined;
    if (task && !task.habitId && task.status === "open") {
      return () => openLog({ kind: "task", task });
    }
    return null;
  };

  return (
    <>
      <h1>Review</h1>
      <p className="sub">{longDay(S.now, zone)}</p>

      <h2>Today</h2>
      {error && !review && <p className="notice warn">{error}</p>}
      {!review && !error && <p className="muted">Adding it up…</p>}
      {review && (
        <>
          <div className="card">
            <p className="reviewtotal">
              {review.today.doneMin
                ? `${dur(review.today.doneMin)} done`
                : "Nothing marked done yet"}
            </p>
            {review.today.items.length > 0 && (
              <ul className="reviewlist">
                {review.today.items.map((i) => (
                  <li key={i.habitId ?? i.taskId}>
                    <span>{i.title}</span>
                    <span>{dur(i.minutes)}</span>
                  </li>
                ))}
              </ul>
            )}
            {review.today.byTag.length > 0 && (
              <p className="tags reviewtags">
                {review.today.byTag.map((t) => (
                  <span className="tag" key={t.tag}>
                    {`${t.tag} ${dur(t.minutes)}`}
                  </span>
                ))}
              </p>
            )}
          </div>

          {waiting.length > 0 && (
            <div className="card">
              <p className="cardhead">
                {`${plural(waiting.length, "block")} to confirm`}
              </p>
              <ul className="waitlist">
                {waiting.map((b) => {
                  const task = tasks.get(b.taskId);
                  return task ? (
                    <li key={b.id}>
                      <b>{task.title}</b>
                      <small className="muted">
                        {`${when(b.start, S.now, zone)} to ${clockTime(b.end, zone)}${b.held ? ", while Dayloop was off" : ""}`}
                      </small>
                      <BlockActions block={b} task={task} state={S} />
                    </li>
                  ) : null;
                })}
              </ul>
            </div>
          )}

          {review.today.outcomes.length > 0 && (
            <div className="card">
              <p className="cardhead">Came off the plan</p>
              <ul className="reviewlist">
                {review.today.outcomes.map((o) => {
                  const log = logFor(o);
                  return (
                    <li key={o.id}>
                      <span>
                        {o.title}
                        <small>
                          {`${o.kind === "missed" ? "Missed" : "Put off"}, ${clockTime(o.start, zone)} – ${clockTime(o.end, zone)}`}
                        </small>
                      </span>
                      {log && (
                        <button className="logbtn" type="button" onClick={log}>
                          I did it
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}

      <h2>Tomorrow</h2>
      <div className="card">
        <p className="reviewtotal">
          {tomorrow.blocks.length
            ? `${plural(tomorrow.blocks.length, "block")}, ${dur(tomorrow.minutes)} of work`
            : "Nothing planned"}
        </p>
        {tomorrow.blocks.length > 0 && (
          <ul className="reviewlist">
            {tomorrow.blocks.map((b) => (
              <li key={b.id}>
                <span>{tasks.get(b.taskId)?.title ?? ""}</span>
                <span>{clockTime(b.start, zone)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {short.length > 0 && (
        <div className="card">
          <p className="cardhead">{`No room in the next ${S.settings.horizonDays} days`}</p>
          <ul className="reviewlist">
            {short.map(({ key, title, minutes, why }) => (
              <li key={key}>
                <span>
                  {title}
                  {why && <small>{why}</small>}
                </span>
                <span>{dur(minutes)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {review && (
        <>
          <h2>Habits by week</h2>
          {habitRows(review.weeks).length === 0 && (
            <p className="muted">No habits in the last few weeks.</p>
          )}
          {habitRows(review.weeks).map((row) => (
            <div className="card scorecard" key={row.habitId}>
              <div>
                <p className="cardhead">{row.title}</p>
                <p className="muted small">
                  {row.current
                    ? `This week: ${habitAmount(row.current)}`
                    : "Not this week"}
                </p>
              </div>
              <div
                className="weeksbars"
                role="img"
                aria-label={row.cells
                  .map((c, i) =>
                    c
                      ? `${weekLabel(review.weeks[review.weeks.length - 1 - i].start, review.weeks.length - 1 - i)}: ${habitAmount(c)}`
                      : ""
                  )
                  .filter(Boolean)
                  .join(". ")}
              >
                {row.cells.map((c, i) => (
                  <span key={i} className={c ? undefined : "none"}>
                    {c && <i style={{ height: `${habitPercent(c)}%` }} />}
                  </span>
                ))}
              </div>
            </div>
          ))}

          <h2>Weeks</h2>
          <div className="card">
            <table className="weekstable">
              <thead>
                <tr>
                  <th scope="col">Week</th>
                  <th scope="col">Done</th>
                  <th scope="col">Tasks</th>
                  <th scope="col">Missed</th>
                  <th scope="col">Put off</th>
                </tr>
              </thead>
              <tbody>
                {review.weeks.map((w, i) => (
                  <tr key={w.start}>
                    <th scope="row">{weekLabel(w.start, i)}</th>
                    <td>{w.doneMin ? dur(w.doneMin) : "–"}</td>
                    <td>{w.tasksDone || "–"}</td>
                    <td>{w.missed || "–"}</td>
                    <td>{w.skipped || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">
              Missed and put-off blocks are counted from the day Dayloop began
              recording them, so earlier weeks show none.
            </p>
          </div>
        </>
      )}
    </>
  );
}
