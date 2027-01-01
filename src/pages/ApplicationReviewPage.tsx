import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EXAMPLE_REVIEW } from '../lib/applicationReview.example';
import { wordDiff } from '../lib/wordDiff';
import { getValidAccessToken } from '../services/supabase';

export default function ApplicationReviewPage() {
  const [params] = useSearchParams();
  const example = params.get('example') === '1';
  const opportunityId = params.get('opportunityId') || '';
  const [reason, setReason] = useState(example ? 'EXAMPLE reason: tailor a CV for an energy fellowship' : '');
  const [notes, setNotes] = useState(example ? 'EXAMPLE note: campus energy audit project' : '');
  const [kind, setKind] = useState<'cv' | 'cover_letter'>('cv');
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState<string | null>(example ? 'EXAMPLE draft pending review' : null);
  const [busy, setBusy] = useState(false);
  const review = EXAMPLE_REVIEW;

  const diffs = useMemo(() => {
    const baseText = review.base.sections[0]?.bullets[0]?.text || '';
    const proposedText = review.proposed.sections[0]?.bullets[0]?.text || '';
    return wordDiff(baseText, proposedText);
  }, [review]);

  const call = async (path: string, body: unknown) => {
    const token = await getValidAccessToken();
    const response = await fetch(path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Request failed');
    return payload;
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-cream">
      <div className="mx-auto max-w-[1160px] px-4 py-6">
        {example && (
          <p className="mb-3 rounded-lg border border-warm-accent/40 bg-warm-accent/10 px-3 py-2 text-sm">
            EXAMPLE DATA for interface review. These rows are labelled EXAMPLE and are not a real application.
          </p>
        )}
        <h1 className="text-xl font-semibold">Application review</h1>
        <p className="mb-4 text-sm text-slate">Drafts stay pending until you accept. Nothing is submitted anywhere.</p>

        <div className="mb-4 grid gap-2 md:grid-cols-2">
          <select value={kind} onChange={(e) => setKind(e.target.value as 'cv' | 'cover_letter')} className="rounded border border-card-border px-2 py-1.5 text-sm">
            <option value="cv">CV</option>
            <option value="cover_letter">Cover letter</option>
          </select>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why are you preparing this?" className="rounded border border-card-border px-2 py-1.5 text-sm" />
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Your notes and thoughts (encouraged)" className="md:col-span-2 rounded border border-card-border px-2 py-1.5 text-sm" />
          <button
            type="button"
            disabled={!reason.trim() || busy || example}
            className="rounded bg-primary px-3 py-1.5 text-sm text-white disabled:opacity-50"
            onClick={async () => {
              setBusy(true);
              try {
                const payload = await call('/api/applications/generate', { kind, reason, notes, opportunityId });
                setStatus(`Draft stored as pending (${payload.revision?.id || 'revision'}). Not accepted.`);
              } catch (err) {
                setStatus(err instanceof Error ? err.message : 'Generate failed');
              } finally {
                setBusy(false);
              }
            }}
          >
            Generate draft
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-xl border border-card-border bg-card-white p-4">
            <h2 className="mb-2 font-semibold">Base</h2>
            <p className="text-sm">{review.base.sections[0].bullets[0].text}</p>
          </section>
          <section className="rounded-xl border border-card-border bg-card-white p-4">
            <h2 className="mb-2 font-semibold">Proposed</h2>
            <p className="text-sm" title={review.provenance.b1.join(', ')}>
              {review.proposed.sections[0].bullets[0].text}
            </p>
            <p className="mt-2 text-xs text-slate">Provenance: {review.provenance.b1.join(', ')} — {review.facts[0].text}</p>
          </section>
        </div>

        <section className="mt-4 rounded-xl border border-card-border bg-card-white p-4">
          <h2 className="mb-2 font-semibold">Word diff</h2>
          <p className="text-sm leading-6">
            {diffs.map((part, index) => (
              <span key={index} className={part.type === 'add' ? 'bg-soft-green' : part.type === 'del' ? 'bg-error/10 line-through' : ''}>
                {part.text}
              </span>
            ))}
          </p>
        </section>

        <section className="mt-4 rounded-xl border border-card-border bg-card-white p-4">
          <h2 className="mb-2 font-semibold">Needs your input</h2>
          {review.needsInput.map((item) => (
            <p key={item.text} className="text-sm">{item.text} — {item.reason}</p>
          ))}
        </section>

        <section className="mt-4 rounded-xl border border-card-border bg-card-white p-4">
          <h2 className="mb-2 font-semibold">HTML preview</h2>
          <p className="text-sm">LaTeX is not compiled in this environment. Download the .tex file after a real draft is generated.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="rounded bg-primary px-3 py-1.5 text-sm text-white" disabled={example}>Accept</button>
            <button type="button" className="rounded border px-3 py-1.5 text-sm" disabled={example}>Request changes</button>
            <button type="button" className="rounded border px-3 py-1.5 text-sm" disabled={example}>Reject</button>
          </div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Review comment" className="mt-2 w-full rounded border px-2 py-1.5 text-sm" />
        </section>
        {status && <p className="mt-3 text-sm text-slate">{status}</p>}
      </div>
    </div>
  );
}
