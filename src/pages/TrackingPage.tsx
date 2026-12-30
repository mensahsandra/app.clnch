import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Target,
  Search,
  Calendar,
  ArrowRight,
  CheckCircle2,
  Clock,
  CheckSquare,
  Square,
  Compass,
  FolderSearch,
  PenLine,
  X,
  AlertTriangle,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useOpportunities } from '../context/OpportunitiesContext';
import { useOnboarding } from '../context/OnboardingContext';
import { supabase } from '../services/supabase';
import { logActivityEvent } from '../services/activityLogService';
import type { ApplicationSession, Opportunity } from '../types';
import { getOpportunityFitCue } from '../utils/profileMatching';
import {
  TRACKING_STAGE_LABELS,
  TRACKING_UPDATED_EVENT,
  getDeadlineDiffDays,
  getTrackedMap,
  isApproachingDeadline,
  resolveOpportunityNextStep,
  stopTrackingOpportunity,
  toggleTrackedRequirement,
  updateTrackingNextStep,
  updateTrackingStage,
  type TrackedOpportunityEntry,
  type TrackingStage,
} from '../utils/trackingStore';

type StageFilter = 'all' | TrackingStage;

const STAGES: TrackingStage[] = ['considering', 'preparing', 'applied'];

const STAGE_ACTIVE_STYLES: Record<TrackingStage, string> = {
  considering: 'bg-cream-fill/80 text-charcoal border-sage-accent',
  preparing: 'bg-warm-accent/15 text-charcoal border-warm-accent/55',
  applied: 'bg-primary text-white border-primary',
};

