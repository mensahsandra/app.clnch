import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MoreVertical,
  Trash2,
  Eye,
  Archive,
  ArchiveRestore,
  Target,
  ExternalLink,
  Copy,
  Check,
  Pencil,
  X,
  Maximize2,
  Globe,
  Award,
  Briefcase,
  BookOpen,
  Calendar,
  Compass,
  Lightbulb,
} from 'lucide-react';
import { type Opportunity } from '../types';
import { useAuth } from '../context/AuthContext';
import { useOpportunities } from '../context/OpportunitiesContext';
import { getValidAccessToken } from '../services/supabase';
import {
  TRACKING_STAGE_LABELS,
  TRACKING_UPDATED_EVENT,
  getTrackedEntry,
  startTrackingOpportunity,
  type TrackedOpportunityEntry,
} from '../utils/trackingStore';
import {
  CAPTURE_CHANNEL_LABELS,
  IMAGE_ORIGIN_LABELS,
  MEMORY_STATE_LABELS,
  VERIFICATION_STATUS_LABELS,
  buildCleanOpportunitySummary,
  extractSourceDomain,
  formatHonestDeadline,
  formatSavedRelative,
  resolveOpportunityMemoryState,
  sanitizeSafeHttpUrl,
  shouldHighlightAwardAmount,
  type CanonicalOpportunityMemory,
  type OpportunityImageOrigin,
} from '../../shared/opportunityMemory';

const CATEGORY_LABELS: Record<string, string> = {
  scholarship: 'Scholarship',
  fellowship: 'Fellowship',
  grant: 'Grant',
  accelerator: 'Accelerator',
  competition: 'Competition',
  programme: 'Programme',
  job: 'Job',
  conference: 'Conference',
  internship: 'Internship',
  events: 'Event',
};

const CATEGORY_FALLBACK_SURFACES: Record<
  string,
  { bg: string; ink: string; accent: string; Icon: typeof Award }
> = {
  scholarship: { bg: 'from-[#E8F1EC] via-[#F2F4EC] to-[#DCECE5]', ink: '#173B35', accent: '#0066D6', Icon: BookOpen },
  fellowship: { bg: 'from-[#E9EEF4] via-[#F4F5F0] to-[#DCE6F1]', ink: '#173B35', accent: '#0066D6', Icon: Award },
  grant: { bg: 'from-[#E4EFE7] via-[#F4F5EE] to-[#D6E6DA]', ink: '#173B35', accent: '#244B3F', Icon: Lightbulb },
  job: { bg: 'from-[#E9ECEF] via-[#F5F5F1] to-[#DDE4EA]', ink: '#173B35', accent: '#34443D', Icon: Briefcase },
  internship: { bg: 'from-[#EBF1EE] via-[#F6F5F0] to-[#DCE7E2]', ink: '#173B35', accent: '#0066D6', Icon: Briefcase },
  accelerator: { bg: 'from-[#F1EDE4] via-[#F7F6F0] to-[#E6DEC9]', ink: '#173B35', accent: '#9A6324', Icon: Compass },
  competition: { bg: 'from-[#EFECE6] via-[#F7F6F0] to-[#E4DDD0]', ink: '#173B35', accent: '#9A6324', Icon: Award },
  conference: { bg: 'from-[#EAEFE9] via-[#F5F5F0] to-[#DAE5DB]', ink: '#173B35', accent: '#244B3F', Icon: Calendar },
  events: { bg: 'from-[#EFEBE3] via-[#F7F6F0] to-[#E5DDD0]', ink: '#173B35', accent: '#9A6324', Icon: Calendar },
  programme: { bg: 'from-[#E7F0EE] via-[#F4F5F0] to-[#D8E7E3]', ink: '#173B35', accent: '#0066D6', Icon: BookOpen },
};

