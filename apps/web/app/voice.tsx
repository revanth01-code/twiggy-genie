import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Mic, Square, Volume2 } from "lucide-react";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type Browser = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
const subscribe = () => () => {};
function useBrowser() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
export function Voice({
  write,
  disabled,
}: {
  write: Dispatch<SetStateAction<string>>;
  disabled: boolean;
}) {
  const browser = useBrowser() ? (window as Browser) : undefined;
  const Recognition =
    browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition;
  const ref = useRef<Recognition | null>(null);
  const [listening, set] = useState(false),
    [lang, language] = useState("en-IN"),
    [notice, report] = useState("");
  useEffect(() => {
    const abort = () => {
      const r = ref.current;
      ref.current = null;
      r?.abort();
    };
    const hide = () => {
      if (document.hidden) {
        abort();
        set(false);
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      abort();
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  useEffect(() => {
    if (disabled && ref.current) {
      const current = ref.current;
      ref.current = null;
      current.abort();
      set(false);
    }
  }, [disabled]);
  function toggle() {
    if (ref.current) {
      ref.current.stop();
      return;
    }
    if (!Recognition) return;
    try {
      const r = new Recognition();
      ref.current = r;
      r.lang = lang;
      r.continuous = false;
      r.interimResults = false;
      r.onresult = (e) => {
        if (ref.current !== r) return;
        const words = e.results[0]?.[0]?.transcript.trim();
        if (words)
          write((draft) => (draft + " " + words).trim().slice(0, 4000));
        report(
          words
            ? "Review and edit before sending."
            : "No speech detected. Try again or type.",
        );
      };
      r.onerror = (e) => {
        if (ref.current !== r) return;
        report(
          e.error === "not-allowed"
            ? "Microphone permission denied. You can still type."
            : "Unable to hear you. Try again or type.",
        );
        ref.current = null;
        set(false);
      };
      r.onend = () => {
        if (ref.current === r) {
          ref.current = null;
          set(false);
        }
      };
      window.speechSynthesis?.cancel();
      r.start();
      set(true);
      report("");
    } catch {
      ref.current = null;
      set(false);
      report("Microphone unavailable. You can still type.");
    }
  }
  return (
    <div className="voice">
      {Recognition ? (
        <>
          <button
            type="button"
            disabled={disabled && !listening}
            onClick={toggle}
            aria-pressed={listening}
          >
            {listening ? <Square size={15} /> : <Mic size={16} />}
            {listening ? "Listening · Stop" : "Dictate"}
          </button>
          <select
            aria-label="Dictation language"
            disabled={listening}
            value={lang}
            onChange={(e) => language(e.target.value)}
          >
            <option value="en-IN">English</option>
            <option value="hi-IN">हिन्दी</option>
          </select>
          <span role="status">
            {notice || "Your browser or its vendor may process audio."}
          </span>
        </>
      ) : (
        <span>Voice input unavailable here. Type a message.</span>
      )}
    </div>
  );
}
export function Speak({ text }: { text: string }) {
  const browser = useBrowser();
  const [playing, set] = useState(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(
    () => () => {
      if (current.current) window.speechSynthesis?.cancel();
    },
    [],
  );
  if (!browser || !window.speechSynthesis || !window.SpeechSynthesisUtterance)
    return null;
  return (
    <button
      className="minor"
      onClick={() => {
        const synth = window.speechSynthesis;
        synth.cancel();
        if (playing) {
          current.current = null;
          set(false);
          return;
        }
        const u = new SpeechSynthesisUtterance(text);
        current.current = u;
        u.lang = /[\u0900-\u097f]/.test(text) ? "hi-IN" : "en-IN";
        u.onend = u.onerror = () => {
          if (current.current === u) {
            set(false);
            current.current = null;
          }
        };
        set(true);
        synth.speak(u);
      }}
    >
      <Volume2 size={14} />
      {playing ? "Stop reading" : "Read aloud"}
    </button>
  );
}