function formatDeadlineDisplay(deadline?: string): string {
  if (!deadline) return 'No deadline set';
  const parsed = Date.parse(deadline);
  if (Number.isNaN(parsed)) return deadline;
  return new Date(parsed).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function TrackingPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightedOppId = searchParams.get('opp');

  const { user } = useAuth();
  const { opportunities, updateOpportunity } = useOpportunities();
  const { profile } = useOnboarding();

  const [trackedMap, setTrackedMap] = useState<Record<string, TrackedOpportunityEntry>>(() =>
    getTrackedMap(user?.id)
  );
  const [sessions, setSessions] = useState<ApplicationSession[]>([]);
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingNextStepId, setEditingNextStepId] = useState<string | null>(null);
  const [draftNextStep, setDraftNextStep] = useState('');
  const [expandedChecklistId, setExpandedChecklistId] = useState<string | null>(null);
  const [confirmAppliedTarget, setConfirmAppliedTarget] = useState<{
    opp: Opportunity;
    entry: TrackedOpportunityEntry;
  } | null>(null);
  const [isConfirmingApplied, setIsConfirmingApplied] = useState(false);

  useEffect(() => {
    setTrackedMap(getTrackedMap(user?.id));
    const sync = () => setTrackedMap(getTrackedMap(user?.id));
    window.addEventListener(TRACKING_UPDATED_EVENT, sync);
    return () => window.removeEventListener(TRACKING_UPDATED_EVENT, sync);
  }, [user?.id]);

  useEffect(() => {
    let isMounted = true;
    async function loadSessions() {
      try {
        const { data } = await supabase
          .from('application_sessions')
          .select('*')
          .eq('status', 'active')
          .order('last_active_at', { ascending: false })
          .limit(20);
        if (isMounted && Array.isArray(data)) {
          setSessions(data as ApplicationSession[]);
        }
      } catch {
        /* ignore offline/session query errors */
      }
    }
    loadSessions();
    return () => {
      isMounted = false;
    };
  }, []);

  const trackedRecords = useMemo(() => {
    return opportunities
      .filter((opp) => !opp.archived && opp.status !== 'archived' && Boolean(trackedMap[opp.id]))
      .map((opp) => ({
        opp,
        entry: trackedMap[opp.id],
      }))
      .sort((a, b) => {
        const aDays = getDeadlineDiffDays(a.opp.deadline);
        const bDays = getDeadlineDiffDays(b.opp.deadline);
        if (aDays !== null && bDays !== null && aDays !== bDays) return aDays - bDays;
        if (aDays !== null && bDays === null) return -1;
        if (aDays === null && bDays !== null) return 1;
        return Date.parse(b.entry.updatedAt) - Date.parse(a.entry.updatedAt);
      });
  }, [opportunities, trackedMap]);

  const stageCounts = useMemo(() => {
    const counts: Record<StageFilter, number> = {
      all: trackedRecords.length,
      considering: 0,
      preparing: 0,
      applied: 0,
    };
    for (const { entry } of trackedRecords) {
      counts[entry.stage] = (counts[entry.stage] || 0) + 1;
    }
    return counts;
  }, [trackedRecords]);

  const filteredRecords = useMemo(() => {
    return trackedRecords.filter(({ opp, entry }) => {
      if (stageFilter !== 'all' && entry.stage !== stageFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${opp.title} ${opp.org} ${opp.category} ${entry.nextStep || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [trackedRecords, stageFilter, searchQuery]);

  const syncStageToOpportunity = async (opp: Opportunity, nextStage: TrackingStage) => {
    const mappedStatus: Opportunity['status'] =
      nextStage === 'applied' ? 'applied' : nextStage === 'preparing' ? 'in_progress' : 'pending';
    updateOpportunity(opp.id, { status: mappedStatus });

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opp.id);
    if (isUuid) {
      try {
        await supabase.from('opportunities').update({ status: mappedStatus }).eq('id', opp.id);
      } catch {
        /* local state already updated */
      }
    }
  };

  const handleStageSelect = async (
    opp: Opportunity,
    entry: TrackedOpportunityEntry,
    nextStage: TrackingStage
  ) => {
    if (entry.stage === nextStage) return;

    if (nextStage === 'applied') {
      setConfirmAppliedTarget({ opp, entry });
      return;
    }

    const updated = updateTrackingStage(user?.id, opp.id, nextStage);
    setTrackedMap(updated);
    await syncStageToOpportunity(opp, nextStage);
  };

  const handleConfirmApplied = async () => {
    if (!confirmAppliedTarget || isConfirmingApplied) return;
    setIsConfirmingApplied(true);
    try {
      const { opp, entry } = confirmAppliedTarget;
      const updated = updateTrackingStage(user?.id, opp.id, 'applied');
      setTrackedMap(updated);
      await syncStageToOpportunity(opp, 'applied');
      logActivityEvent({
        event_type: 'status_changed',
        record_type: (opp.category as any) || 'job',
        record_id: opp.id,
        title: opp.title,
        action_detail: `Confirmed application submitted for "${opp.title}"`,
        previous_status: entry.stage,
        new_status: 'applied',
      });
      setConfirmAppliedTarget(null);
    } finally {
      setIsConfirmingApplied(false);
    }
  };

  const handleSaveNextStep = (e: FormEvent, oppId: string) => {
    e.preventDefault();
    const updated = updateTrackingNextStep(user?.id, oppId, draftNextStep);
    setTrackedMap(updated);
    setEditingNextStepId(null);
    setDraftNextStep('');
  };

  const handleStopTracking = (oppId: string) => {
    const updated = stopTrackingOpportunity(user?.id, oppId);
    setTrackedMap(updated);
    if (highlightedOppId === oppId) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('opp');
      setSearchParams(nextParams, { replace: true });
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-cream">
      {/* Header */}
      <header className="px-4 sm:px-6 lg:px-8 pt-4 sm:pt-5 pb-3.5 border-b border-card-border bg-card-white/90 flex-shrink-0">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-warm-accent/14 text-warm-accent flex items-center justify-center flex-shrink-0">
                <Target className="w-4 h-4" aria-hidden="true" />
              </span>
              <h1 className="font-editorial font-semibold text-xl sm:text-2xl text-charcoal">
                Tracking
              </h1>
            </div>
            <p className="text-xs sm:text-[13px] text-body mt-1">
              Opportunities you explicitly chose to pursue. Saving adds to All — track only what you plan to act on.
            </p>
          </div>

          <div className="relative w-full sm:w-64 flex-shrink-0">
            <Search
              className="w-3.5 h-3.5 text-slate absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tracked items..."
              aria-label="Filter tracked opportunities"
              className="w-full bg-card-white border border-card-border rounded-xl pl-8.5 pr-8 py-2 text-xs text-charcoal placeholder:text-slate focus:outline-none focus:border-primary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate hover:text-charcoal cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Stage filter tabs */}
        <div className="max-w-5xl mx-auto flex items-center gap-1.5 mt-3.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'All tracked' },
              { id: 'considering', label: 'Considering' },
              { id: 'preparing', label: 'Preparing' },
              { id: 'applied', label: 'Applied' },
            ] as const
          ).map((tab) => {
            const active = stageFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStageFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-primary text-white'
                    : 'bg-[#E9EEE8] text-body hover:text-charcoal hover:bg-cream-fill'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
                    active ? 'bg-white/15 text-white' : 'bg-card-white text-charcoal'
                  }`}
                >
                  {stageCounts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-5xl mx-auto">
          {filteredRecords.length === 0 ? (
            <div className="rounded-2xl bg-card-white border border-card-border p-6 sm:p-8 text-center max-w-lg mx-auto mt-6 shadow-[0_2px_10px_rgba(23,59,53,0.04)]">
              <div className="w-12 h-12 rounded-2xl bg-cream-fill text-primary flex items-center justify-center mx-auto mb-3.5">
                <Target className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="font-editorial font-semibold text-lg text-charcoal">
                {trackedRecords.length === 0
                  ? 'No opportunities being tracked yet'
                  : 'No tracked items in this stage'}
              </h2>
              <p className="text-xs sm:text-[13px] text-body mt-1.5 leading-relaxed">
                {trackedRecords.length === 0
                  ? 'Saving an opportunity adds it to All. Choose "Start tracking" on any find in Discover or All when you decide to pursue it.'
                  : 'Switch stages above or adjust your search filter to see other tracked opportunities.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
                <button
                  type="button"
                  onClick={() => navigate('/discover')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Browse Discover</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/found')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cream-fill/60 border border-card-border text-charcoal text-xs font-semibold hover:bg-cream-fill transition-colors cursor-pointer"
                >
                  <FolderSearch className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open All saved</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredRecords.map(({ opp, entry }) => {
                const deadlineDiff = getDeadlineDiffDays(opp.deadline);
                const approaching =
                  entry.stage !== 'applied' && isApproachingDeadline(opp, 14);
                const resolvedStep = resolveOpportunityNextStep(opp, entry, sessions);
                const fitCue = getOpportunityFitCue(opp, profile);
                const isHighlighted = highlightedOppId === opp.id;
                const isEditingStep = editingNextStepId === opp.id;
                const isChecklistOpen = expandedChecklistId === opp.id;
                const doneReqs = new Set(entry.completedRequirements || []);

                return (
                  <article
                    key={opp.id}
                    className={`rounded-2xl border p-4 sm:p-5 transition-colors shadow-[0_2px_10px_rgba(23,59,53,0.04)] ${
                      isHighlighted
                        ? 'bg-cream-fill/45 border-sage-accent ring-2 ring-primary/15'
                        : 'bg-card-white border-card-border'
                    }`}
                  >
                    {/* Card Header: Title + Separate Fit/Eligibility Metadata + Stop Tracking */}
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                          <span className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium bg-cream-fill text-primary capitalize">
                            {opp.category}
                          </span>
                          {fitCue && (
                            <span
                              title="Profile fit / eligibility cue (separate from pursuit stage)"
                              className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium bg-cream text-body border border-card-border"
                            >
                              {fitCue}
                            </span>
                          )}
                          {approaching && (
                            <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold bg-warm-accent/15 text-charcoal border border-warm-accent/35">
                              <Clock className="w-3 h-3 text-warm-accent" aria-hidden="true" />
                              <span>Approaching deadline</span>
                            </span>
                          )}
                        </div>

                        <h2 className="font-editorial font-semibold text-lg sm:text-[20px] text-charcoal leading-snug">
                          {opp.title}
                        </h2>
                        <p className="text-xs text-slate mt-0.5">
                          {opp.org}
                          {opp.location ? ` · ${opp.location}` : ''}
                        </p>
                      </div>

                      {/* Pursuit Stage Selector (kept visually distinct from fit/eligibility) */}
                      <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                        <div
                          role="group"
                          aria-label={`Pursuit stage for ${opp.title}`}
                          className="inline-flex items-center rounded-xl bg-[#E9EEE8] border border-card-border p-0.5"
                        >
                          {STAGES.map((stage) => {
                            const active = entry.stage === stage;
                            return (
                              <button
                                key={stage}
                                type="button"
                                onClick={() => handleStageSelect(opp, entry, stage)}
                                aria-pressed={active}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                  active
                                    ? `${STAGE_ACTIVE_STYLES[stage]} border shadow-2xs`
                                    : 'text-slate hover:text-charcoal'
                                }`}
                              >
                                {TRACKING_STAGE_LABELS[stage]}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleStopTracking(opp.id)}
                          aria-label={`Stop tracking ${opp.title}`}
                          title="Stop tracking (keeps saved in All)"
                          className="p-2 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill/60 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Deadline & Next Step Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-3 mt-4 pt-3.5 border-t border-card-border">
                      {/* Deadline Box */}
                      <div className="rounded-xl bg-cream border border-card-border px-3.5 py-2.5 flex items-start gap-2.5">
                        <Calendar
                          className={`w-4 h-4 mt-0.5 flex-shrink-0 ${
                            approaching ? 'text-warm-accent' : 'text-primary'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate">
                            Deadline
                          </p>
                          {opp.deadline ? (
                            <>
                              <p className="text-xs font-semibold text-charcoal mt-0.5">
                                {formatDeadlineDisplay(opp.deadline)}
                              </p>
                              {deadlineDiff !== null && (
                                <p
                                  className={`text-[11px] mt-0.5 ${
                                    deadlineDiff < 0
                                      ? 'text-[#B42318] font-medium'
                                      : approaching
                                      ? 'text-charcoal font-medium'
                                      : 'text-slate'
                                  }`}
                                >
                                  {deadlineDiff === 0
                                    ? 'Due today'
                                    : deadlineDiff === 1
                                    ? '1 day remaining'
                                    : deadlineDiff < 0
                                    ? `Closed ${Math.abs(deadlineDiff)}d ago`
                                    : `${deadlineDiff} days remaining`}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-xs text-slate mt-0.5">No deadline set</p>
                          )}
                        </div>
                      </div>

                      {/* Next Step Box */}
                      <div className="rounded-xl bg-cream-fill/45 border border-card-border px-3.5 py-2.5 flex flex-col justify-between gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate">
                              Next step
                            </p>
                            {isEditingStep ? (
                              <form
                                onSubmit={(e) => handleSaveNextStep(e, opp.id)}
                                className="flex flex-wrap items-center gap-2 mt-1.5"
                              >
                                <input
                                  type="text"
                                  value={draftNextStep}
                                  onChange={(e) => setDraftNextStep(e.target.value)}
                                  placeholder="Type a concrete next step..."
                                  autoFocus
                                  className="flex-1 min-w-[180px] rounded-lg bg-card-white border border-card-border px-2.5 py-1.5 text-xs text-charcoal focus:outline-none focus:border-primary"
                                />
                                <button
                                  type="submit"
                                  className="px-2.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingNextStepId(null);
                                    setDraftNextStep('');
                                  }}
                                  className="px-2 py-1.5 rounded-lg text-[11px] text-slate hover:text-charcoal cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : resolvedStep ? (
                              <div className="mt-0.5">
                                <p className="text-xs font-semibold text-charcoal leading-snug">
                                  {resolvedStep.label}
                                </p>
                                {resolvedStep.detail && (
                                  <p className="text-[11px] text-body mt-0.5">
                                    {resolvedStep.detail}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-slate mt-0.5">No next step set</p>
                            )}
                          </div>

                          {!isEditingStep && (
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNextStepId(opp.id);
                                  setDraftNextStep(entry.nextStep || '');
                                }}
                                aria-label="Edit next step"
                                title="Set custom next step"
                                className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
                              >
                                <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              {resolvedStep && (
                                <button
                                  type="button"
                                  onClick={() => navigate(resolvedStep.to)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card-white border border-card-border text-[11px] font-semibold text-primary hover:bg-cream-fill transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <span>
                                    {resolvedStep.kind === 'session'
                                      ? 'Open thread'
                                      : resolvedStep.kind === 'checklist'
                                      ? 'Open checklist'
                                      : 'Open item'}
                                  </span>
                                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Secondary links: Requirements checklist toggle + View in All + External link */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                          <div className="flex flex-wrap items-center gap-3">
                            {opp.requirements && opp.requirements.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedChecklistId((prev) =>
                                    prev === opp.id ? null : opp.id
                                  )
                                }
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
                              >
                                <CheckSquare className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  Checklist ({doneReqs.size}/{opp.requirements.length})
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => navigate(`/found?q=${encodeURIComponent(opp.title)}`)}
                              className="font-medium text-slate hover:text-charcoal hover:underline cursor-pointer"
                            >
                              View in All
                            </button>

                            {opp.link && (
                              <a
                                href={opp.link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-slate hover:text-charcoal hover:underline"
                              >
                                <span>Source</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>

                          {entry.stage === 'applied' && entry.appliedConfirmedAt && (
                            <span className="inline-flex items-center gap-1 text-primary font-medium">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              <span>Confirmed applied</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Expandable Checklist Items */}
                    {isChecklistOpen && opp.requirements && opp.requirements.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-card-border space-y-1.5">
                        {opp.requirements.map((req, idx) => {
                          const checked = doneReqs.has(idx);
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                const updated = toggleTrackedRequirement(user?.id, opp.id, idx);
                                setTrackedMap(updated);
                              }}
                              className="w-full text-left flex items-start gap-2 px-2.5 py-1.5 rounded-lg hover:bg-cream-fill/55 transition-colors cursor-pointer"
                            >
                              {checked ? (
                                <CheckSquare
                                  className="w-3.5 h-3.5 text-primary mt-0.5 flex-shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Square
                                  className="w-3.5 h-3.5 text-slate mt-0.5 flex-shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span
                                className={`text-xs ${
                                  checked ? 'line-through text-slate' : 'text-charcoal'
                                }`}
                              >
                                {req}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Explicit Confirmation Modal before setting stage to Applied */}
      {confirmAppliedTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-charcoal/45 backdrop-blur-xs p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-applied-title"
            className="w-full max-w-md rounded-2xl bg-card-white border border-card-border shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-card-border flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-warm-accent/14 text-warm-accent flex items-center justify-center flex-shrink-0 mt-0.5">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h2
                    id="confirm-applied-title"
                    className="font-editorial font-semibold text-lg text-charcoal"
                  >
                    Confirm application submitted
                  </h2>
                  <p className="text-xs text-body mt-0.5">
                    Only mark an opportunity as Applied after you have submitted it.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAppliedTarget(null)}
                aria-label="Cancel"
                className="p-1 rounded-md text-slate hover:text-charcoal hover:bg-cream-fill/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-2">
              <p className="text-sm font-semibold text-charcoal">
                {confirmAppliedTarget.opp.title}
              </p>
              <p className="text-xs text-slate">{confirmAppliedTarget.opp.org}</p>
            </div>

            <div className="px-5 py-3.5 border-t border-card-border bg-cream flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmAppliedTarget(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate hover:text-charcoal hover:bg-cream-fill/60 transition-colors cursor-pointer"
              >
                Keep in Preparing
              </button>
              <button
                type="button"
                onClick={handleConfirmApplied}
                disabled={isConfirmingApplied}
                className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                {isConfirmingApplied ? 'Saving...' : 'Confirm Applied'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
