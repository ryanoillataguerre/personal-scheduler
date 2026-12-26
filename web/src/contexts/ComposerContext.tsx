"use client";

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from "react";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { landing, mergeFacts, toInput, type Chosen } from "@/lib/draft";
import { api } from "@/lib/endpoints";
import { dayKey, minuteOfDay } from "@/lib/format";
import { mayHoldMore, parseTask, type Facts } from "@/lib/parse";
import { blockNames } from "@/lib/wording";
import type { PlanPreview, ReadFacts, State, Task, TaskInput } from "@/types/api";

// What the rest of the screen needs from the line. It is kept apart from the
// line itself, which changes with every letter: whatever reads this is drawn
// again only when there is something new to draw.
interface DraftContextType {
  /** The plan with the draft in it. Null until the server has answered. */
  preview: PlanPreview | null;
  /** The task being changed, or null when the line is for a new one. */
  editing: Task | null;
  edit: (task: Task) => void;
}

// The line at the top of the main screen, and everything read from it. Only
// the line itself should use this: it changes with every letter.
interface ComposerContextType extends DraftContextType {
  text: string;
  setText: (text: string) => void;
  /** Put in what was said. It is always given to the model, if there is one. */
  setSpoken: (text: string) => void;
  /** The model is working on the line. */
  reading: boolean;
  /** What the chips were set to by hand. */
  chosen: Chosen;
  choose: (change: Chosen) => void;
  clear: () => void;
  facts: Facts | null;
  /** What would be saved. Null while there is nothing to save. */
  input: TaskInput | null;
  /** The preview is of the line as it was before the latest typing. */
  outdated: boolean;
  /** Why there is no preview, when the server refused the draft. */
  problem: string | null;
  save: () => Promise<boolean>;
  saving: boolean;
}

const ComposerContext = createContext<ComposerContextType | undefined>(undefined);
const DraftContext = createContext<DraftContextType | undefined>(undefined);

/** How long after the last letter the week shows where it lands: once the typing has stopped, not along the way. */
const PREVIEW_MS = 600;
/** The model is asked once the typing has stopped, not along the way. */
const READ_MS = 700;

/**
 * Read the line. While a task is being changed the line starts as its title,
 * and only what is typed after that is read for facts: a task called "Prep
 * for Friday" is not moved to Friday by being opened.
 */
function read(text: string, editing: Task | null, S: State): Facts | null {
  if (!text.trim()) return null;
  const zone = S.settings.zone;
  const clock = {
    today: dayKey(S.now, zone),
    minute: minuteOfDay(S.now, zone),
    blockNames: blockNames(S.hours),
  };
  if (editing && text.startsWith(editing.title)) {
    const f = parseTask(text.slice(editing.title.length), clock);
    return { ...f, title: `${editing.title} ${f.title}`.trim() };
  }
  return parseTask(text, clock);
}

