"use client";

import { useAppState } from "@/contexts/StateContext";
import { api, type DoneInput } from "@/lib/endpoints";
import { dur, fullDate } from "@/lib/format";
import type { Block } from "@/types/api";

/**
 * Marking a block from the main screen or the sheet it opens. Done keeps the
 * block's id, so its toast can take it back: the minutes come off the task
 * and the time is planned again.
 */
export function useMarkBlock() {
  const { act, toast } = useAppState();

  const done = async (block: Block, how?: DoneInput): Promise<boolean> => {
    const ok = await act(() => api.blocks.done(block.id, how));
    if (ok) {
      const said = how?.minutes
        ? `Logged ${dur(how.minutes)}. The rest is planned again.`
        : how?.moreMin
          ? `Done, with ${dur(how.moreMin)} more to plan`
          : "Done";
      toast(said, {
        label: "Undo",
        run: () => void act(() => api.blocks.undo(block.id), "Taken back"),
      });
    }
    return ok;
  };

  const skip = (block: Block, until?: string): Promise<boolean> =>
    act(
      () => api.blocks.skip(block.id, until),
      until ? `Moved to ${fullDate(until)}` : "Moved to a later slot"
    );

  return { done, skip };
}
