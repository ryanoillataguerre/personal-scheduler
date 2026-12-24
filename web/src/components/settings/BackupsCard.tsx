"use client";

import { when } from "@/lib/format";
import type { BackupStatus, State } from "@/types/api";

/**
 * The Backups card on the Settings page. Backups are about the server and not
 * about one person's plan, so the server only sends them to its owner, and
 * this is only drawn for them.
 */
export function BackupsCard({
  backup,
  state: S,
  onBackup,
}: {
  backup: BackupStatus;
  state: State;
  onBackup: () => void;
}) {
  const last = backup.last
    ? `Last backup ${when(backup.last.at, S.now, S.settings.zone)}.`
    : "No backup yet.";
  return (
    <>
      <h2>Backups</h2>
      <div className="card">
        <p>
          {`${last} A full copy of everyone's data is saved every 24 hours, and the newest ${backup.keep} are kept.`}
        </p>
        <p className="small muted">
          {backup.dir === "/backups" ? (
            <>
              {"Saved on the server in the "}
              <code>backups</code>
              {" folder next to "}
              <code>docker-compose.yml</code>
            </>
          ) : (
            <>
              {"Saved on the server in "}
              <code>{backup.dir}</code>
            </>
          )}
          {". Each copy holds every account's data and calendar access, so keep them private."}
        </p>
        <button className="btn ghost" type="button" onClick={onBackup}>
          Back up now
        </button>
      </div>
    </>
  );
}
