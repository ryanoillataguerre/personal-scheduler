"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { api } from "@/lib/endpoints";
import type { State } from "@/types/api";

/** Something a toast offers to do, such as "Undo". */
export interface ToastAction {
  label: string;
  run: () => void;
}

interface StateContextType {
  /** The last state the server sent. Null until the first answer arrives. */
  state: State | null;
  /** Why the first load failed, if it did. */
  loadError: string | null;
  /** Ask the server for the current state. */
  refresh: () => Promise<void>;
  /**
   * Make a change: run the request, keep the state the server sends back, and
   * show `done` as a toast. A failure shows the server's message instead.
   * Resolves to whether it worked.
   */
  act: (change: () => Promise<State>, done?: string) => Promise<boolean>;
  /**
   * Show a short message at the bottom of the screen. With an action it stays
   * up longer and carries a button; tapping the button dismisses it.
   */
  toast: (message: string, action?: ToastAction) => void;
  toastMessage: string | null;
  toastAction: ToastAction | null;
}

const StateContext = createContext<StateContextType | undefined>(undefined);

const REFRESH_MS = 60_000;
const TOAST_MS = 3200;
const TOAST_ACTION_MS = 7000;

export function StateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<ToastAction | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Counts the changes made. A background refresh that was already on its way
  // when a change landed is out of date, and its answer is dropped.
  const changes = useRef(0);

  const toast = useCallback((message: string, action?: ToastAction) => {
    const hide = () => {
      clearTimeout(toastTimer.current);
      setToastMessage(null);
      setToastAction(null);
    };
    setToastMessage(message);
    setToastAction(
      action
        ? {
            label: action.label,
            run: () => {
              hide();
              action.run();
            },
          }
        : null
    );
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(
      hide,
      action ? TOAST_ACTION_MS : TOAST_MS
    );
  }, []);

  const refresh = useCallback(async () => {
    const before = changes.current;
    try {
      const fresh = await api.state.get();
      if (before !== changes.current) return;
      setState(fresh);
      setLoadError(null);
    } catch (e) {
      // After the first load, a failed refresh keeps showing what we have.
      setLoadError((e as Error).message);
    }
  }, []);

  const act = useCallback(
    async (change: () => Promise<State>, done?: string) => {
      try {
        const fresh = await change();
        changes.current++;
        setState(fresh);
        if (done) toast(done);
        return true;
      } catch (e) {
        toast((e as Error).message);
        return false;
      }
    },
    [toast]
  );

  // Load on arrival, then every minute and whenever the tab comes back into view.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is fetched, then set
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // A new account starts in the server's time zone, which is wrong for
  // someone who lives elsewhere. Send this browser's zone, once.
  const zoneSent = useRef(false);
  const zoneConfirmed = state?.settings.zoneConfirmed;
  useEffect(() => {
    if (zoneConfirmed !== false || zoneSent.current) return;
    zoneSent.current = true;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    api.settings.save({ zone }).then(
      (fresh) => {
        changes.current++;
        setState(fresh);
      },
      // Not worth a message. The zone can be set by hand in Settings.
      () => {}
    );
  }, [zoneConfirmed]);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  return (
    <StateContext.Provider
      value={{
        state,
        loadError,
        refresh,
        act,
        toast,
        toastMessage,
        toastAction,
      }}
    >
      {children}
    </StateContext.Provider>
  );
}

export function useAppState(): StateContextType {
  const context = useContext(StateContext);
  if (!context) {
    throw new Error("useAppState must be used inside a StateProvider");
  }
  return context;
}
