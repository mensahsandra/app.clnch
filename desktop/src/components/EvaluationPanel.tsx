import type { OpportunityEvaluation } from "../lib/evaluate";

interface EvaluationPanelProps {
  evaluation: OpportunityEvaluation;
  retrievedText: string;
  usedFetchedPage: boolean;
  fetchError: string | null;
  notes: string;
  onNotesChange: (value: string) => void;
  saving: boolean;
  onAccept: () => void;
  onDiscard: () => void;
}

const DIMENSION_LABELS: Record<string, string> = {
  skills: "Skills",
  experience: "Experience",
  eligibility: "Eligibility",
  mission: "Mission / culture",
  goal_alignment: "Goal alignment",
  compensation: "Compensation / funding",
};

export default function EvaluationPanel({
  evaluation,
  retrievedText,
  usedFetchedPage,
  fetchError,
  notes,
  onNotesChange,
  saving,
  onAccept,
  onDiscard,
}: EvaluationPanelProps) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">
          {evaluation.overall_score}/100 · {evaluation.label}
        </p>
        <p className="text-[10px] text-[var(--muted)]">
          {evaluation.metadata.model_provider}:{evaluation.metadata.model_name}
        </p>
      </div>
      <p className="mb-2 text-xs leading-5 text-[var(--text)]">{evaluation.summary}</p>
      {fetchError && (
        <p className="mb-2 text-xs text-[var(--danger)]">
          Page fetch failed: {fetchError}. The text below is what was evaluated.
        </p>
      )}
      {usedFetchedPage && (
        <details className="mb-2 text-[11px] text-[var(--muted)]">
          <summary>Text used from the fetched page</summary>
          <p className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap">{retrievedText.slice(0, 1200)}</p>
        </details>
      )}
      <ul className="mb-2 space-y-2">
        {Object.entries(evaluation.dimensions).map(([key, dim]) => (
          <li key={key} className="rounded-md border border-[var(--border)] p-2">
            <p className="text-[11px] font-medium">
              {DIMENSION_LABELS[key] || key}: {dim.score === null ? "not stated" : dim.score}
              <span className="ml-1 text-[var(--muted)]">({Math.round(dim.confidence * 100)}% confidence)</span>
            </p>
            {dim.evidence[0] && (
              <p className="mt-1 text-[11px] text-[var(--muted)]">“{dim.evidence[0]}”</p>
            )}
          </li>
        ))}
      </ul>
      {evaluation.gaps.length > 0 && (
        <div className="mb-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">Gaps</p>
          {evaluation.gaps.map((gap) => (
            <p key={gap.claim} className="text-xs">
              {gap.claim}
            </p>
          ))}
        </div>
      )}
      {evaluation.unknowns.length > 0 && (
        <div className="mb-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">Unknowns</p>
          {evaluation.unknowns.map((item) => (
            <p key={item} className="text-xs text-[var(--muted)]">
              {item}
            </p>
          ))}
        </div>
      )}
      {evaluation.next_steps.length > 0 && (
        <div className="mb-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">Next steps for you</p>
          {evaluation.next_steps.map((item) => (
            <p key={item} className="text-xs">
              {item}
            </p>
          ))}
        </div>
      )}
      <label className="mb-1 block text-[11px] text-[var(--muted)]" htmlFor="eval-notes">
        Your notes (optional)
      </label>
      <input
        id="eval-notes"
        value={notes}
        onChange={(e) => onNotesChange(e.target.value)}
        className="mb-2 w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
      />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onAccept}
          className="flex-1 rounded-md bg-[var(--accent)] px-2 py-1.5 text-sm font-medium text-black"
        >
          {saving ? "Saving…" : "Accept & Save"}
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="rounded-md border border-[var(--border)] px-2 py-1.5 text-sm text-[var(--muted)]"
        >
          Discard
        </button>
      </div>
    </section>
  );
}
