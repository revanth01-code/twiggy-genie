import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "./api";
import { capabilities, recorder, type Vendor, type Reading } from "./recording";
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
  api,
  disabled,
  processing,
  onDraft,
  onActive,
  review,
}: {
  api: Api;
  disabled: boolean;
  processing: boolean;
  onDraft: (value: Transcript) => void;
  onActive: (active: boolean) => void;
  review: boolean;
}) {
  const browser = useBrowser() ? browserSpeech(window) : undefined;
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [choice, choose] = useState("sarvam");
  const [checked, setChecked] = useState(false);
  const [level, setLevel] = useState(0);
  const [rows, compare] = useState<Reading[]>([]);
  useEffect(() => {
    if (
      !window.MediaRecorder ||
      !window.AudioContext ||
      !window.OfflineAudioContext ||
      !navigator.mediaDevices
    ) {
      setChecked(true);
      return;
    }
    const abort = new AbortController();
    void api
      .get("speech", capabilities, "GET", undefined, abort.signal)
      .then(({ providers }) => {
        if (!abort.signal.aborted) setVendors(providers);
      })
      .catch(() => {})
      .finally(()=>{if(!abort.signal.aborted)setChecked(true)});
    return () => abort.abort();
  }, [api]);
  const session = useRef<Session | null>(null);
  const [phase, setPhase] = useState<
    "idle" | "opening" | "listening" | "pending"
  >("idle");
  const [lang, language] = useState<Language>("en-IN");
  const [notice, report] = useState("");
  const press = useRef<number | null>(null);
  const active = phase !== "idle";
  useAudioCleanup();
  useEffect(() => {
    if (disabled) silence();
  }, [disabled]);
  const missingSarvam=checked && !vendors.includes("sarvam");
  const selected=choice==="sarvam" && missingSarvam ? (browser?"browser":vendors[0]) : choice;
  const targets = vendors.filter(
    (p) => selected === "compare" || selected === p,
  );
  const provider = targets.length
    ? recorder(api, targets, setLevel, compare, () => setPhase("listening"))
    : browser;
  function start() {
    if (!checked || !provider || disabled || session.current) return;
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
    setPhase(targets.length ? "opening" : "listening");
    compare([]);
    setLevel(0);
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
        failed: (reason, providerFailure) => {
          if (release !== cancel) return;
          finish();
          if(selected==="sarvam" && browser && providerFailure){
            choose("browser");
            report("Sarvam did not return a transcript. Browser selected for your next recording. Your browser vendor may process audio.");
          }else report(reason);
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
            disabled={disabled || !checked || phase === "pending"}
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
            {phase === "opening"
              ? "Opening mic…"
              : phase === "listening"
                ? "Listening · Stop"
                : phase === "pending"
                  ? "Transcribing…"
                  : notice
                    ? "Retry dictation"
                    : "Dictate"}
          </button>
          {checked && !active && (
            <select
              aria-label="Speech provider"
              value={selected}
              onChange={(e) => {
                choose(e.target.value);
                compare([]);
                report("");
              }}
            >
              {vendors.includes("sarvam") && <option value="sarvam">Sarvam</option>}
              {browser && <option value="browser">Browser</option>}
              {vendors.includes("groq") && <option value="groq">Groq Whisper</option>}
              {vendors.length === 2 && (
                <option value="compare">Compare both</option>
              )}
            </select>
          )}
          {targets.length > 0 && phase === "listening" && (
            <meter aria-label="Microphone level" value={level} max={1} />
          )}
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
          {missingSarvam && selected==="browser" && !active && <span>Sarvam unavailable for this account or device. Using Browser dictation.</span>}
          {targets.length > 0 && !active && (
            <span>
              Audio goes to {targets.join(" and ")} for transcription. Provider
              charges may apply. Stop to upload or cancel to discard.
            </span>
          )}
          {rows.length > 0 && (
            <div className="speechComparison">
              {rows.map((r) => (
                <p key={r.provider}>
                  <strong>{r.provider}</strong>{" "}
                  {r.text ? (
                    <>
                      {r.latencyMs} ms ·{" "}
                      {((r.durationMs ?? 0) / 1000).toFixed(1)} s<br />
                      {r.text}
                    </>
                  ) : (
                    "Unavailable"
                  )}
                </p>
              ))}
              Review the first available transcript in the editor.
            </div>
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
                    : targets.length
                      ? "Tap or hold to talk · 28 seconds max."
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
