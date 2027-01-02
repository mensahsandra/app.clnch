import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  TRACKER_FITS,
  TRACKER_STATUSES,
  TRACKER_TYPES,
  doFirstList,
  exportTrackerCsv,
  exportTrackerMarkdown,
  filterTrackerRecords,
  formatDeadlineLabel,
  nudgeFor,
  sortTrackerRecords,
  statusCounts,
  type TrackerFit,
  type TrackerRecord,
  type TrackerSort,
  type TrackerStatus,
  type TrackerType,
} from '../lib/opportunityTracker';
import {
  changeTrackerStatus,
  listTrackerActivity,
  listTrackerRecords,
  saveTrackerRecord,
} from '../services/opportunityTrackerService';
import { getValidAccessToken } from '../services/supabase';
import OpportunityExtractCard from '../components/OpportunityExtractCard';

const STATUS_COLORS: Record<TrackerStatus, string> = {
  Interested: 'bg-cream-fill text-charcoal',
  Researching: 'bg-pale-teal text-charcoal',
  'Account created': 'bg-soft-green text-charcoal',
  Started: 'bg-warm-accent/20 text-charcoal',
  Submitted: 'bg-primary/15 text-charcoal',
  Interview: 'bg-primary text-white',
  'Offer received': 'bg-sage-accent/40 text-charcoal',
  'Offer accepted': 'bg-sage-accent text-charcoal',
  Declined: 'bg-cream-fill text-slate',
  Withdrawn: 'bg-cream-fill text-slate',
  Rejected: 'bg-error/10 text-error',
  Closed: 'bg-cream-fill text-slate',
};

