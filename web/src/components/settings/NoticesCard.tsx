"use client";

import { useEffect, useState } from "react";
import { TimeSelect } from "@/components/ui/TimeSelect";
import { useAppState } from "@/contexts/StateContext";
import { api } from "@/lib/endpoints";
import { clockText } from "@/lib/format";
import { pushStatus, turnOff, turnOn, type PushStatus } from "@/lib/push";
import type { Settings, State } from "@/types/api";

const WHY: Partial<Record<PushStatus, string>> = {
  install:
    "On an iPhone or iPad, add Dayloop to your Home Screen first: tap Share, then Add to Home Screen, and open it from there.",
  insecure:
    "Notifications need an https:// address. If you open Dayloop over Tailscale, turn on HTTPS there and use its ts.net address.",
  blocked:
    "Notifications are blocked for Dayloop. Allow them in this device's settings, then come back.",
  unsupported: "This browser can't show notifications.",
};

/** Whether this browser is told things, and what it is told when. */
export function NoticesCard({ state: S }: { state: State }) {
  const { act, toast } = useAppState();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    pushStatus().then(
      (s) => current && setStatus(s),
      () => current && setStatus("unsupported")
    );
    return () => {
      current = false;
    };
  }, []);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      const result = await fn();
      if (done && result !== false) toast(done);
    } catch (e) {
      toast((e as Error).message);
    }
    setStatus(await pushStatus().catch(() => "unsupported" as const));
    setBusy(false);
  };
  const save = (change: Partial<Settings>) =>
    void act(() => api.settings.save(change), "Saved");
  const s = S.settings;
  // A saved time that is not one of the choices is still shown.
  const evenings = [
    ...new Set([
      ...["17:00", "18:00", "19:00", "20:00", "21:00", "22:00"],
      ...(s.eveningAt && s.eveningAt !== "work" ? [s.eveningAt] : []),
    ]),
  ].sort();

  return (
    <>
      <h2>Notifications</h2>
      <div className="card">
        {status !== null && WHY[status] && <p className="muted small">{WHY[status]}</p>}
        {status === "off" && (
          <button
            className="btn wide"
            type="button"
            disabled={busy}
            onClick={() => void run(turnOn, "Notifications are on")}
          >
            Turn on for this device
          </button>
        )}
        {status === "on" && (
          <div className="actions" style={{ marginTop: 0 }}>
            <button
              className="btn ghost"
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.notices.test(), "Sent. It should arrive in a moment")}
            >
              Send a test
            </button>
            <button
              className="btn ghost"
              type="button"
              disabled={busy}
              onClick={() => void run(turnOff, "Turned off on this device")}
            >
              Turn off here
            </button>
          </div>
        )}
        <div className="row">
          <div>
            <label htmlFor="n-morning">Morning brief</label>
            <TimeSelect
              id="n-morning"
              value={s.morningAt ?? ""}
              none="Never"
              onChange={(v) => save({ morningAt: v || null })}
            />
          </div>
          <div>
            <label htmlFor="n-evening">Close the day</label>
            <select
              id="n-evening"
              value={s.eveningAt ?? ""}
              onChange={(e) => save({ eveningAt: e.target.value || null })}
            >
              <option value="work">After work</option>
              {evenings.map((t) => (
                <option key={t} value={t}>
                  {clockText(t)}
                </option>
              ))}
              <option value="">Never</option>
            </select>
          </div>
        </div>
        <label htmlFor="n-week">Lay out the week, on Sunday</label>
        <TimeSelect
          id="n-week"
          value={s.weekAt ?? ""}
          none="Never"
          onChange={(v) => save({ weekAt: v || null })}
        />
        <label className="check" style={{ marginTop: "0.75rem" }}>
          <input
            type="checkbox"
            checked={s.alerts}
            onChange={(e) => save({ alerts: e.target.checked })}
          />
          Tell me when something is slipping
        </label>
        <p className="hint">
          A deadline that won&apos;t be met, an event running into time you kept for
          someone, a task that keeps coming off the plan. At most three a day, and
          none at night.
        </p>
      </div>
    </>
  );
}
