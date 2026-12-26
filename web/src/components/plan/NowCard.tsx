"use client";

import { BlockActions } from "@/components/plan/BlockActions";
import { clockTime, when } from "@/lib/format";
import { waitingNow } from "@/lib/week";
import type { State } from "@/types/api";

/** The block under way, and any that ended without being marked. */
export function NowCard({ state: S }: { state: State }) {
  const zone = S.settings.zone;
  return waitingNow(S).map(({ block, task }) => (
    <section key={block.id} className="nowcard">
      <p>
        {block.end <= S.now
          ? block.held
            ? `Dayloop was off. Did you do this, ${when(block.start, S.now, zone)}?`
            : "Did you do this?"
          : `Now, until ${clockTime(block.end, zone)}`}
      </p>
      <h2>{task.title}</h2>
      <BlockActions block={block} task={task} state={S} />
    </section>
  ));
}
