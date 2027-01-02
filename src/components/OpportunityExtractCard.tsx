import { useState } from 'react';
import { getValidAccessToken } from '../services/supabase';

interface Suggestion {
  organisation: string;
  programme: string;
  type: string;
  status: string;
  funding: string;
  date: string | null;
  deadlineText: string;
  deadlineVerified: boolean;
  url: string;
  suggestedFields: Record<string, unknown>;
  capturedText: string;
  capturedAt: string;
  sourceUrl: string | null;
}

interface ExtractResponse {
  saved: boolean;
  alreadySaved?: boolean;
  existingId?: string | null;
  suggestion?: Suggestion;
  extraction?: Record<string, unknown>;
  error?: string;
  fetchError?: string | null;
  modelProvider?: string;
  modelName?: string;
}

export default function OpportunityExtractCard({ onSaved }: { onSaved?: () => void }) {
  const [draft, setDraft] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const extract = async () => {
    setBusy(true);
    setError(null);
    setSavedMessage(null);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Sign in to extract an opportunity.');
      const response = await fetch('/api/opportunities/extract', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: draft }),
      });
      const payload = (await response.json()) as ExtractResponse;
      if (!response.ok) throw new Error(payload.error || 'Extraction failed.');
      setResult(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Extraction failed.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!result?.suggestion) return;
    setBusy(true);
    setError(null);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Sign in to save this opportunity.');
      const response = await fetch('/api/opportunities/extract/confirm', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true, reason, suggestion: result.suggestion }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save.');
      setSavedMessage(payload.alreadySaved ? 'already saved' : 'Saved to Opportunities.');
      setResult(null);
      setDraft('');
      setReason('');
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-5 rounded-xl border border-card-border bg-card-white p-4">
      <h2 className="mb-1 text-sm font-semibold text-charcoal">Extract a shared post</h2>
      <p className="mb-3 text-xs text-slate">
        Paste a post or URL. CLNCH drafts suggested fields and saves nothing until you add a reason and confirm.
      </p>
      <textarea
        className="mb-2 min-h-[88px] w-full rounded-lg border border-card-border px-3 py-2 text-sm"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Paste the opportunity post or URL"
      />
      <button
        type="button"
        disabled={busy || !draft.trim()}
        onClick={() => void extract()}
        className="rounded-lg bg-primary px-3 py-1.5 text-sm text-white disabled:opacity-50"
      >
        {busy ? 'Working…' : 'Extract draft'}
      </button>
      {error && <p className="mt-2 text-xs text-error">{error}</p>}
      {savedMessage && <p className="mt-2 text-xs text-charcoal">{savedMessage}</p>}
      {result?.alreadySaved && (
        <p className="mt-3 rounded-lg border border-warm-accent/40 bg-warm-accent/10 px-3 py-2 text-sm">
          already saved
        </p>
      )}
      {result?.suggestion && !result.alreadySaved && (
        <div className="mt-3 rounded-lg border border-card-border p-3">
          <p className="mb-2 text-xs uppercase tracking-wide text-slate">Suggested · not saved</p>
          <p className="text-sm font-medium">{result.suggestion.organisation} — {result.suggestion.programme}</p>
          <p className="text-xs text-slate">Status Interested · deadline {result.suggestion.date || 'not found'} · unverified</p>
          <p className="mt-1 text-xs text-slate">Source: {result.suggestion.sourceUrl || 'not stated'} · {result.suggestion.capturedAt}</p>
          <p className="mt-2 max-h-24 overflow-auto text-xs text-slate">{result.suggestion.capturedText}</p>
          <label className="mt-3 block text-xs">
            Why are you saving this?
            <input
              className="mt-1 w-full rounded border border-card-border px-2 py-1 text-sm"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Required reason"
            />
          </label>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={() => void confirm()}
              className="rounded-lg bg-primary px-3 py-1.5 text-sm text-white disabled:opacity-50"
            >
              Confirm and save
            </button>
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setReason('');
              }}
              className="rounded-lg border border-card-border px-3 py-1.5 text-sm"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
