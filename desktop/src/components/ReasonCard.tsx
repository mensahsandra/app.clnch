import { useEffect, useRef, useState } from "react";
import { isOpportunityCapture, previewText } from "../lib/rules";
import type { PendingCapture } from "../lib/types";
import type { DesktopSuggestion } from "../lib/extract";

const AUTO_DISMISS_MS = 20_000;

interface ReasonCardProps {
  pending: PendingCapture;
  saving: boolean;
  error: string | null;
  onSave: (reason: string) => void;
  onSkip: () => void;
  signedIn: boolean;
  evaluating: boolean;
  onEvaluate?: (reason: string) => void;
  suggestion?: DesktopSuggestion | null;
  alreadySaved?: boolean;
  extracting?: boolean;
}

export default function ReasonCard({
  pending,
  saving,
  error,
  onSave,
  onSkip,
  signedIn,
  evaluating,
  onEvaluate,
  suggestion,
  alreadySaved,
  extracting,
}: ReasonCardProps) {
  const canEvaluate =
    Boolean(onEvaluate) &&
    isOpportunityCapture(pending.classification, pending.content);
  const [reason, setReason] = useState(pending.classification.suggestedReason);
  const [remaining, setRemaining] = useState(AUTO_DISMISS_MS);
  const inputRef = useRef<HTMLInputElement>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    setReason(pending.classification.suggestedReason);
    setRemaining(AUTO_DISMISS_MS);
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [pending]);

  useEffect(() => {
    if (pending.persistUntilDecision) {
      setRemaining(AUTO_DISMISS_MS);
      return;
    }
    const started = Date.now();
    const tick = window.setInterval(() => {
      if (pausedRef.current) return;
      const left = AUTO_DISMISS_MS - (Date.now() - started);
      if (left <= 0) {
        window.clearInterval(tick);
        onSkip();
        return;
      }
      setRemaining(left);
    }, 200);
    return () => window.clearInterval(tick);
  }, [pending, onSkip]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onSkip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);

  const seconds = Math.ceil(remaining / 1000);

  return (
    <section
      className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 shadow-lg"
      onMouseEnter={() => {
        pausedRef.current = true;
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--muted)]">
          Source · {pending.source}
          {pending.windowTitle ? ` · ${pending.windowTitle}` : ""}
        </p>
        <span className="text-[11px] text-[var(--muted)]">
          {pending.persistUntilDecision ? "Needs your decision" : `${seconds}s`}
        </span>
      </div>
      {pending.capturedAt && (
        <p className="mb-1 text-[11px] text-[var(--muted)]">
          {pending.appName ? `${pending.appName} · ` : ""}
          {new Date(pending.capturedAt).toLocaleString()}
          {pending.sourceUrl ? ` · ${pending.sourceUrl}` : ""}
        </p>
      )}
      {pending.thumbnailDataUrl && (
        <img
          src={pending.thumbnailDataUrl}
          alt="Captured window thumbnail"
          className="mb-2 max-h-20 w-full rounded-md border border-[var(--border)] object-cover"
        />
      )}
      <p className="mb-2 max-h-24 overflow-auto text-sm leading-5 text-[var(--text)]">
        {previewText(pending.content, pending.source === "screen" ? 420 : 180)}
      </p>
      {pending.classification.tags.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {pending.classification.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--muted)]"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
      {extracting && (
        <p className="mb-2 text-[11px] text-[var(--muted)]">Drafting suggested opportunity fields…</p>
      )}
      {alreadySaved && (
        <p className="mb-2 rounded-md border border-[var(--border)] px-2 py-1 text-xs">already saved</p>
      )}
      {suggestion && !alreadySaved && (
        <div className="mb-2 rounded-md border border-[var(--border)] p-2 text-xs">
          <p className="font-medium">Suggested · not saved to Opportunities</p>
          <p>{suggestion.organisation} — {suggestion.programme}</p>
          <p className="text-[var(--muted)]">
            Interested · deadline {suggestion.date || "not found"} · unverified
          </p>
        </div>
      )}
      <label className="mb-1 block text-[11px] text-[var(--muted)]" htmlFor="clnch-reason">
        Why are you saving this?
      </label>
      <input
        id="clnch-reason"
        ref={inputRef}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        onFocus={() => {
          pausedRef.current = true;
        }}
        onBlur={() => {
          pausedRef.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (reason.trim()) onSave(reason.trim());
          }
        }}
        className="mb-2 w-full rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-2 text-sm outline-none focus:border-[var(--accent)]"
        placeholder="Write the reason you want to remember"
      />
      {error && <p className="mb-2 text-xs text-[var(--danger)]">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving || !reason.trim()}
          onClick={() => onSave(reason.trim())}
          className="flex-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted)]"
        >
          Skip
        </button>
      </div>
      {canEvaluate && (
        <button
          type="button"
          disabled={!reason.trim() || !signedIn || evaluating}
          onClick={() => onEvaluate?.(reason.trim())}
          className="mt-2 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-50"
        >
          {evaluating ? "Evaluating…" : signedIn ? "Evaluate fit" : "Sign in to evaluate fit"}
        </button>
      )}
    </section>
  );
}
