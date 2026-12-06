"use client";

import { FormEvent, useEffect, useState } from "react";
import { useAppState } from "@/contexts/StateContext";
import { api } from "@/lib/endpoints";
import { when } from "@/lib/format";
import type { Invite, Member, State } from "@/types/api";

/**
 * The People card on the Settings tab: who has an account, and which
 * addresses may make one. Only the owner of the server sees it, and the
 * server refuses these calls from anyone else.
 */
export function InvitesCard({ state: S }: { state: State }) {
  const { toast } = useAppState();
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [email, setEmail] = useState("");

  useEffect(() => {
    let current = true;
    Promise.all([api.invites.list(), api.members.list()]).then(
      ([i, m]) => {
        if (!current) return;
        setInvites(i);
        setMembers(m);
      },
      (e) => toast((e as Error).message)
    );
    return () => {
      current = false;
    };
  }, [toast]);

  /** Make a change and keep the list the server answers with. */
  const change = async <T,>(
    request: () => Promise<T>,
    keep: (list: T) => void,
    done: string
  ) => {
    try {
      keep(await request());
      toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!address) return;
    const ok = await change(
      () => api.invites.add(address),
      setInvites,
      `${address.toLowerCase()} can now sign in`
    );
    if (ok) setEmail("");
  };

  const removeMember = async (m: Member) => {
    const name = m.email ?? "this person";
    const sure = confirm(
      `Remove ${name} and all their data? Their tasks, habits, hours and history are deleted for good, and they are signed out.\n\nThe Dayloop calendar stays in their Google or Microsoft account.`
    );
    if (!sure) return;
    const ok = await change(
      () => api.members.remove(m.id),
      setMembers,
      `${name} removed`
    );
    // Their invite went with them.
    if (ok) setInvites(await api.invites.list().catch(() => invites));
  };

  const waiting = (invites ?? []).filter((i) => !i.acceptedAt);

  return (
    <>
      <h2>People</h2>
      <div className="card">
        <p>
          Only the addresses you add here can sign in, with Google or
          Microsoft. Each person gets their own tasks, hours and calendar.
          Nobody sees anyone else&apos;s.
        </p>
        <form className="tagadd" onSubmit={add}>
          <input
            type="text"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Address to invite"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="btn" type="submit">
            Invite
          </button>
        </form>
        <p className="hint">
          Use the address of the Google or Microsoft account they will sign in
          with, such as name@gmail.com or name@outlook.com. Dayloop sends no
          email: tell them yourself, and give them the link.
        </p>

        {waiting.length > 0 && (
          <>
            <span className="label">Invited, not signed in yet</span>
            <ul className="people">
              {waiting.map((i) => (
                <li key={i.id}>
                  <div>{i.email}</div>
                  <button
                    className="link"
                    type="button"
                    onClick={() =>
                      change(
                        () => api.invites.remove(i.id),
                        setInvites,
                        "Invite taken back"
                      )
                    }
                  >
                    Take back
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {members && (
          <>
            <span className="label">Accounts</span>
            <ul className="people">
              {members.map((m) => (
                <li key={m.id}>
                  <div>
                    {m.email ?? m.displayName ?? "No address"}
                    <div className="small muted">
                      {m.isOwner
                        ? "You"
                        : m.lastSeenAt
                          ? `Last here ${when(m.lastSeenAt, S.now, S.settings.zone)}`
                          : "Not signed in anywhere"}
                    </div>
                  </div>
                  {!m.isOwner && (
                    <button
                      className="link"
                      type="button"
                      onClick={() => removeMember(m)}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