export function ComposerProvider({ children }: { children: ReactNode }) {
  const { state: S, act, toast } = useAppState();
  const { tagFilter } = useUi();
  const [text, setLine] = useState("");
  const [chosen, setChosen] = useState<Chosen>({});
  const [editing, setEditing] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);
  const [spoken, setSpokenLine] = useState<string | null>(null);
  // What the model made of a line, or null if it failed. Good for that line only.
  const [model, setModel] = useState<{ text: string; facts: ReadFacts | null } | null>(null);
  const [answer, setAnswer] = useState<{
    key: string;
    preview: PlanPreview | null;
    problem: string | null;
  } | null>(null);
  const typedAt = useRef(0);

  const rules = useMemo(
    () => (S ? read(text, editing, S) : null),
    [S, text, editing]
  );
  // The rules are instant and handle the usual ways of putting it. The model
  // is asked when they leave words about time behind, or about speech, which
  // is looser. Never about a task being changed: its title is settled.
  const unsure =
    Boolean(S?.helpers.reader) &&
    !editing &&
    rules !== null &&
    (spoken === text || mayHoldMore(rules.title));
  const asked = model?.text === text;
  const reading = unsure && !asked;
  useEffect(() => {
    if (!reading) return;
    let stale = false;
    const timer = setTimeout(
      () => {
        api.helpers.read(text).then(
          (facts) => {
            if (!stale) setModel({ text, facts });
          },
          // Nothing is lost: what the rules read stands.
          () => {
            if (!stale) setModel({ text, facts: null });
          }
        );
      },
      spoken === text ? 0 : READ_MS
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [reading, text, spoken]);
  const answered = unsure && asked ? model.facts : null;
  const facts = useMemo(
    () => (rules && answered ? mergeFacts(rules, answered) : rules),
    [rules, answered]
  );
  const input = useMemo(
    () => (facts?.title ? toInput(facts, chosen, editing, tagFilter) : null),
    [facts, chosen, editing, tagFilter]
  );
  // A preview belongs to one draft on one plan. Anything else is out of date.
  const id = editing?.id;
  const key = input ? JSON.stringify([id, input, S?.plan.at]) : "";

  const current = !key || answer?.key === key;
  useEffect(() => {
    if (current) return;
    let stale = false;
    const timer = setTimeout(() => {
      const [, task] = JSON.parse(key) as [unknown, TaskInput];
      api.plan.preview(task, id).then(
        (preview) => {
          // Drawing the week gives way to a letter typed meanwhile.
          if (!stale) startTransition(() => setAnswer({ key, preview, problem: null }));
        },
        (e: Error) => {
          if (!stale) setAnswer({ key, preview: null, problem: e.message });
        }
      );
      // A chip, or a task opened from the list, is not typing: no wait.
    }, Math.max(0, typedAt.current + PREVIEW_MS - Date.now()));
    return () => {
      stale = true;
      clearTimeout(timer);
    };
    // The text is here so that every letter starts the wait again, also one
    // that changes nothing yet.
  }, [current, key, id, text]);

  // Until the next answer comes, the last one stays up: the week would
  // otherwise jump back and forth with every letter.
  const shown = key ? answer : null;

  const clear = useCallback(() => {
    setLine("");
    setChosen({});
    setEditing(null);
    setAnswer(null);
  }, []);

  const setText = useCallback(
    (next: string) => {
      typedAt.current = Date.now();
      setLine(next);
      if (!next && !editing) setChosen({});
    },
    [editing]
  );

  const setSpoken = useCallback((said: string) => {
    setSpokenLine(said);
    setLine(said);
    setChosen({});
    setEditing(null);
  }, []);

  const edit = useCallback((task: Task) => {
    setLine(task.title);
    setChosen({});
    setEditing(task);
    setAnswer(null);
  }, []);

  const save = async (): Promise<boolean> => {
    if (!input || !S) return false;
    setSaving(true);
    // Emptied at once, so the next thing can be typed while this one saves.
    clear();
    let fresh: State | undefined;
    const ok = await act(async () => {
      fresh = editing
        ? await api.tasks.update(editing.id, input)
        : await api.tasks.create(input);
      return fresh;
    });
    setSaving(false);
    if (!ok || !fresh) {
      // Put it back, unless something else has been typed since.
      setLine((now) => now || text);
      setChosen(chosen);
      setEditing((now) => now ?? editing);
      return false;
    }
    const known = new Set(S.tasks.map((t) => t.id));
    const task = editing
      ? fresh.tasks.find((t) => t.id === editing.id)
      : fresh.tasks.find((t) => !t.habitId && !known.has(t.id));
    const where = task
      ? landing(fresh, { task, blocks: fresh.blocks, plan: fresh.plan }).text
      : "";
    toast(
      `${editing ? "Saved" : "Added"}${where ? `. ${where}` : ""}`,
      task && !editing
        ? {
            label: "Undo",
            run: () => void act(() => api.tasks.remove(task.id), "Taken back"),
          }
        : undefined
    );
    return true;
  };

  const preview = shown?.preview ?? null;
  const draft = useMemo(
    () => ({ preview, editing, edit }),
    [preview, editing, edit]
  );

  return (
    <ComposerContext.Provider
      value={{
        text,
        setText,
        setSpoken,
        reading,
        chosen,
        choose: (change) => setChosen({ ...chosen, ...change }),
        ...draft,
        clear,
        facts,
        input,
        outdated: !current,
        problem: shown?.key === key ? (shown?.problem ?? null) : null,
        save,
        saving,
      }}
    >
      <DraftContext.Provider value={draft}>{children}</DraftContext.Provider>
    </ComposerContext.Provider>
  );
}

/** The draft as the rest of the screen needs it. Does not change while someone types. */
export function useDraft(): DraftContextType {
  const context = useContext(DraftContext);
  if (!context) {
    throw new Error("useDraft must be used inside a ComposerProvider");
  }
  return context;
}

/** The line itself. What uses this is drawn again with every letter. */
export function useComposer(): ComposerContextType {
  const context = useContext(ComposerContext);
  if (!context) {
    throw new Error("useComposer must be used inside a ComposerProvider");
  }
  return context;
}
