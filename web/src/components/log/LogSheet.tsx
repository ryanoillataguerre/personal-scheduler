"use client";

import { useState, FormEvent } from "react";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { dur } from "@/lib/format";
import {
  LOG_AMOUNTS,
  LOG_MAX_MIN,
  loggedBlock,
  logRest,
  logStanding,
  logTitle,
  logWhole,
  type LogTarget,
} from "@/lib/log";
import type { State } from "@/types/api";

/**
 * Logging time on a task or habit: work you did away from the plan, or ahead
 * of it. Tapping an amount logs it straight away, as just finished; the toast
 * that follows can take it back.
 */
export function LogSheet({
  target,
  state: S,
}: {
  target: LogTarget;
  state: State;
}) {
  const { act, toast } = useAppState();
  const { closeSheet } = useUi();
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const title = logTitle(target);
  const whole = logWhole(target);
  const rest = logRest(target);

  const log = async (minutes: number) => {
    setBusy(true);
    let fresh: State | undefined;
    const ok = await act(async () => {
      fresh =
        target.kind === "task"
          ? await api.tasks.log(target.task.id, minutes)
          : await api.habits.log(target.habit.id, minutes);
      return fresh;
    });
    setBusy(false);
    if (!ok || !fresh) return;
    closeSheet();
    const block = loggedBlock(target, S, fresh);
    toast(
      `Logged ${dur(minutes)} of ${title}`,
      block && {
        label: "Undo",
        run: () => void act(() => api.blocks.undo(block.id), "Taken back"),
      }
    );
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void log(Number(custom));
  };

  return (
    <form onSubmit={submit}>
      <h2>Log time</h2>
      <p className="hint">{`${title}. ${logStanding(target, S)}`}</p>
      {whole && (
        <button
          className="btn wide logwhole"
          type="button"
          disabled={busy}
          onClick={() => void log(whole.minutes)}
        >
          {whole.label}
        </button>
      )}
      <div className="amounts">
        {LOG_AMOUNTS.map((m) => (
          <button
            key={m}
            className="btn ghost"
            type="button"
            disabled={busy}
            onClick={() => void log(m)}
          >
            {dur(m)}
          </button>
        ))}
      </div>
      <label htmlFor="f-log">Another amount</label>
      <div className="logcustom">
        <div className="unit">
          <input
            id="f-log"
            name="minutes"
            type="number"
            inputMode="numeric"
            min={1}
            max={LOG_MAX_MIN}
            step={1}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            required
          />
          <span>min</span>
        </div>
        <button className="btn" type="submit" disabled={busy}>
          Log
        </button>
      </div>
      {rest && (
        <button
          className="link logrest"
          type="button"
          disabled={busy}
          onClick={() => void log(rest.minutes)}
        >
          {rest.label}
        </button>
      )}
      <p className="hint">
        It counts as just finished and shows on your plan as done. Whatever is
        left is planned again around it.
      </p>
    </form>
  );
}
