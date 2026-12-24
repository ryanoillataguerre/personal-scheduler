"use client";

import { useEffect, useRef, useState } from "react";
import { useAppState } from "@/contexts/StateContext";
import { api } from "@/lib/endpoints";

/** A task takes seconds to say. This is for a recording someone forgot about. */
const LIMIT_S = 90;

/** Turns what goes wrong with a microphone into what to do about it. */
function micProblem(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") {
    return "Dayloop isn't allowed to use the microphone. Allow it in your browser's settings for this site.";
  }
  if (name === "NotFoundError") return "No microphone found.";
  return "The microphone couldn't be started.";
}

/**
 * Say a task instead of typing it. One press starts recording, the next stops
 * it, and the words land in the line to be checked before they are saved.
 */
export function VoiceButton({ onText }: { onText: (text: string) => void }) {
  const { toast } = useAppState();
  const [phase, setPhase] = useState<"idle" | "starting" | "on" | "working">("idle");
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);

  useEffect(() => {
    if (phase !== "on") return;
    const timer = setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= LIMIT_S) recorder.current?.stop();
        return s + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Leaving the page lets go of the microphone.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      const r = recorder.current;
      if (r && r.state !== "inactive") r.stop();
    };
  }, []);

  const send = async (recording: Blob) => {
    setPhase("working");
    try {
      const { text } = await api.helpers.voice(recording);
      if (gone.current) return;
      if (text) onText(text);
      else toast("Nothing was heard. Try again, closer to the microphone.");
    } catch (e) {
      if (!gone.current) toast((e as Error).message);
    }
    if (!gone.current) setPhase("idle");
  };

  const start = async () => {
    // Browsers offer the microphone over https and on localhost only.
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      return toast("This browser can't record here. Open Dayloop at its https address.");
    }
    setPhase("starting");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mic = stream;
      const letGo = () => mic.getTracks().forEach((t) => t.stop());
      if (gone.current) return letGo();
      const r = new MediaRecorder(mic);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = () => {
        letGo();
        recorder.current = null;
        if (gone.current) return;
        void send(new Blob(parts, { type: r.mimeType || "audio/webm" }));
      };
      recorder.current = r;
      r.start();
      setSeconds(0);
      setPhase("on");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      setPhase("idle");
      toast(micProblem(e));
    }
  };

  if (phase === "on") {
    return (
      <button className="mic on" type="button" onClick={() => recorder.current?.stop()}>
        {`Stop ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
      </button>
    );
  }
  return (
    <button
      className="mic"
      type="button"
      aria-label="Say it"
      title="Say it"
      disabled={phase !== "idle"}
      onClick={() => void start()}
    >
      {phase === "working" ? (
        "Writing…"
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
        </svg>
      )}
    </button>
  );
}