export default function OpportunityTrackerPage({ embedded = false }: { embedded?: boolean }) {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const example = params.get('example') === '1';
  const [records, setRecords] = useState<TrackerRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<TrackerStatus | 'all'>('all');
  const [type, setType] = useState<TrackerType | 'all'>('all');
  const [fit, setFit] = useState<TrackerFit | 'all'>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TrackerSort>('upcoming');
  const [selected, setSelected] = useState<TrackerRecord | null>(null);
  const [activity, setActivity] = useState<Array<{ action: string; evidence: string | null; created_at: string }>>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [exportFiltered, setExportFiltered] = useState(true);
  const [printView, setPrintView] = useState(false);

  const reload = async () => {
    try {
      setRecords(await listTrackerRecords(user?.id, example));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load opportunities.');
    }
  };

  useEffect(() => {
    void reload();
  }, [user?.id, example]);

  const filtered = useMemo(
    () => sortTrackerRecords(filterTrackerRecords(records, { status, type, fit, query }), sort),
    [records, status, type, fit, query, sort],
  );
  const counts = useMemo(() => statusCounts(records), [records]);
  const first = useMemo(() => doFirstList(filtered).slice(0, 6), [filtered]);
  const exportRows = exportFiltered ? filtered : records;

  useEffect(() => {
    if (!selected) {
      setActivity([]);
      return;
    }
    void listTrackerActivity(selected.id).then(setActivity);
  }, [selected]);

  const download = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`${embedded ? '' : 'flex-1 h-full overflow-y-auto'} bg-cream`}>
      <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-8 py-5">
        {example && (
          <p className="mb-3 rounded-lg border border-warm-accent/40 bg-warm-accent/10 px-3 py-2 text-sm">
            EXAMPLE DATA for interface review. These rows are labelled EXAMPLE and are not real opportunities.
          </p>
        )}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-charcoal">Opportunities</h1>
            <p className="text-sm text-slate">One place for every opportunity you are working on or interested in.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-lg border border-card-border bg-card-white px-3 py-1.5 text-sm" onClick={() => setShowAdd(true)}>
              Add manually
            </button>
            <button type="button" className="rounded-lg border border-card-border bg-card-white px-3 py-1.5 text-sm" onClick={() => download('opportunities.csv', exportTrackerCsv(exportRows), 'text/csv')}>
              Export CSV
            </button>
            <button type="button" className="rounded-lg border border-card-border bg-card-white px-3 py-1.5 text-sm" onClick={() => download('opportunities.md', exportTrackerMarkdown(exportRows), 'text/markdown')}>
              Export Markdown
            </button>
            <button type="button" className="rounded-lg border border-card-border bg-card-white px-3 py-1.5 text-sm" onClick={() => { setPrintView(true); window.print(); }}>
              Print / PDF
            </button>
          </div>
        </div>

        <OpportunityExtractCard onSaved={() => void reload()} />

        <section className="mb-5 rounded-xl border border-card-border bg-card-white p-4">
          <h2 className="mb-2 text-sm font-semibold">Do first</h2>
          <ul className="space-y-2">
            {first.map((record) => {
              const nudge = nudgeFor(record);
              return (
                <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <button type="button" className="text-left" onClick={() => setSelected(record)}>
                    <span className="font-medium">{record.organisation}</span> — {record.nextAction || 'No next action'}
                    <span className="ml-2 text-slate">{record.date || 'date not found'}</span>
                  </button>
                  {nudge && <span className="rounded-full bg-warm-accent/15 px-2 py-0.5 text-xs">{nudge}</span>}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="mb-3 flex flex-wrap gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value as TrackerStatus | 'all')} className="rounded-lg border border-card-border bg-card-white px-2 py-1.5 text-sm">
            <option value="all">Status ({counts.all})</option>
            {TRACKER_STATUSES.map((item) => (
              <option key={item} value={item}>{item} ({counts[item]})</option>
            ))}
          </select>
          <select value={type} onChange={(e) => setType(e.target.value as TrackerType | 'all')} className="rounded-lg border border-card-border bg-card-white px-2 py-1.5 text-sm">
            <option value="all">Type</option>
            {TRACKER_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={fit} onChange={(e) => setFit(e.target.value as TrackerFit | 'all')} className="rounded-lg border border-card-border bg-card-white px-2 py-1.5 text-sm">
            <option value="all">Fit</option>
            {TRACKER_FITS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as TrackerSort)} className="rounded-lg border border-card-border bg-card-white px-2 py-1.5 text-sm">
            <option value="upcoming">Upcoming first</option>
            <option value="earliest">Earliest date</option>
            <option value="latest">Latest date</option>
            <option value="az">A-Z</option>
            <option value="status">Status</option>
          </select>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search all fields" className="min-w-[180px] flex-1 rounded-lg border border-card-border bg-card-white px-3 py-1.5 text-sm" />
          <button type="button" className="rounded-lg border border-card-border px-3 py-1.5 text-sm" onClick={() => { setStatus('all'); setType('all'); setFit('all'); setQuery(''); setSort('upcoming'); }}>
            Reset
          </button>
          <label className="flex items-center gap-1 text-xs text-slate">
            <input type="checkbox" checked={exportFiltered} onChange={(e) => setExportFiltered(e.target.checked)} />
            Export respects filters
          </label>
        </div>
        <p className="mb-2 text-xs text-slate">{filtered.length} of {records.length} shown</p>
        {error && <p className="mb-2 text-sm text-error">{error}</p>}

        <div className="overflow-x-auto rounded-xl border border-card-border bg-card-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-card-border text-xs uppercase tracking-wide text-slate">
              <tr>
                <th className="px-3 py-2">Organisation + programme</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Funding</th>
                <th className="px-3 py-2">Key deadline</th>
                <th className="px-3 py-2">Next action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((record) => (
                <tr key={record.id} className="cursor-pointer border-b border-card-border/70 hover:bg-cream-fill/50" onClick={() => setSelected(record)}>
                  <td className="px-3 py-2">
                    {record.url ? <a href={record.url} className="font-medium text-primary" onClick={(e) => e.stopPropagation()}>{record.organisation}</a> : <span className="font-medium">{record.organisation}</span>}
                    <div className="text-xs text-slate">{record.programme}</div>
                  </td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_COLORS[record.status]}`}>{record.status}</span>
                    <div className="mt-1 text-xs text-slate">{record.statusDetail || 'No evidence line yet'}</div>
                  </td>
                  <td className="px-3 py-2">{record.funding || 'not stated'}</td>
                  <td className="px-3 py-2">
                    {formatDeadlineLabel(record)}
                    {record.date && !record.deadlineVerified && <span className="ml-1 rounded bg-warm-accent/15 px-1.5 text-[10px]">unverified</span>}
                  </td>
                  <td className="px-3 py-2">{record.nextAction || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <footer className="mt-4 text-xs text-slate">
          <p>Scope: opportunities you are working on or interested in. Dates are stored only when known. AI suggestions stay unconfirmed until you accept them.</p>
          <ul className="mt-2 space-y-1">
            {records.filter((record) => record.url).map((record) => (
              <li key={record.id}>{record.url} — last checked {record.deadlineCheckedAt || 'not checked'}</li>
            ))}
          </ul>
        </footer>
      </div>

      {selected && (
        <TrackerDrawer
          record={selected}
          activity={activity}
          onClose={() => setSelected(null)}
          onSave={async (next) => {
            const saved = await saveTrackerRecord(user?.id, next);
            setSelected(saved);
            await reload();
          }}
          onStatus={async (nextStatus, evidence) => {
            const saved = await changeTrackerStatus(user?.id, selected, nextStatus, evidence);
            setSelected(saved);
            await reload();
          }}
        />
      )}

      {showAdd && (
        <AddTrackerModal
          onClose={() => setShowAdd(false)}
          onSave={async (input) => {
            await saveTrackerRecord(user?.id, input);
            setShowAdd(false);
            await reload();
          }}
        />
      )}

      {printView && (
        <pre className="print-only whitespace-pre-wrap p-6 text-sm">{exportTrackerMarkdown(exportRows)}</pre>
      )}
    </div>
  );
}

function TrackerDrawer({
  record,
  activity,
  onClose,
  onSave,
  onStatus,
}: {
  record: TrackerRecord;
  activity: Array<{ action: string; evidence: string | null; created_at: string }>;
  onClose: () => void;
  onSave: (record: TrackerRecord) => Promise<void>;
  onStatus: (status: TrackerStatus, evidence: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(record);
  const [evidence, setEvidence] = useState('');
  const [checkText, setCheckText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setDraft(record), [record]);

  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full max-w-md overflow-y-auto border-l border-card-border bg-card-white p-4 shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{draft.organisation}</h2>
        <button type="button" onClick={onClose}>Close</button>
      </div>
      <p className="mb-2 text-sm text-slate">Reason: {draft.userReason}</p>
      <label className="mb-2 block text-xs">Programme
        <input className="mt-1 w-full rounded border border-card-border px-2 py-1" value={draft.programme} onChange={(e) => setDraft({ ...draft, programme: e.target.value })} />
      </label>
      <label className="mb-2 block text-xs">Next action
        <input className="mt-1 w-full rounded border border-card-border px-2 py-1" value={draft.nextAction} onChange={(e) => setDraft({ ...draft, nextAction: e.target.value })} />
      </label>
      <label className="mb-2 block text-xs">Date (YYYY-MM-DD, leave empty if unknown)
        <input className="mt-1 w-full rounded border border-card-border px-2 py-1" value={draft.date || ''} onChange={(e) => setDraft({ ...draft, date: e.target.value || null, deadlineVerified: false })} />
      </label>
      <label className="mb-2 block text-xs">Status evidence
        <input className="mt-1 w-full rounded border border-card-border px-2 py-1" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Required to change status" />
      </label>
      <select className="mb-2 w-full rounded border border-card-border px-2 py-1 text-sm" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as TrackerStatus })}>
        {TRACKER_STATUSES.map((item) => <option key={item}>{item}</option>)}
      </select>
      <div className="mb-3 flex gap-2">
        <button type="button" className="rounded bg-primary px-3 py-1.5 text-sm text-white" onClick={() => void onSave(draft)}>Save edits</button>
        <button type="button" className="rounded border border-card-border px-3 py-1.5 text-sm" onClick={() => void onStatus(draft.status, evidence)}>Update status</button>
      </div>
      <button
        type="button"
        className="mb-3 mr-2 rounded border border-card-border px-3 py-1.5 text-sm"
        onClick={() => {
          window.location.href = `/applications/review?opportunityId=${encodeURIComponent(draft.id)}`;
        }}
      >
        Draft CV / cover letter
      </button>
      <button
        type="button"
        className="mb-3 rounded border border-card-border px-3 py-1.5 text-sm"
        disabled={!draft.url || busy}
        onClick={async () => {
          setBusy(true);
          try {
            const token = await getValidAccessToken();
            const response = await fetch('/api/opportunities/check-deadline', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ url: draft.url }),
            });
            const payload = await response.json();
            setCheckText(payload.excerpt || payload.error || 'No deadline text found.');
          } finally {
            setBusy(false);
          }
        }}
      >
        Check deadline
      </button>
      {checkText && (
        <div className="mb-3 rounded border border-card-border p-2 text-xs">
          <p className="mb-2">{checkText}</p>
          <button type="button" className="rounded bg-primary px-2 py-1 text-white" onClick={() => setDraft({ ...draft, deadlineVerified: true, deadlineCheckedAt: new Date().toISOString(), deadlineSourceUrl: draft.url, deadlineText: checkText.slice(0, 180) })}>
            Confirm this deadline text
          </button>
        </div>
      )}
      {Object.keys(draft.suggestedFields || {}).length > 0 && (
        <p className="mb-2 text-xs text-slate">Suggested fields are unconfirmed: {JSON.stringify(draft.suggestedFields)}</p>
      )}
      <h3 className="mb-1 text-sm font-semibold">Activity</h3>
      <ul className="space-y-1 text-xs text-slate">
        {activity.map((item) => (
          <li key={item.created_at + item.action}>{item.created_at}: {item.action} {item.evidence ? `— ${item.evidence}` : ''}</li>
        ))}
      </ul>
    </aside>
  );
}

function AddTrackerModal({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (input: { organisation: string; programme: string; userReason: string; url: string; type: TrackerType; fit: TrackerFit }) => Promise<void>;
}) {
  const [organisation, setOrganisation] = useState('');
  const [programme, setProgramme] = useState('');
  const [userReason, setUserReason] = useState('');
  const [url, setUrl] = useState('');
  const [type, setType] = useState<TrackerType>('Other');
  const [fit, setFit] = useState<TrackerFit>('Energy');
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <form
        className="w-full max-w-md rounded-xl bg-card-white p-4"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await onSave({ organisation, programme, userReason, url, type, fit });
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save');
          }
        }}
      >
        <h2 className="mb-3 font-semibold">Add opportunity</h2>
        <input required placeholder="Organisation" className="mb-2 w-full rounded border px-2 py-1" value={organisation} onChange={(e) => setOrganisation(e.target.value)} />
        <input required placeholder="Programme or role" className="mb-2 w-full rounded border px-2 py-1" value={programme} onChange={(e) => setProgramme(e.target.value)} />
        <input required placeholder="Why are you tracking this?" className="mb-2 w-full rounded border px-2 py-1" value={userReason} onChange={(e) => setUserReason(e.target.value)} />
        <input placeholder="Official URL" className="mb-2 w-full rounded border px-2 py-1" value={url} onChange={(e) => setUrl(e.target.value)} />
        <select className="mb-2 w-full rounded border px-2 py-1" value={type} onChange={(e) => setType(e.target.value as TrackerType)}>
          {TRACKER_TYPES.map((item) => <option key={item}>{item}</option>)}
        </select>
        <select className="mb-2 w-full rounded border px-2 py-1" value={fit} onChange={(e) => setFit(e.target.value as TrackerFit)}>
          {TRACKER_FITS.map((item) => <option key={item}>{item}</option>)}
        </select>
        {error && <p className="mb-2 text-sm text-error">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" className="rounded bg-primary px-3 py-1.5 text-sm text-white">Save</button>
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
