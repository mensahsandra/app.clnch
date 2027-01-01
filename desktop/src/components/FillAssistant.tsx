import { useMemo, useState } from "react";
import {
  acceptAllReviewed,
  acceptDraft,
  canAcceptDraft,
  createFillSession,
  editDraft,
  fieldIsRefused,
  fillAcceptedFields,
  rejectDraft,
  summarizeFilled,
  thoughtsRequired,
  type DetectedField,
  type FillSession,
} from "../lib/fillGate";
import { draftFormAnswers, draftLocally } from "../lib/draft";
import { appendFillLog } from "../lib/fillLog";
import { prepareFieldFill, startScreenSession, stopScreenSession } from "../lib/screen";

interface FillAssistantProps {
  fields: DetectedField[];
  pageText: string;
  sourcePage: string;
  signedIn: boolean;
  profileEmail: string | null;
  onClose: () => void;
}

export default function FillAssistant({
  fields,
  pageText,
  sourcePage,
  signedIn,
  profileEmail,
  onClose,
}: FillAssistantProps) {
  const [thoughts, setThoughts] = useState("");
  const [session, setSession] = useState<FillSession>(() => createFillSession(fields));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const needsThoughts = useMemo(
    () => fields.some((field) => thoughtsRequired(field) && !fieldIsRefused(field)),
    [fields],
  );

  const draftAnswers = async () => {
    if (needsThoughts && !thoughts.trim()) {
      setError("Add your raw thoughts before drafting open-ended or sensitive questions.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (signedIn) {
        try {
          const result = await draftFormAnswers({
            fields,
            rawThoughts: thoughts,
            pageText,
            sourceUrl: sourcePage,
          });
          setSession((prev) => ({
            ...prev,
            drafts: prev.drafts.map((draft) => {
              const incoming = result.drafts.find((item) => item.fieldId === draft.fieldId);
              if (!incoming) return draft;
              return {
                ...draft,
                value: incoming.refused ? "" : incoming.value,
                sources: incoming.sources,
                needsYourInput: incoming.needsYourInput,
                refused: incoming.refused || draft.refused,
                refuseReason: incoming.refuseReason || draft.refuseReason,
                decision: "pending",
                edited: false,
              };
            }),
          }));
          return;
        } catch (err) {
          setStatus(err instanceof Error ? err.message : "API draft failed; using local facts only.");
        }
      }
      const local = draftLocally({
        fields,
        rawThoughts: thoughts,
        profileEmail,
      });
      setSession((prev) => ({
        ...prev,
        drafts: prev.drafts.map((draft) => {
          const incoming = local.find((item) => item.fieldId === draft.fieldId);
          if (!incoming) return draft;
          return {
            ...draft,
            value: incoming.value,
            sources: incoming.sources,
            needsYourInput: incoming.needsYourInput,
            refused: incoming.refused,
            refuseReason: incoming.refuseReason,
            decision: "pending",
          };
        }),
      }));
    } finally {
      setBusy(false);
    }
  };

  const fillAccepted = async () => {
    setBusy(true);
    setError(null);
    try {
      await startScreenSession();
      const next = await fillAcceptedFields(
        session,
        {
          fill: async (field, value) => {
            const result = await prepareFieldFill({ accepted: true, field, value });
            if (!result.filled) {
              throw new Error(result.instruction);
            }
            setStatus(result.instruction);
            return { method: result.method, instruction: result.instruction };
          },
        },
        { sourcePage },
      );
      appendFillLog(next.filled.slice(session.filled.length));
      setSession(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fill failed.");
    } finally {
      await stopScreenSession();
      setBusy(false);
    }
  };

  return (
    <section className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-semibold">Fill assistant</p>
        <button type="button" onClick={onClose} className="text-[11px] text-[var(--muted)]">
          Close
        </button>
      </div>
      <p className="mb-2 text-xs text-[var(--muted)]">
        Drafts stay on this card until you Accept. CLNCH never submits the form.
      </p>
      <ul className="mb-2 space-y-1 text-xs">
        {fields.map((field) => (
          <li key={field.id}>
            {field.label}
            {fieldIsRefused(field) ? " · will not fill" : thoughtsRequired(field) ? " · needs your thoughts" : ""}
          </li>
        ))}
      </ul>
      <label className="mb-1 block text-[11px] text-[var(--muted)]" htmlFor="clnch-thoughts">
        Your raw thoughts {needsThoughts ? "(required for open-ended fields)" : "(optional)"}
      </label>
      <textarea
        id="clnch-thoughts"
        value={thoughts}
        onChange={(event) => setThoughts(event.target.value)}
        className="mb-2 h-20 w-full rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
        placeholder="Write the facts and wording you want used. CLNCH will not invent the rest."
      />
      {error && <p className="mb-2 text-xs text-[var(--danger)]">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void draftAnswers();
        }}
        className="mb-3 w-full rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-50"
      >
        {busy ? "Working…" : "Draft answers"}
      </button>
      {session.drafts.map((draft) => (
        <div key={draft.fieldId} className="mb-2 rounded-lg border border-[var(--border)] p-2">
          <p className="text-xs font-medium">{draft.label}</p>
          {draft.refused ? (
            <p className="mt-1 text-xs text-[var(--danger)]">{draft.refuseReason}</p>
          ) : (
            <>
              <textarea
                value={draft.value}
                onChange={(event) => setSession((prev) => editDraft(prev, draft.fieldId, event.target.value))}
                className="mt-1 h-16 w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1 text-xs"
              />
              <p className="mt-1 text-[10px] text-[var(--muted)]">
                {draft.needsYourInput && !draft.edited
                  ? "Needs your input"
                  : draft.sources.map((source) => `${source.kind}: ${source.quote}`).join(" · ") || "No source yet"}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                <button
                  type="button"
                  disabled={!canAcceptDraft(draft)}
                  onClick={() => setSession((prev) => acceptDraft(prev, draft.fieldId))}
                  className="rounded-md bg-[var(--ok)] px-2 py-0.5 text-[11px] text-black disabled:opacity-40"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void draftAnswers();
                  }}
                  className="rounded-md border border-[var(--border)] px-2 py-0.5 text-[11px]"
                >
                  Reload
                </button>
                <button
                  type="button"
                  onClick={() => setSession((prev) => rejectDraft(prev, draft.fieldId))}
                  className="rounded-md px-2 py-0.5 text-[11px] text-[var(--muted)]"
                >
                  Reject
                </button>
              </div>
              <p className="mt-1 text-[10px] text-[var(--muted)]">Decision: {draft.decision}</p>
            </>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => setSession((prev) => acceptAllReviewed(prev))}
        className="mb-2 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
      >
        Accept all reviewed
      </button>
      <button
        type="button"
        disabled={busy || !session.drafts.some((draft) => draft.decision === "accepted")}
        onClick={() => {
          void fillAccepted();
        }}
        className="w-full rounded-lg bg-[var(--panel-2)] px-3 py-1.5 text-sm disabled:opacity-50"
      >
        Fill accepted fields
      </button>
      {session.filled.length > 0 && (
        <div className="mt-2 text-xs text-[var(--muted)]">
          <p>Filled {session.filled.length} field(s). Form was not submitted.</p>
          <ul>
            {summarizeFilled(session).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {status && <p className="mt-2 text-xs text-[var(--muted)]">{status}</p>}
    </section>
  );
}
