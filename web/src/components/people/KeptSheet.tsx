"use client";

import { useEffect, useState } from "react";
import { TimeSelect } from "@/components/ui/TimeSelect";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { clockTime, dayKey, hhmm, minuteOfDay, when } from "@/lib/format";
import type { Kept, State } from "@/types/api";

type Slot = { start: number; end: number };

/**
 * Keep time for someone, or move time already kept. A move stays in its week,
 * so the choices do too.
 */
export function KeptSheet({
  personId,
  time,
  state: S,
}: {
  personId: string;
  time: Kept | null;
  state: State;
}) {
  const { act } = useAppState();
  const { closeSheet } = useUi();
  const zone = S.settings.zone;
  const person = S.people.find((p) => p.id === personId);
  const past = time !== null && time.start <= S.now;
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const from = time?.start ?? S.now;
  const [date, setDate] = useState(dayKey(from, zone));
  const [clock, setClock] = useState(time ? hhmm(minuteOfDay(time.start, zone)) : "19:00");
  const [busy, setBusy] = useState(false);

  const timeId = time?.id;
  useEffect(() => {
    if (past) return;
    let current = true;
    api.people.slots(personId, timeId).then(
      (found) => current && setSlots(found),
      () => current && setFailed(true)
    );
    return () => {
      current = false;
    };
  }, [personId, timeId, past]);

  if (!person) return null;
  const minutes = time ? (time.end - time.start) / 60_000 : person.sessionMin;

  const put = async (at: string) => {
    setBusy(true);
    const ok = await act(
      () =>
        time
          ? api.people.move(time.id, { at, minutes })
          : api.people.keep(personId, { at, minutes }),
      time ? "Moved, and the plan with it" : `Time kept for ${person.name}`
    );
    setBusy(false);
    if (ok) closeSheet();
  };
  const cancel = async () => {
    if (!time) return;
    setBusy(true);
    const ok = await act(() => api.people.cancel(time.id), "Taken off the plan");
    setBusy(false);
    if (ok) closeSheet();
  };

  return (
    <div>
      <h2>{time ? person.name : `Time for ${person.name}`}</h2>
      {time && (
        <p className="hint">
          {`${when(time.start, S.now, zone)} to ${clockTime(time.end, zone)}. Work is planned around it.`}
        </p>
      )}
      {time?.clash && <p className="hint warn">{`"${time.clash}" runs into it.`}</p>}
      {!past && (
        <>
          <span className="label">{time ? "Move it, within the same week" : "Open times"}</span>
          {slots === null && !failed && <p className="hint">Looking…</p>}
          {failed && <p className="hint">Couldn&apos;t look for open times. Pick one below.</p>}
          {slots?.length === 0 && (
            <p className="hint">
              No open evening or weekend stretch that long. Pick a time below and
              work will go around it.
            </p>
          )}
          <div className="slotlist">
            {slots?.slice(0, 5).map((s) => (
              <button
                key={s.start}
                className="btn ghost"
                type="button"
                disabled={busy}
                onClick={() =>
                  void put(`${dayKey(s.start, zone)}T${hhmm(minuteOfDay(s.start, zone))}`)
                }
              >
                {`${when(s.start, S.now, zone)} to ${clockTime(s.end, zone)}`}
              </button>
            ))}
          </div>
          <div className="row">
            <div>
              <label htmlFor="k-date">Or on</label>
              <input
                id="k-date"
                type="date"
                value={date}
                min={dayKey(S.now, zone)}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="k-time">at</label>
              <TimeSelect id="k-time" value={clock} onChange={setClock} />
            </div>
          </div>
        </>
      )}
      <div className="foot">
        {!past && (
          <button
            className="btn"
            type="button"
            disabled={busy || !date || !clock}
            onClick={() => void put(`${date}T${clock}`)}
          >
            {time ? "Move it here" : "Keep this time"}
          </button>
        )}
        {time && (
          <button className="btn danger" type="button" disabled={busy} onClick={() => void cancel()}>
            {past ? "It didn't happen" : `${person.name} cancelled`}
          </button>
        )}
        <button className="btn ghost" type="button" onClick={closeSheet}>
          Close
        </button>
      </div>
    </div>
  );
}
