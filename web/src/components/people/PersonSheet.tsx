"use client";

import { useState, FormEvent } from "react";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { dur } from "@/lib/format";
import { rhythmText } from "@/lib/people";
import type { Person, PersonInput } from "@/types/api";

/** How often, as one menu: "times/weeks". */
const RHYTHMS = [
  ...[5, 4, 3, 2, 1].map((times) => ({ times, weeks: 1 })),
  ...[2, 3, 4, 6, 8, 12].map((weeks) => ({ times: 1, weeks })),
];
const LENGTHS = [30, 60, 90, 120, 180, 240, 300];

/** The form for someone new or already on the list. */
export function PersonSheet({ person }: { person: Person | null }) {
  const { act } = useAppState();
  const { closeSheet } = useUi();
  const [name, setName] = useState(person?.name ?? "");
  const [rhythm, setRhythm] = useState(`${person?.times ?? 1}/${person?.weeks ?? 3}`);
  const [sessionMin, setSessionMin] = useState(person?.sessionMin ?? 120);
  const [busy, setBusy] = useState(false);

  const submit = async (change: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await change();
    setBusy(false);
    if (ok) closeSheet();
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const [times, weeks] = rhythm.split("/").map(Number);
    const body: PersonInput = { name, times, weeks, sessionMin };
    void submit(() =>
      person
        ? act(() => api.people.update(person.id, body), "Saved")
        : act(() => api.people.create(body), "Added")
    );
  };
  // Keep a rhythm or length the menus do not list.
  const rhythms = [...RHYTHMS];
  if (person && !rhythms.some((r) => r.times === person.times && r.weeks === person.weeks)) {
    rhythms.push({ times: person.times, weeks: person.weeks });
  }
  const lengths = [...new Set([...LENGTHS, sessionMin])].sort((a, b) => a - b);

  return (
    <form onSubmit={save}>
      <h2>{person ? person.name : "Someone to keep up with"}</h2>
      <label htmlFor="p-name">Name</label>
      <input
        id="p-name"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={60}
        required
        autoComplete="off"
        data-autofocus={person ? undefined : ""}
      />
      <p className="hint">
        A calendar event with this name in its title counts as seeing them.
      </p>
      <div className="row">
        <div>
          <label htmlFor="p-rhythm">How often</label>
          <select id="p-rhythm" value={rhythm} onChange={(e) => setRhythm(e.target.value)}>
            {rhythms.map((r) => (
              <option key={`${r.times}/${r.weeks}`} value={`${r.times}/${r.weeks}`}>
                {rhythmText(r)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="p-length">Time to keep</label>
          <select
            id="p-length"
            value={sessionMin}
            onChange={(e) => setSessionMin(Number(e.target.value))}
          >
            {lengths.map((m) => (
              <option key={m} value={m}>
                {dur(m)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="foot">
        <button className="btn" type="submit" disabled={busy}>
          {person ? "Save changes" : "Add"}
        </button>
        {person && (
          <button
            className="btn danger"
            type="button"
            disabled={busy}
            onClick={() => {
              if (!confirm(`Take ${person.name} off the list? Time kept for them is given up.`)) return;
              void submit(() => act(() => api.people.remove(person.id), "Removed"));
            }}
          >
            Remove
          </button>
        )}
        <button className="btn ghost" type="button" onClick={closeSheet}>
          Cancel
        </button>
      </div>
    </form>
  );
}
