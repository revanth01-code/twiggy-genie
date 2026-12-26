"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import styles from "./page.module.css";

export function Snippet({ label, value }: { label: string; value: string }) {
  const [state, set] = useState<"ready" | "copied" | "manual">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      set("copied");
    } catch {
      set("manual");
    }
  }
  return (
    <div className={styles.snippet}>
      <div className="row">
        <strong>{label}</strong>
        <button
          type="button"
          aria-label={"Copy " + label}
          onClick={copy}
          onBlur={() => set("ready")}
        >
          {state === "copied" ? <Check size={16} /> : <Copy size={16} />}
          <span aria-live="polite">
            {state === "copied" ? "Copied" : "Copy"}
          </span>
        </button>
      </div>
      <pre>
        <code>{value}</code>
      </pre>
      {state === "manual" && (
        <p role="status">
          Clipboard unavailable. Select the text to copy it manually.
        </p>
      )}
    </div>
  );
}
