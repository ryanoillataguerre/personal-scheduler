"use client";

import { useState } from "react";
import { useAppState } from "@/contexts/StateContext";
import { useComposer } from "@/contexts/ComposerContext";
import { api } from "@/lib/endpoints";
import { dur } from "@/lib/format";
import type { State, Task } from "@/types/api";

/** A task that keeps coming off the plan, and what could be done about it. */
export function StuckNotice({ task: t }: { task: Task }) {
  const { act } = useAppState();
  const { edit } = useComposer();
  const [busy, setBusy] = useState(false);
  const run = async (change: () => Promise<State>, done: string) => {
    setBusy(true);
    await act(change, done);
    setBusy(false);
  };
  return (
    <div className="notice">
      {`${t.title} has come off the plan ${t.missedCount} times.`}
      <div className="stuck">
        {t.minChunkMin > 15 && (
          <button
            className="inline"
            type="button"
            disabled={busy}
            onClick={() => void run(() => api.tasks.retry(t.id, true), "Smaller pieces from now on")}
          >
            {`Pieces shorter than ${dur(t.minChunkMin)}`}
          </button>
        )}
        <button className="inline" type="button" disabled={busy} onClick={() => edit(t)}>
          Change it
        </button>
        <button
          className="inline"
          type="button"
          disabled={busy}
          onClick={() => void run(() => api.tasks.retry(t.id), "It stays on the plan")}
        >
          Keep trying
        </button>
        <button
          className="inline"
          type="button"
          disabled={busy}
          onClick={() => {
            if (confirm(`Let go of "${t.title}"? It is deleted.`)) {
              void run(() => api.tasks.remove(t.id), "Let go");
            }
          }}
        >
          Let it go
        </button>
      </div>
    </div>
  );
}