function toCanonicalMemory(opp: Opportunity): CanonicalOpportunityMemory {
  return {
    id: opp.id,
    title: opp.title,
    organization: opp.org,
    category: opp.category,
    status: opp.status,
    memoryState: opp.memoryState,
    verificationStatus: opp.verificationStatus,
    sourceUrl: opp.link,
    sourceTitle: opp.sourceTitle,
    sourceDomain: opp.sourceDomain || extractSourceDomain(opp.link),
    sourceContent: opp.sourceContent,
    imageUrl: opp.imageUrl,
    imageOrigin: opp.imageOrigin,
    imageStoragePath: opp.imageStoragePath,
    imageCapturedAt: opp.imageCapturedAt,
    amount: opp.award_value,
    fundingType: opp.fundingType,
    eligibility: opp.eligibility || (opp.eligibility_regions?.length ? opp.eligibility_regions.join(', ') : undefined),
    requirements: opp.requirements,
    deadline: opp.deadline,
    deadlineText: opp.deadlineText,
    location: opp.location,
    eligibilityRegions: opp.eligibility_regions,
    applicationUrl: opp.application_url,
    description: opp.description,
    evidenceRefs: opp.evidenceRefs,
    originalCaptureNote: opp.originalCaptureNote,
    userNotes: opp.userNotes,
    userCorrections: opp.userCorrections,
    captureChannel: opp.captureChannel,
    capturedAt: opp.capturedAt || opp.createdAt,
    lastInvestigatedAt: opp.lastInvestigatedAt,
    createdAt: opp.createdAt,
    archived: opp.archived,
  };
}

export interface OpportunityMemoryCardProps {
  opp: Opportunity;
  isSelected?: boolean;
  layout?: 'grid' | 'list';
  onClick?: (opp: Opportunity) => void;
}

/**
 * Editorial Visual Opportunity Memory Card.
 * Preserves CLNCH's warm archival palette, typography, hairline dividers,
 * real image provenance (never inventing official imagery), and exact user notes.
 */
