"use client";

import { useState, FormEvent } from "react";
import { AccountCard } from "@/components/settings/AccountCard";
import { BackupsCard } from "@/components/settings/BackupsCard";
import { InvitesCard } from "@/components/settings/InvitesCard";
import { CalendarsCard } from "@/components/settings/CalendarsCard";
import { GoogleCard } from "@/components/settings/GoogleCard";
import { NoticesCard } from "@/components/settings/NoticesCard";
import {
  PlanningCard,
  PlanningFields,
} from "@/components/settings/PlanningCard";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { api } from "@/lib/endpoints";
import { when } from "@/lib/format";
import type { Settings, State } from "@/types/api";

/** What the form shows for the settings as saved. */
const savedFields = (s: Settings): PlanningFields => ({
  graceMin: String(s.graceMin),
  bufferMin: String(s.bufferMin),
  horizonDays: String(s.horizonDays),
  deadlineCushionHours: String(s.deadlineCushionHours),
  reminderMin: s.reminderMin === null ? "" : String(s.reminderMin),
  zone: s.zone,
});

/** The busy calendars as saved, in the values the checkboxes use. */
const savedCalendars = (S: State): string[] =>
  S.google.calendars
    .filter(
      (c) =>
        S.settings.busyCalendars.includes(c.id) ||
        (c.primary && S.settings.busyCalendars.includes("primary"))
    )
    .map((c) => (c.primary ? "primary" : c.id));

/** The Settings page. */
export default function SettingsPage() {
  const { state: S, act } = useAppState();
  // Only what has been edited is kept here. Everything else shows the saved
  // value, so a refresh in the background never overwrites what is being typed.
  const [edited, setEdited] = useState<Partial<PlanningFields>>({});
  const [calendars, setCalendars] = useState<string[] | null>(null);

  if (!S) return <Unreachable />;

  const fields = { ...savedFields(S.settings), ...edited };
  const busy = calendars ?? savedCalendars(S);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const body: Partial<Settings> = {
      graceMin: Number(fields.graceMin),
      bufferMin: Number(fields.bufferMin),
      horizonDays: Number(fields.horizonDays),
      deadlineCushionHours: Number(fields.deadlineCushionHours),
      reminderMin: fields.reminderMin === "" ? null : Number(fields.reminderMin),
      zone: fields.zone.trim(),
    };
    if (S.google.connected && S.google.calendars.length) {
      body.busyCalendars = busy;
    }
    const ok = await act(
      () => api.settings.save(body),
      "Settings saved and plan updated"
    );
    if (ok) {
      setEdited({});
      setCalendars(null);
    }
  };

  const disconnect = () => {
    const sure = confirm(
      "Disconnect Google Calendar? Events already on the calendar stay there, and you stay signed in."
    );
    if (sure) void act(() => api.google.disconnect(), "Disconnected");
  };

  return (
    <>
      <h1>Settings</h1>
      <p className="sub">
        {`Last planned ${S.plan.at ? when(S.plan.at, S.now, S.settings.zone) : "never"}.`}
      </p>
      <CalendarsCard state={S} />
      <NoticesCard state={S} />
      <form id="settings" onSubmit={save}>
        <GoogleCard
          state={S}
          calendars={busy}
          onCalendars={setCalendars}
          onDisconnect={disconnect}
        />
        <PlanningCard
          fields={fields}
          onChange={(change) => setEdited({ ...edited, ...change })}
        />
        <button className="btn wide" type="submit">
          Save settings
        </button>
      </form>
      <p style={{ marginTop: ".75rem" }}>
        <button
          className="btn ghost wide"
          type="button"
          onClick={() => act(() => api.plan.replan(), "Plan updated")}
        >
          Replan now
        </button>
      </p>
      <AccountCard state={S} />
      {S.me.isOwner && <InvitesCard state={S} />}
      {S.backup && (
        <BackupsCard
          backup={S.backup}
          state={S}
          onBackup={() => act(() => api.backups.create(), "Backed up")}
        />
      )}
    </>
  );
}
