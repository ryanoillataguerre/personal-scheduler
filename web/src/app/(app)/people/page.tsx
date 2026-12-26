"use client";

import { useState } from "react";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { clockTime, dur, plural, when } from "@/lib/format";
import { rhythmText, STARTERS, standingText } from "@/lib/people";
import type { State } from "@/types/api";

/** The People page: who you mean to see, how often, and the time kept for it. */
export default function PeoplePage() {
  const { state: S, act, toast } = useAppState();
  const { openPerson, openKept } = useUi();
  const [busy, setBusy] = useState(false);
  if (!S) return <Unreachable />;
  const zone = S.settings.zone;

  const run = async (change: () => Promise<State>, done?: string) => {
    setBusy(true);
    await act(change, done);
    setBusy(false);
  };
  const start = () =>
    run(async () => {
      await api.people.create(STARTERS[0]);
      return api.people.create(STARTERS[1]);
    }, "Added. Tap a name to change it");

  const place = (week: 0 | 1) =>
    run(async () => {
      const fresh = await api.people.place(week);
      const left = fresh.people.reduce((sum, p) => sum + p.missing[week], 0);
      toast(
        left
          ? `No open evening left for ${plural(left, "time")}. A shorter day would make room.`
          : "Everyone has a time"
      );
      return fresh;
    });

  const short = ([0, 1] as const).map((w) =>
    S.people.reduce((sum, p) => sum + p.missing[w], 0)
  );

  return (
    <>
      <h1>People</h1>
      <p className="sub">
        Who you mean to see, and how often. Time kept for them is off limits to
        work: it can move within its week, and nothing is planned over it.
      </p>
      <p className="actions">
        <button className="btn" type="button" onClick={() => openPerson(null)}>
          Add someone
        </button>
        {!S.people.length && (
          <button className="btn ghost" type="button" disabled={busy} onClick={() => void start()}>
            Start with partner and friends
          </button>
        )}
      </p>
      {(["this week", "next week"] as const).map(
        (label, w) =>
          short[w] > 0 && (
            <div className="card scorecard" key={label}>
              <p>{`${plural(short[w], "time")} to find ${label}`}</p>
              <button
                className="btn ghost"
                type="button"
                disabled={busy}
                onClick={() => void place(w as 0 | 1)}
              >
                Place them
              </button>
            </div>
          )
      )}
      {S.people.map((p) => {
        const s = standingText(p, S.now, zone);
        return (
          <div className="person" key={p.id}>
            <button className="task" type="button" onClick={() => openPerson(p)}>
              <span>
                <span className="title">{p.name}</span>
                <span className="meta">{`${rhythmText(p)}, ${dur(p.sessionMin)}`}</span>
                <span className={`meta ${s.warn ? "warn" : ""}`}>{s.text}</span>
              </span>
            </button>
            <button className="logbtn" type="button" onClick={() => openKept(p.id, null)}>
              Plan
            </button>
            <button
              className="logbtn"
              type="button"
              aria-label={`Seen ${p.name}`}
              onClick={() => void run(() => api.people.seen(p.id), `Noted that you saw ${p.name}`)}
            >
              Seen
            </button>
          </div>
        );
      })}
      {S.kept.length > 0 && (
        <>
          <h2>Time kept</h2>
          <div className="card">
          <ul className="reviewlist">
            {S.kept.map((k) => (
              <li key={k.id}>
                <span>
                  {k.name}
                  <small className={k.clash ? "warn" : ""}>
                    {`${when(k.start, S.now, zone)} to ${clockTime(k.end, zone)}${k.clash ? `. "${k.clash}" runs into it` : ""}`}
                  </small>
                </span>
                <button className="logbtn" type="button" onClick={() => openKept(k.personId, k)}>
                  {k.start <= S.now ? "Change" : "Move"}
                </button>
              </li>
            ))}
          </ul>
          </div>
        </>
      )}
    </>
  );
}
