"use client";

import { useState } from "react";
import { useMarkBlock } from "@/components/plan/useMarkBlock";
import { useUi } from "@/contexts/UiContext";
import type { DoneInput } from "@/lib/endpoints";
import { dur } from "@/lib/format";
import {
  blockMinutes,
  laterChoices,
  MORE_AMOUNTS,
  partAmounts,
  type MarkMode,
} from "@/lib/mark";
import type { Block, State, Task } from "@/types/api";

/**
 * The questions a block can raise when it is marked. "finish": the block uses
 * up its task, so is the task done or does it need more time? "part": how
 * much of the block was done? "later": when should the work come back?
 * Every answer is one tap.
 */
export function MarkSheet({
  block,
  task,
  mode,
  state: S,
}: {
  block: Block;
  task: Task;
  mode: MarkMode;
  state: State;
}) {
  const { closeSheet } = useUi();
  const { done, skip } = useMarkBlock();
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState("");
  const [day, setDay] = useState("");
  const whole = blockMinutes(block);

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) closeSheet();
  };
  const finish = (how?: DoneInput) => void run(() => done(block, how));
  const putOff = (until?: string) => void run(() => skip(block, until));

  if (mode === "finish") {
    return (
      <div>
        <h2>Is it finished?</h2>
        <p className="hint">{`This block uses up the time you gave ${task.title}.`}</p>
        <button
          className="btn wide logwhole"
          type="button"
          disabled={busy}
          onClick={() => finish()}
        >
          Yes, finished
        </button>
        <p className="marklabel">No, it needs more time</p>
        <div className="amounts">
          {MORE_AMOUNTS.map((m) => (
            <button
              key={m}
              className="btn ghost"
              type="button"
              disabled={busy}
              onClick={() => finish({ moreMin: m })}
            >
              {dur(m)}
            </button>
          ))}
        </div>
        <p className="hint markfoot">
          This block counts as done either way. The extra time is planned like
          the rest of your work.
        </p>
      </div>
    );
  }

  if (mode === "part") {
    const amounts = partAmounts(block);
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          finish({ minutes: Number(custom) });
        }}
      >
        <h2>How much did you do?</h2>
        <p className="hint">{`${task.title}, ${dur(whole)} planned.`}</p>
        {amounts.length > 0 && (
          <div className="amounts markfirst">
            {amounts.map((m) => (
              <button
                key={m}
                className="btn ghost"
                type="button"
                disabled={busy}
                onClick={() => finish({ minutes: m })}
              >
                {dur(m)}
              </button>
            ))}
          </div>
        )}
        <label htmlFor="f-part">Another amount</label>
        <div className="logcustom">
          <div className="unit">
            <input
              id="f-part"
              name="minutes"
              type="number"
              inputMode="numeric"
              min={1}
              max={whole - 1}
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
        <p className="hint">
          That much counts as done. The rest is planned again, after this
          block would have ended.
        </p>
      </form>
    );
  }

  const habit = task.habitId
    ? S.habits.find((h) => h.id === task.habitId)
    : null;
  const { tomorrow, pickFrom } = laterChoices(habit, S.now, S.settings.zone);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        putOff(day);
      }}
    >
      <h2>When should it come back?</h2>
      <p className="hint">{task.title}</p>
      <button
        className="btn wide logwhole"
        type="button"
        disabled={busy}
        onClick={() => putOff()}
      >
        Later today
      </button>
      {tomorrow && (
        <button
          className="btn ghost wide markrow"
          type="button"
          disabled={busy}
          onClick={() => putOff(tomorrow)}
        >
          Tomorrow
        </button>
      )}
      {pickFrom && (
        <>
          <label htmlFor="f-until">Another day</label>
          <div className="logcustom">
            <input
              id="f-until"
              name="until"
              type="date"
              min={pickFrom}
              value={day}
              onChange={(e) => setDay(e.target.value)}
              required
            />
            <button className="btn" type="submit" disabled={busy}>
              Move
            </button>
          </div>
        </>
      )}
      <p className="hint">
        Later today means after this block would have ended, if your hours
        still have room. With another day, it is planned from that day on.
      </p>
    </form>
  );
}
