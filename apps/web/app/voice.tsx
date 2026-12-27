import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
import {
  browserSpeech,
  languages,
  type Language,
  type Session,
  type Transcript,
} from "./speech";

const subscribe = () => () => {};
function useBrowser() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

// One audio owner across all messages. Abort listening before starting playback.
let release: (() => void) | undefined;
export function silence() {
  const stop = release;
  release = undefined;
  stop?.();
}
function useAudioCleanup() {
  useEffect(() => {
    const hide = () => {
      if (document.hidden) silence();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") silence();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("keydown", escape);
    window.addEventListener("pagehide", silence);
    window.addEventListener("hashchange", silence);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("pagehide", silence);
      window.removeEventListener("hashchange", silence);
      silence();
    };
  }, []);
}

export function Voice({
  disabled,
  processing,
  onDraft,
  onActive,
  review,
}: {
  disabled: boolean;
  processing: boolean;
  onDraft: (value: Transcript) => void;
  onActive: (active: boolean) => void;
  review: boolean;
}) {
  const provider = useBrowser() ? browserSpeech(window) : undefined;
  const session = useRef<Session | null>(null);
  const [phase, setPhase] = useState<"idle" | "listening" | "pending">("idle");
  const [lang, language] = useState<Language>("en-IN");
  const [notice, report] = useState("");
  const press = useRef<number | null>(null);
  const active = phase !== "idle";
  useAudioCleanup();
  useEffect(() => {
    if (disabled) silence();
  }, [disabled]);
  function start() {
    if (!provider || disabled || session.current) return;
    silence();
    const finish = () => {
      if (release !== cancel) return;
      release = undefined;
      session.current = null;
      setPhase("idle");
      onActive(false);
    };
    const cancel = () => {
      const current = session.current;
      session.current = null;
      current?.cancel();
      setPhase("idle");
      onActive(false);
    };
    release = cancel;
    setPhase("listening");
    onActive(true);
    report("");
    try {
      const current = provider.start(lang, {
        pending: () => setPhase("pending"),
        final: (value) => {
          if (release !== cancel) return;
          finish();
          onDraft(value);
        },
        failed: (reason) => {
          if (release !== cancel) return;
          finish();
          report(reason);
        },
      });
      if (release === cancel) session.current = current;
    } catch {
      silence();
      report("Microphone unavailable. Type instead.");
    }
  }
  return (
    <div className="voice">
      {provider ? (
        <>
          <button
            type="button"
            className="micControl"
            disabled={disabled || phase === "pending"}
            aria-pressed={active}
            onPointerDown={(e) => {
              if (e.button !== 0 || active || !e.isPrimary) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              press.current = performance.now();
              start();
            }}
            onPointerUp={() => {
              if (
                press.current !== null &&
                performance.now() - press.current >= 350
              )
                session.current?.stop();
            }}
            onPointerCancel={() => {
              press.current = null;
              silence();
            }}
            onClick={(e) => {
              if (e.detail && press.current !== null) {
                press.current = null;
                return;
              }
              press.current = null;
              if (active) session.current?.stop();
              else start();
            }}
          >
            {active ? (
              <Square size={13} fill="currentColor" />
            ) : (
              <Mic size={16} />
            )}
            {phase === "listening"
              ? "Listening · Stop"
              : phase === "pending"
                ? "Transcribing…"
                : notice
                  ? "Retry dictation"
                  : "Dictate"}
          </button>
          {active ? (
            <button type="button" onClick={silence}>
              Cancel
            </button>
          ) : (
            <select
              aria-label="Dictation language"
              value={lang}
              onChange={(e) => {
                const choice = languages.find((l) => l === e.target.value);
                if (choice) {
                  language(choice);
                  report("");
                }
              }}
            >
              <option value="en-IN">English</option>
              <option value="hi-IN">हिन्दी</option>
              <option value="te-IN">తెలుగు</option>
            </select>
          )}
          <span role="status">
            {processing
              ? "Processing with Genie…"
              : active
                ? phase === "pending"
                  ? "Finishing transcript…"
                  : "Release after holding, or tap Stop."
                : notice ||
                  (review
                    ? "Review the transcript below before sending."
                    : "Tap or hold to talk. Your browser vendor may process audio.")}
          </span>
        </>
      ) : (
        <span role="status">
          {processing
            ? "Processing with Genie…"
            : "Voice input unavailable here. Type a message."}
        </span>
      )}
    </div>
  );
}

export function Speak({ text }: { text: string }) {
  const ready = useBrowser();
  const [mode, set] = useState<"idle" | "playing" | "done" | "failed">("idle");
  const owner = useRef<(() => void) | undefined>(undefined);
  useEffect(
    () => () => {
      if (owner.current && release === owner.current) silence();
    },
    [],
  );
  if (!ready || !window.speechSynthesis || !window.SpeechSynthesisUtterance)
    return null;
  function play() {
    silence();
    if (mode === "playing") return;
    const synth = window.speechSynthesis;
    const stop = () => {
      synth.cancel();
      set("done");
    };
    release = owner.current = stop;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = /\p{Script=Telugu}/u.test(text)
        ? "te-IN"
        : /\p{Script=Devanagari}/u.test(text)
          ? "hi-IN"
          : "en-IN";
      const finish = (ok: boolean) => {
        if (release === stop) {
          release = undefined;
          set(ok ? "done" : "failed");
        }
      };
      u.onend = () => finish(true);
      u.onerror = () => finish(false);
      set("playing");
      synth.speak(u);
    } catch {
      silence();
      set("failed");
    }
  }
  return (
    <button
      type="button"
      className="minor"
      aria-pressed={mode === "playing"}
      onClick={play}
    >
      <Volume2 size={14} />
      {mode === "playing"
        ? "Speaking · Stop reading"
        : mode === "idle"
          ? "Read aloud"
          : mode === "failed"
            ? "Playback unavailable · Retry"
            : "Replay"}
    </button>
  );
}