export default function OpportunityMemoryCard({
  opp,
  isSelected,
  layout = 'grid',
  onClick,
}: OpportunityMemoryCardProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { deleteOpportunity, updateOpportunity } = useOpportunities();
  const [showMenu, setShowMenu] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(opp.userNotes ?? opp.originalCaptureNote ?? '');
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [trackedEntry, setTrackedEntry] = useState<TrackedOpportunityEntry | undefined>(() =>
    getTrackedEntry(user?.id, opp.id)
  );

  useEffect(() => {
    setImageError(false);
  }, [opp.imageUrl]);

  useEffect(() => {
    setTrackedEntry(getTrackedEntry(user?.id, opp.id));
    const sync = () => setTrackedEntry(getTrackedEntry(user?.id, opp.id));
    window.addEventListener(TRACKING_UPDATED_EVENT, sync);
    return () => window.removeEventListener(TRACKING_UPDATED_EVENT, sync);
  }, [user?.id, opp.id]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  const canonical = toCanonicalMemory(opp);
  const safeImageUrl = !imageError ? sanitizeSafeHttpUrl(opp.imageUrl) : null;
  const safeSourceUrl = sanitizeSafeHttpUrl(opp.link || opp.application_url);
  const domain = canonical.sourceDomain || extractSourceDomain(safeSourceUrl);
  const categoryText = CATEGORY_LABELS[opp.category] ?? opp.category;
  const deadlineInfo = formatHonestDeadline(opp.deadline, opp.deadlineText, { uppercaseLabel: true });
  const memoryState = resolveOpportunityMemoryState(canonical);
  const verificationStatus = opp.verificationStatus || 'source_captured';
  const verificationLabel = VERIFICATION_STATUS_LABELS[verificationStatus];
  const savedLabel = formatSavedRelative(opp.capturedAt || opp.createdAt);
  const channelLabel = opp.captureChannel ? CAPTURE_CHANNEL_LABELS[opp.captureChannel] : null;
  const showAmount = shouldHighlightAwardAmount(opp.category, opp.award_value);
  const displayNote = opp.userNotes?.trim() || opp.originalCaptureNote?.trim() || '';
  const imageOrigin: OpportunityImageOrigin = safeImageUrl
    ? opp.imageOrigin || 'og_image'
    : 'fallback_category';
  const fallback = CATEGORY_FALLBACK_SURFACES[opp.category] ?? CATEGORY_FALLBACK_SURFACES.programme;
  const FallbackIcon = fallback.Icon;

  const requirementsSummary =
    opp.requirements && opp.requirements.length > 0
      ? opp.requirements.slice(0, 2).join('; ') + (opp.requirements.length > 2 ? ` (+${opp.requirements.length - 2} more)` : '')
      : null;

  const eligibilitySummary =
    opp.eligibility?.trim() ||
    (opp.eligibility_regions && opp.eligibility_regions.length > 0
      ? opp.eligibility_regions.join(', ')
      : opp.location?.trim() || null);

  const handleCopySummary = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const summary = buildCleanOpportunitySummary(canonical);
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      /* ignore clipboard denial */
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const cleaned = noteDraft.trim();
    setSavingNote(true);
    setNoteError(null);
    // Preserve originalCaptureNote untouched when user edits their personal note.
    updateOpportunity(opp.id, { userNotes: cleaned });
    try {
      const token = await getValidAccessToken();
      if (token && !opp.id.startsWith('demo-')) {
        const res = await fetch(`/api/opportunities/${encodeURIComponent(opp.id)}/memory`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ user_notes: cleaned }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error || 'Could not save note to server.');
        }
      }
      setEditingNote(false);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Note saved locally; server sync pending.');
      setEditingNote(false);
    } finally {
      setSavingNote(false);
    }
  };

  const isHorizontal = layout === 'list';

  return (
    <article
      className={`group flex flex-col ${opp.archived ? 'opacity-70' : ''}`}
      onClick={() => onClick?.(opp)}
    >
      {/* Main editorial opportunity card */}
      <div
        className={`relative bg-card-white rounded-xl overflow-hidden cursor-pointer transition-colors duration-200 ${
          isSelected
            ? 'border-2 border-primary'
            : 'border border-card-border hover:border-charcoal/35'
        } ${isHorizontal ? 'flex flex-col md:flex-row items-stretch' : 'flex flex-col'}`}
      >
        {/* Hero media panel (upper on grid, left editorial column on list) */}
        <div
          className={`relative overflow-hidden bg-cream-fill flex-shrink-0 ${
            isHorizontal
              ? 'w-full md:w-64 lg:w-72 h-48 md:h-auto'
              : 'w-full aspect-[16/10]'
          }`}
        >
          {safeImageUrl ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxOpen(true);
              }}
              aria-label={`Open full image for ${opp.title}`}
              className="relative w-full h-full block cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <img
                src={safeImageUrl}
                alt={opp.title || opp.org}
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              />
              {/* Subtle top scrim for legible organization/category overlay */}
              <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/60 via-black/25 to-transparent pointer-events-none" />
              <div className="absolute bottom-2.5 right-2.5 w-7 h-7 rounded-md bg-black/55 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
            </button>
          ) : (
            <div
              className={`w-full h-full bg-gradient-to-br ${fallback.bg} flex flex-col justify-between p-4 select-none`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium tracking-wide" style={{ color: fallback.ink }}>
                <span className="truncate">{opp.org}</span>
                <span className="shrink-0 opacity-75">{categoryText}</span>
              </div>
              <div className="flex flex-col items-start gap-2 my-auto py-2">
                <FallbackIcon
                  className="w-7 h-7 opacity-75"
                  style={{ color: fallback.accent }}
                  aria-hidden="true"
                />
                <p
                  className="font-editorial text-base leading-snug line-clamp-2 max-w-[24ch]"
                  style={{ color: fallback.ink }}
                >
                  {opp.title}
                </p>
              </div>
              <span className="text-[10px] tracking-wide uppercase" style={{ color: fallback.ink, opacity: 0.55 }}>
                No official image captured
              </span>
            </div>
          )}

          {/* Top header identity over hero image */}
          {safeImageUrl && (
            <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 px-3.5 py-3 pointer-events-none text-white text-[11px] font-medium tracking-wide">
              <span className="truncate drop-shadow-sm">{opp.org}</span>
              <span className="shrink-0 uppercase tracking-[0.08em] text-[10px] drop-shadow-sm">
                {categoryText}
              </span>
            </div>
          )}
        </div>

        {/* Editorial content column */}
        <div className="flex-1 min-w-0 p-5 flex flex-col justify-between gap-4">
          <div>
            {/* Deadline kicker + action menu */}
            <div className="flex items-start justify-between gap-3 mb-2">
              <p
                className={`text-[11px] font-semibold tracking-[0.1em] uppercase tabular-nums ${
                  deadlineInfo.isExpired
                    ? 'text-[#B42318]'
                    : deadlineInfo.isApproaching
                    ? 'text-[#9A6324]'
                    : deadlineInfo.isMissing
                    ? 'text-slate'
                    : 'text-charcoal/80'
                }`}
              >
                {deadlineInfo.label}
              </p>
              <div className="relative flex-shrink-0 -mt-1 -mr-1">
                <button
                  type="button"
                  aria-label="Opportunity actions"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu((prev) => !prev);
                  }}
                  className="p-1.5 rounded-md hover:bg-cream-fill text-slate hover:text-charcoal transition-colors cursor-pointer"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
                {showMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowMenu(false);
                      }}
                    />
                    <div className="absolute right-0 top-full mt-1 bg-card-white border border-card-border rounded-lg shadow-lg py-1 z-50 min-w-[164px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClick?.(opp);
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Open details
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (trackedEntry) {
                            navigate(`/tracking?opp=${encodeURIComponent(opp.id)}`);
                          } else {
                            startTrackingOpportunity(user?.id, opp.id, { stage: 'considering' });
                          }
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
                      >
                        <Target className="w-3.5 h-3.5 text-primary" />
                        {trackedEntry ? 'Open in Tracking' : 'Start tracking'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setNoteDraft(opp.userNotes ?? opp.originalCaptureNote ?? '');
                          setEditingNote(true);
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit my note
                      </button>
                      <div className="border-t border-card-border my-1" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateOpportunity(opp.id, { archived: !opp.archived });
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
                      >
                        {opp.archived ? (
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                        {opp.archived ? 'Unarchive' : 'Archive'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteOpportunity(opp.id);
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-[#B42318] hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Editorial title */}
            <h3 className="font-editorial text-[22px] leading-[1.2] tracking-[-0.015em] text-charcoal font-medium mb-1.5 [text-wrap:balance]">
              {opp.title}
            </h3>

            {/* Prominent award value where relevant (never forced on jobs without compensation) */}
            {showAmount && opp.award_value && (
              <p className="font-editorial text-[19px] text-primary font-medium tabular-nums mb-3">
                {opp.award_value}
                {opp.fundingType ? (
                  <span className="font-sans text-xs font-normal text-slate ml-2">
                    {opp.fundingType}
                  </span>
                ) : null}
              </p>
            )}

            {/* Structured labelled rows separated by hairline dividers */}
            {(showAmount || eligibilitySummary || requirementsSummary || opp.location) && (
              <dl className="divide-y divide-card-border/70 border-t border-card-border/70 mt-3 text-[12.5px]">
                {showAmount && opp.award_value && (
                  <div className="py-2 grid grid-cols-[76px_1fr] gap-3 items-baseline">
                    <dt className="text-[10px] font-semibold tracking-[0.09em] uppercase text-slate">
                      Amount
                    </dt>
                    <dd className="text-charcoal leading-snug">
                      {opp.award_value}
                      {opp.fundingType ? `, ${opp.fundingType}` : ''}
                    </dd>
                  </div>
                )}
                {eligibilitySummary && (
                  <div className="py-2 grid grid-cols-[76px_1fr] gap-3 items-baseline">
                    <dt className="text-[10px] font-semibold tracking-[0.09em] uppercase text-slate">
                      Who
                    </dt>
                    <dd className="text-charcoal leading-snug line-clamp-2">
                      {eligibilitySummary}
                    </dd>
                  </div>
                )}
                {requirementsSummary && (
                  <div className="py-2 grid grid-cols-[76px_1fr] gap-3 items-baseline">
                    <dt className="text-[10px] font-semibold tracking-[0.09em] uppercase text-slate">
                      You need
                    </dt>
                    <dd className="text-charcoal leading-snug line-clamp-2">
                      {requirementsSummary}
                    </dd>
                  </div>
                )}
                {!eligibilitySummary && opp.location && (
                  <div className="py-2 grid grid-cols-[76px_1fr] gap-3 items-baseline">
                    <dt className="text-[10px] font-semibold tracking-[0.09em] uppercase text-slate">
                      Where
                    </dt>
                    <dd className="text-charcoal leading-snug">{opp.location}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          {/* Source link footer */}
          <div className="pt-2.5 border-t border-card-border/70 flex items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-1.5 text-[11.5px] text-slate">
              <Globe className="w-3.5 h-3.5 shrink-0 text-slate/70" aria-hidden="true" />
              {safeSourceUrl ? (
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="truncate text-charcoal hover:text-primary hover:underline transition-colors"
                >
                  {domain || safeSourceUrl}
                </a>
              ) : (
                <span className="truncate">Source link not captured</span>
              )}
              {safeSourceUrl && (
                <ExternalLink className="w-3 h-3 shrink-0 opacity-60" aria-hidden="true" />
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopySummary}
                aria-label="Copy clean summary"
                title="Copy clean summary"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate hover:text-charcoal hover:bg-cream-fill transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedSummary ? (
                  <>
                    <Check className="w-3 h-3 text-primary" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span className="hidden sm:inline">Copy</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClick?.(opp);
                }}
                className="text-[11.5px] font-semibold text-primary hover:underline whitespace-nowrap cursor-pointer"
              >
                Open →
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Below-card Personal Memory Strip (clean unboxed metadata — zero pills) */}
      <div className="px-1 pt-2.5 pb-1 space-y-1 text-[12px]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate">
          <span>{savedLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{categoryText}</span>
          <span aria-hidden="true">·</span>
          <span>{verificationLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="text-charcoal font-medium">{MEMORY_STATE_LABELS[memoryState]}</span>
          {channelLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>via {channelLabel}</span>
            </>
          )}
          {trackedEntry && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-primary font-medium">
                Tracking ({TRACKING_STAGE_LABELS[trackedEntry.stage]})
              </span>
            </>
          )}
        </div>

        {editingNote ? (
          <form
            onSubmit={handleSaveNote}
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col sm:flex-row gap-2 pt-1"
          >
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Why did you save this?"
              className="flex-1 bg-card-white border border-card-border rounded-lg px-2.5 py-1.5 text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-primary/30"
              autoFocus
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="submit"
                disabled={savingNote}
                className="px-3 py-1.5 rounded-lg bg-primary text-white text-[11px] font-semibold hover:bg-primary-hover transition-colors cursor-pointer disabled:opacity-60"
              >
                {savingNote ? 'Saving...' : 'Save note'}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingNote(false);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-card-border text-[11px] text-slate hover:text-charcoal cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <p className="text-[12px] leading-relaxed text-body">
              {displayNote ? (
                <>
                  <span className="font-semibold text-charcoal">Your note:</span>{' '}
                  <span className="italic">&ldquo;{displayNote}&rdquo;</span>
                </>
              ) : (
                <span className="text-slate">No personal note added yet.</span>
              )}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setNoteDraft(opp.userNotes ?? opp.originalCaptureNote ?? '');
                setEditingNote(true);
              }}
              className="text-[11px] text-slate hover:text-primary shrink-0 cursor-pointer whitespace-nowrap"
            >
              {displayNote ? 'Edit note' : 'Add note'}
            </button>
          </div>
        )}
        {noteError && (
          <p className="text-[11px] text-[#9A6324]">{noteError}</p>
        )}
      </div>

      {/* Full-size Image Provenance Lightbox */}
      {lightboxOpen && safeImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Image preview for ${opp.title}`}
          className="fixed inset-0 z-[120] bg-black/80 flex items-center justify-center p-4 sm:p-8"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(false);
          }}
        >
          <div
            className="relative max-w-3xl w-full bg-card-white rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-card-border">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-charcoal truncate">{opp.title}</p>
                <p className="text-[11px] text-slate truncate">
                  {IMAGE_ORIGIN_LABELS[imageOrigin]}
                  {opp.imageCapturedAt ? ` · Captured ${formatSavedRelative(opp.imageCapturedAt).replace(/^Saved\s+/i, '')}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close image preview"
                className="p-1.5 rounded-md hover:bg-cream-fill text-slate hover:text-charcoal cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-[#171918] flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img
                src={safeImageUrl}
                alt={opp.title || opp.org}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[70vh] object-contain"
              />
            </div>
            {safeSourceUrl && (
              <div className="px-4 py-2.5 border-t border-card-border flex items-center justify-between gap-2 text-xs">
                <span className="text-slate truncate">{domain || safeSourceUrl}</span>
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
                >
                  <span>Open source page</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
