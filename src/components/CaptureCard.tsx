import { useState, useMemo, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  Circle,
  ClipboardCheck,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Layers,
  MapPin,
  MessageSquare,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  StickyNote,
  Target,
  Ticket,
  UserCheck,
  X,
} from 'lucide-react';
import type { Opportunity } from '../types';
import type {
  Artifact,
  CaptureChecklistItem,
  CaptureChecklistStatus,
  ClnchPreparedAction,
  ContentUnderstanding,
} from '../types/intelligence';
import type { AssessmentResult } from '../services/intelligenceService';
import type { StoredCaptureMeta } from '../services/captureService';
import {
  computeChecklistSummary,
  deriveRecommendedSteps,
  type NormalizedCaptureKind,
} from '../utils/captureChecklist';

export type CaptureCardTabId =
  | 'live'
  | 'details'
  | 'eligibility'
  | 'plan'
  | 'documents';

export interface CaptureCardProps {
  url?: string;
  title?: string;
  org?: string;
  category?: string;
  description?: string;
  deadline?: string;
  deadlineText?: string;
  awardValue?: string;
  location?: string;
  requirements?: string[];
  eligibilityRegions?: string[];
  createdAt?: string;
  opportunity?: Opportunity | null;
  contentUnderstanding?: ContentUnderstanding | null;
  captureMeta?: StoredCaptureMeta | null;
  assessment?: AssessmentResult | null;
  artifacts?: Artifact[];
  preparedAction?: ClnchPreparedAction | null;
  checklistItems?: CaptureChecklistItem[];
  checklistStatus?: CaptureChecklistStatus;
  recommendedSteps?: string[];
  onToggleChecklistItem?: (itemId: string) => void;
  onAddChecklistItem?: (label: string) => void;
  activeTab?: CaptureCardTabId;
  onTabChange?: (tab: CaptureCardTabId) => void;
  isBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onAssessFit?: () => void;
  assessingFit?: boolean;
  onAskClnch?: (prompt: string) => void;
  onOpenDocuments?: () => void;
  onOpenChecklist?: () => void;
  onUpdateNote?: (nextNote: string) => void;
}

const OPPORTUNITY_CATEGORIES = new Set([
  'fellowship',
  'scholarship',
  'grant',
  'job',
  'internship',
  'accelerator',
  'university_programme',
  'research_opportunity',
]);

const EVENT_CATEGORIES = new Set(['conference', 'event', 'events']);

function isValidExternalHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(trimmed);
      return parsed.origin !== window.location.origin;
    } catch {
      return false;
    }
  }
  return true;
}

function isUrlLikeString(value?: string): boolean {
  if (!value) return false;
  const t = value.trim();
  return /^https?:\/\//i.test(t) || /^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(t);
}

function deriveReadableTitle(
  candidates: Array<string | undefined>,
  domain?: string,
  fallback = 'Captured Context'
): string {
  for (const raw of candidates) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (!isUrlLikeString(trimmed)) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      const slug = parsed.pathname.split('/').filter(Boolean).pop();
      if (slug && slug.length > 2) {
        return slug
          .replace(/\.[a-z0-9]+$/i, '')
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
      }
    } catch {
      /* ignore URL parse issues */
    }
  }
  if (domain) {
    const cleanHost = domain.split('.')[0];
    if (cleanHost) {
      return cleanHost.charAt(0).toUpperCase() + cleanHost.slice(1);
    }
  }
  return fallback;
}

function formatCategoryBadge(rawCategory: string, kind: NormalizedCaptureKind): string {
  const lower = rawCategory.toLowerCase().trim();
  if (!lower) {
    if (kind === 'screenshot') return 'Screenshot';
    if (kind === 'document') return 'Document';
    if (kind === 'note') return 'Note';
    if (kind === 'event') return 'Event';
    if (kind === 'research_paper') return 'Research';
    if (kind === 'webpage') return 'Website';
    return 'Capture';
  }
  if (lower === 'events' || lower === 'event' || lower === 'conference') return 'Event';
  if (lower === 'research_paper' || lower === 'research_opportunity') return 'Research';
  if (lower === 'webpage' || lower === 'link') return 'Website';
  if (lower === 'university_programme') return 'Programme';
  if (lower === 'contact_page') return 'Contact';
  if (lower === 'terms_policy') return 'Policy';
  if (lower === 'image') return 'Screenshot';
  return lower
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatReadableDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getFactIcon(label: string) {
  const lower = label.toLowerCase();
  if (lower.includes('deadline') || lower.includes('date') || lower.includes('captured')) {
    return Calendar;
  }
  if (lower.includes('location')) {
    return MapPin;
  }
  if (lower.includes('type') || lower.includes('format')) {
    return GraduationCap;
  }
  return Layers;
}

export default function CaptureCard({
  url,
  title,
  org,
  category,
  description,
  deadline,
  deadlineText,
  awardValue,
  location,
  requirements = [],
  eligibilityRegions = [],
  createdAt,
  opportunity,
  contentUnderstanding,
  captureMeta,
  assessment,
  artifacts = [],
  preparedAction,
  checklistItems = [],
  checklistStatus: externalChecklistStatus,
  recommendedSteps: customRecommendedSteps,
  onToggleChecklistItem,
  onAddChecklistItem,
  activeTab: controlledTab,
  onTabChange,
  isBookmarked = false,
  onToggleBookmark,
  onAssessFit,
  assessingFit = false,
  onAskClnch,
  onOpenDocuments,
  onOpenChecklist,
  onUpdateNote,
}: CaptureCardProps) {
  const [internalTab, setInternalTab] = useState<CaptureCardTabId>('details');
  const activeTab = controlledTab ?? internalTab;
  const selectTab = (next: CaptureCardTabId) => {
    if (next === 'live') {
      setIframeLoading(true);
      setIframeError(false);
    }
    if (onTabChange) {
      onTabChange(next);
    } else {
      setInternalTab(next);
    }
  };

  const [newTaskText, setNewTaskText] = useState('');
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);
  const [iframeLoading, setIframeLoading] = useState(true);
  const [iframeError, setIframeError] = useState(false);
  const [showImageLightbox, setShowImageLightbox] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(captureMeta?.reason?.trim() || '');
  const menuRef = useRef<HTMLDivElement>(null);
  const cardTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editingNote) {
      setNoteDraft(captureMeta?.reason?.trim() || '');
    }
  }, [captureMeta?.reason, editingNote]);

  const effectiveUrl = useMemo(() => {
    const candidate = url || contentUnderstanding?.sourceUrl || captureMeta?.sourceUrl;
    return isValidExternalHttpUrl(candidate) ? candidate!.trim() : undefined;
  }, [url, contentUnderstanding?.sourceUrl, captureMeta?.sourceUrl]);

  const { domain, faviconUrl } = useMemo(() => {
    if (!effectiveUrl) return { domain: undefined, faviconUrl: undefined };
    try {
      const clean = new URL(effectiveUrl).hostname.replace(/^www\./, '');
      return {
        domain: clean,
        faviconUrl: `https://www.google.com/s2/favicons?domain=${clean}&sz=64`,
      };
    } catch {
      return { domain: undefined, faviconUrl: undefined };
    }
  }, [effectiveUrl]);

  useEffect(() => {
    setFaviconFailed(false);
  }, [faviconUrl]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('click', onOutside);
    return () => window.removeEventListener('click', onOutside);
  }, [menuOpen]);

  const rawCategory = (
    contentUnderstanding?.category ||
    category ||
    captureMeta?.captureType ||
    ''
  ).toLowerCase();

  const normalizedKind: NormalizedCaptureKind = useMemo(() => {
    if (captureMeta?.captureType === 'screenshot' && !effectiveUrl) return 'screenshot';
    if (captureMeta?.captureType === 'document' && !effectiveUrl) return 'document';
    if (
      (captureMeta?.captureType === 'note' || captureMeta?.captureType === 'conversation') &&
      !effectiveUrl &&
      !contentUnderstanding?.isOpportunity
    ) {
      return 'note';
    }
    if (rawCategory === 'image') return 'screenshot';
    if (rawCategory === 'document') return 'document';
    if (rawCategory === 'research_paper') return 'research_paper';
    if (EVENT_CATEGORIES.has(rawCategory)) return 'event';
    if (contentUnderstanding?.isOpportunity || OPPORTUNITY_CATEGORIES.has(rawCategory)) {
      return 'opportunity';
    }
    if (!effectiveUrl) {
      if (captureMeta?.thumbnailDataUrl) return 'screenshot';
      if (captureMeta?.fileName) return 'document';
      return 'note';
    }
    return 'webpage';
  }, [
    captureMeta?.captureType,
    captureMeta?.thumbnailDataUrl,
    captureMeta?.fileName,
    effectiveUrl,
    contentUnderstanding?.isOpportunity,
    rawCategory,
  ]);

  const displayTitle = useMemo(
    () =>
      deriveReadableTitle(
        [title, contentUnderstanding?.title, captureMeta?.title],
        domain,
        normalizedKind === 'screenshot'
          ? 'Captured Screenshot'
          : normalizedKind === 'document'
            ? 'Captured Document'
            : normalizedKind === 'note'
              ? 'Saved Note'
              : 'Captured Context'
      ),
    [title, contentUnderstanding?.title, captureMeta?.title, domain, normalizedKind]
  );

  const displayOrg = useMemo(() => {
    const candidate =
      org ||
      contentUnderstanding?.organization ||
      captureMeta?.sourceLabel ||
      domain;
    if (candidate && !isUrlLikeString(candidate)) {
      return candidate.trim();
    }
    if (domain) return domain;
    return normalizedKind === 'screenshot'
      ? 'Screenshot'
      : normalizedKind === 'document'
        ? 'Document'
        : normalizedKind === 'note'
          ? 'Personal Note'
          : 'Web Source';
  }, [org, contentUnderstanding?.organization, captureMeta?.sourceLabel, domain, normalizedKind]);

  const categoryBadge = formatCategoryBadge(rawCategory, normalizedKind);

  const sourceArtifacts = useMemo(
    () => artifacts.filter((a) => a.category === 'sources'),
    [artifacts]
  );
  const documentArtifacts = useMemo(
    () => artifacts.filter((a) => a.category === 'documents'),
    [artifacts]
  );
  const draftArtifacts = useMemo(
    () => artifacts.filter((a) => a.category === 'drafts'),
    [artifacts]
  );
  const researchArtifacts = useMemo(
    () => artifacts.filter((a) => a.category === 'research'),
    [artifacts]
  );

  // Strict provenance check: only show "Verified source" when genuinely backed by retrieved source data
  const isSourceVerified = useMemo(() => {
    if (!effectiveUrl) return false;
    if (sourceArtifacts.length > 0) {
      return sourceArtifacts.some((s) => s.metadata?.retrieved === true);
    }
    return Boolean(
      opportunity?.id &&
        !opportunity.id.startsWith('sess-') &&
        (opportunity.description || (opportunity.requirements && opportunity.requirements.length > 0))
    );
  }, [effectiveUrl, sourceArtifacts, opportunity]);

  const resolvedDescription = description || captureMeta?.summary || '';

  const resolvedDeadline =
    deadline && !/unspecified|none/i.test(deadline)
      ? formatReadableDate(deadline) || deadline
      : deadlineText && !/rolling \/ unspecified|unspecified/i.test(deadlineText)
        ? deadlineText
        : undefined;

  const checklistSummary = useMemo(
    () => computeChecklistSummary(checklistItems),
    [checklistItems]
  );
  const effectiveChecklistStatus = externalChecklistStatus || checklistSummary.status;

  const resolvedRecommendedSteps = useMemo(
    () =>
      deriveRecommendedSteps({
        kind: normalizedKind,
        isOpportunity: normalizedKind === 'opportunity' || Boolean(contentUnderstanding?.isOpportunity),
        assessment,
        checklistItems,
        customSteps: customRecommendedSteps,
      }),
    [normalizedKind, contentUnderstanding?.isOpportunity, assessment, checklistItems, customRecommendedSteps]
  );

  const availableTabs = useMemo(() => {
    const tabs: Array<{ id: CaptureCardTabId; label: string; icon: typeof Layers }> = [
      { id: 'details', label: 'Overview', icon: Layers },
    ];
    if (effectiveUrl) {
      tabs.push({ id: 'live', label: 'Live Site', icon: Monitor });
    }
    if (
      normalizedKind === 'opportunity' ||
      requirements.length > 0 ||
      eligibilityRegions.length > 0 ||
      Boolean(assessment)
    ) {
      tabs.push({ id: 'eligibility', label: 'Eligibility', icon: UserCheck });
    }
    if (
      normalizedKind === 'opportunity' ||
      normalizedKind === 'event' ||
      checklistItems.length > 0 ||
      Boolean(resolvedDeadline) ||
      Boolean(preparedAction) ||
      draftArtifacts.length > 0
    ) {
      tabs.push({ id: 'plan', label: 'Checklist', icon: CheckSquare });
    }
    if (
      captureMeta?.thumbnailDataUrl ||
      captureMeta?.fileName ||
      documentArtifacts.length > 0 ||
      draftArtifacts.length > 0
    ) {
      tabs.push({ id: 'documents', label: 'Documents', icon: FileText });
    }
    return tabs;
  }, [
    effectiveUrl,
    normalizedKind,
    requirements.length,
    eligibilityRegions.length,
    assessment,
    checklistItems.length,
    resolvedDeadline,
    preparedAction,
    draftArtifacts.length,
    captureMeta?.thumbnailDataUrl,
    captureMeta?.fileName,
    documentArtifacts.length,
  ]);

  useEffect(() => {
    if (!availableTabs.some((t) => t.id === activeTab)) {
      selectTab('details');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableTabs, activeTab]);

  const researchAuthors = useMemo(() => {
    const kd = contentUnderstanding?.keyDetails;
    if (!kd) return undefined;
    const rawAuthors = kd.authors ?? kd.author;
    if (Array.isArray(rawAuthors)) {
      return rawAuthors.filter((a): a is string => typeof a === 'string' && a.trim().length > 0).join(', ');
    }
    if (typeof rawAuthors === 'string' && rawAuthors.trim()) {
      return rawAuthors.trim();
    }
    return undefined;
  }, [contentUnderstanding?.keyDetails]);

  const atAGlanceFacts = useMemo(() => {
    if (normalizedKind === 'opportunity' || normalizedKind === 'event') {
      return [
        {
          label: normalizedKind === 'event' ? 'Date' : 'Deadline',
          value: resolvedDeadline || 'Not stated in source',
          isKnown: Boolean(resolvedDeadline),
          highlight: Boolean(resolvedDeadline),
        },
        {
          label: rawCategory === 'job' ? 'Compensation' : 'Funding',
          value: awardValue || 'Not stated in source',
          isKnown: Boolean(awardValue),
          highlight: false,
        },
        {
          label: 'Location',
          value: location || 'Not stated in source',
          isKnown: Boolean(location),
          highlight: false,
        },
        {
          label: normalizedKind === 'event' ? 'Format' : 'Type',
          value: categoryBadge || 'Not specified',
          isKnown: Boolean(categoryBadge),
          highlight: false,
        },
      ];
    }

    const items: Array<{ label: string; value: string; isKnown: boolean; highlight: boolean }> = [];

    if (categoryBadge && categoryBadge !== 'Capture') {
      items.push({
        label: 'Type',
        value: categoryBadge,
        isKnown: true,
        highlight: false,
      });
    }
    if (location) {
      items.push({ label: 'Location', value: location, isKnown: true, highlight: false });
    }
    if (normalizedKind === 'research_paper' && researchAuthors) {
      items.push({ label: 'Authors', value: researchAuthors, isKnown: true, highlight: false });
    }
    if (captureMeta?.fileName) {
      items.push({
        label: 'Document',
        value: [captureMeta.fileName, captureMeta.fileType, captureMeta.fileSize]
          .filter(Boolean)
          .join(' · '),
        isKnown: true,
        highlight: false,
      });
    }
    if (captureMeta?.threadLabel) {
      items.push({ label: 'Thread', value: captureMeta.threadLabel, isKnown: true, highlight: false });
    }
    if (domain) {
      items.push({ label: 'Source', value: domain, isKnown: true, highlight: false });
    }
    const savedLabel = formatReadableDate(createdAt || captureMeta?.createdAt);
    if (savedLabel) {
      items.push({ label: 'Captured', value: savedLabel, isKnown: true, highlight: false });
    }

    return items.slice(0, 4);
  }, [
    categoryBadge,
    normalizedKind,
    location,
    awardValue,
    rawCategory,
    resolvedDeadline,
    researchAuthors,
    captureMeta?.fileName,
    captureMeta?.fileType,
    captureMeta?.fileSize,
    captureMeta?.threadLabel,
    captureMeta?.createdAt,
    domain,
    createdAt,
  ]);

  const aiInsightText = useMemo(() => {
    if (assessment?.summary) return assessment.summary;
    if (contentUnderstanding?.summary) return contentUnderstanding.summary;
    if (researchArtifacts[0]?.content) return researchArtifacts[0].content;
    if (captureMeta?.summary && captureMeta.summary !== resolvedDescription) {
      return captureMeta.summary;
    }
    return undefined;
  }, [
    assessment?.summary,
    contentUnderstanding?.summary,
    researchArtifacts,
    captureMeta?.summary,
    resolvedDescription,
  ]);

  const userSavedReason = useMemo(() => {
    const r = captureMeta?.reason?.trim();
    return r || undefined;
  }, [captureMeta?.reason]);

  const showEligibilityCard =
    normalizedKind === 'opportunity' ||
    requirements.length > 0 ||
    eligibilityRegions.length > 0 ||
    Boolean(assessment);

  const showProfileFitCard =
    normalizedKind === 'opportunity' || Boolean(assessment);

  const hasExtraExtractedNotes = Boolean(
    normalizedKind !== 'opportunity' &&
      (researchArtifacts.length > 0 ||
        documentArtifacts.length > 0 ||
        sourceArtifacts[0]?.content)
  );

  const showChecklistSection =
    checklistItems.length > 0 ||
    normalizedKind === 'opportunity' ||
    normalizedKind === 'event';

  // Build Eligibility row items keeping confirmed vs unverified clearly distinct
  const eligibilityRowItems = useMemo(() => {
    const items: Array<{ label: string; confirmed: boolean }> = [];
    if (assessment) {
      for (const m of assessment.matching_criteria) {
        items.push({ label: m, confirmed: true });
      }
      for (const u of assessment.missing_criteria) {
        items.push({ label: u, confirmed: false });
      }
      if (items.length === 0) {
        for (const req of requirements) {
          items.push({ label: `${req} (verify on source)`, confirmed: false });
        }
      }
    } else {
      for (const req of requirements) {
        items.push({ label: `${req} (verify on source)`, confirmed: false });
      }
    }
    return items.slice(0, 6);
  }, [assessment, requirements]);

  const handleOpenExternal = () => {
    if (!effectiveUrl) return;
    window.open(effectiveUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyUrl = () => {
    if (!effectiveUrl) return;
    navigator.clipboard?.writeText(effectiveUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
    setMenuOpen(false);
  };

  const handleCopyDraft = (id: string, content: string) => {
    navigator.clipboard?.writeText(content).catch(() => {});
    setCopiedDraftId(id);
    setTimeout(() => setCopiedDraftId(null), 1800);
  };

  const handleAddChecklistSubmit = () => {
    const clean = newTaskText.trim();
    if (!clean || !onAddChecklistItem) return;
    onAddChecklistItem(clean);
    setNewTaskText('');
  };

  const handleOpenChecklist = () => {
    if (availableTabs.some((t) => t.id === 'plan')) {
      selectTab('plan');
      cardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      onOpenChecklist?.();
    }
  };

  const handleSaveNote = () => {
    const cleaned = noteDraft.trim();
    onUpdateNote?.(cleaned);
    setEditingNote(false);
  };

  const renderHeaderIcon = () => {
    if (faviconUrl && !faviconFailed) {
      return (
        <img
          src={faviconUrl}
          alt={`${displayOrg} icon`}
          className="w-5 h-5 rounded-sm object-contain"
          onError={() => setFaviconFailed(true)}
        />
      );
    }
    switch (normalizedKind) {
      case 'opportunity':
        return <GraduationCap className="w-4 h-4 text-[#0066D6]" />;
      case 'event':
        return <Ticket className="w-4 h-4 text-[#0066D6]" />;
      case 'research_paper':
        return <BookOpen className="w-4 h-4 text-[#0066D6]" />;
      case 'screenshot':
        return <ImageIcon className="w-4 h-4 text-[#0066D6]" />;
      case 'document':
        return <FileText className="w-4 h-4 text-[#0066D6]" />;
      case 'note':
        return captureMeta?.captureType === 'conversation' ? (
          <MessageSquare className="w-4 h-4 text-[#0066D6]" />
        ) : (
          <StickyNote className="w-4 h-4 text-[#0066D6]" />
        );
      default:
        return effectiveUrl ? (
          <Globe className="w-4 h-4 text-[#0066D6]" />
        ) : (
          <Briefcase className="w-4 h-4 text-[#0066D6]" />
        );
    }
  };

  const renderProfileFitBar = () => {
    if (!assessment) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-3 flex-1 min-w-0">
          <p className="text-xs text-[#4A554E] leading-relaxed">
            No profile fit check run yet — compare this against your stored profile to see strengths and gaps.
          </p>
          {onAssessFit && (
            <button
              type="button"
              onClick={onAssessFit}
              disabled={assessingFit}
              className="px-3 py-1.5 rounded-full bg-white border border-[#8CCCF2] text-xs font-semibold text-[#0066D6] hover:bg-[#E5F3FC] disabled:opacity-50 whitespace-nowrap cursor-pointer transition-colors"
            >
              {assessingFit ? 'Assessing…' : 'Check profile fit'}
            </button>
          )}
        </div>
      );
    }

    const confirmedMatches = assessment.matching_criteria || [];
    const missingCriteria = assessment.missing_criteria || [];
    const rawPercentage = (assessment as AssessmentResult & { fit_percentage?: unknown }).fit_percentage;
    const hasDefensiblePercentage =
      typeof rawPercentage === 'number' &&
      Number.isFinite(rawPercentage) &&
      rawPercentage >= 0 &&
      rawPercentage <= 100 &&
      confirmedMatches.length + missingCriteria.length > 0;
    const pct = hasDefensiblePercentage ? Math.round(rawPercentage) : null;
    const ratingLabel =
      assessment.fit_rating === 'strong'
        ? 'Strong fit'
        : assessment.fit_rating === 'moderate'
          ? 'Moderate fit'
          : 'Low fit';

    return (
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 flex-1 min-w-0">
        {pct !== null && (
          <div className="flex-shrink-0 space-y-1.5 min-w-[120px]">
            <span className="text-xl font-bold text-[#142019] tabular-nums leading-none block">
              {pct}%
            </span>
            <div className="w-28 sm:w-32 h-1.5 rounded-full bg-[#D4ECFA] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0066D6]"
                style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
              />
            </div>
          </div>
        )}

        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap flex-shrink-0 w-fit ${
            assessment.fit_rating === 'strong'
              ? 'bg-[#E5F3FC] text-[#004B9E]'
              : assessment.fit_rating === 'moderate'
                ? 'bg-[#FDF0E2] text-[#B2541C]'
                : 'bg-red-50 text-red-700'
          }`}
        >
          {ratingLabel}
        </span>

        <p className="text-xs text-[#2B352F] leading-snug flex-1 min-w-0">
          {assessment.summary}
        </p>
      </div>
    );
  };

  const renderProfileFitDetailedContent = () => {
    if (!assessment) return null;
    const confirmedMatches = assessment.matching_criteria || [];
    const missingCriteria = assessment.missing_criteria || [];
    const uncertainties = missingCriteria.filter((item) =>
      /lack of|missing|unclear|provide|confirm|verify|clarify|no record|not provided/i.test(item)
    );
    const hardMissing = missingCriteria.filter((item) => !uncertainties.includes(item));
    const rawPercentage = (assessment as AssessmentResult & { fit_percentage?: unknown }).fit_percentage;
    const hasDefensiblePercentage =
      typeof rawPercentage === 'number' &&
      Number.isFinite(rawPercentage) &&
      rawPercentage >= 0 &&
      rawPercentage <= 100 &&
      confirmedMatches.length + missingCriteria.length > 0;

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex-1 min-w-[200px]">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                  assessment.fit_rating === 'strong'
                    ? 'bg-[#E5F3FC] text-[#004B9E] border border-[#8CCCF2]'
                    : assessment.fit_rating === 'moderate'
                      ? 'bg-[#FDF0E2] text-[#B2541C] border border-[#F0D1B2]'
                      : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {assessment.fit_rating} fit
              </span>
              {hasDefensiblePercentage && (
                <span className="text-xs font-semibold text-[#0066D6] tabular-nums">
                  {Math.round(rawPercentage)}% criteria match
                </span>
              )}
            </div>
            <p className="text-xs text-[#313B35] leading-relaxed">
              {assessment.summary}
            </p>
            <p className="text-[11px] text-[#5C6760] mt-1">
              Based on your stored profile and extracted requirements. Official eligibility depends on the source criteria.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-[#EDF4E4] border border-[#D8E6C7] space-y-2">
            <span className="text-xs font-bold text-[#164A33] block">
              Relevant Strengths (Confirmed)
            </span>
            {confirmedMatches.length > 0 ? (
              <ul className="space-y-1.5">
                {confirmedMatches.map((item, idx) => (
                  <li key={idx} className="text-xs text-[#1B2B21] flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2B8A3E] flex-shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#384B3F]">
                No confirmed profile matches verified against criteria yet.
              </p>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-[#FDF0E2] border border-[#F2DEC8] space-y-2">
            <span className="text-xs font-bold text-[#B2541C] block">
              {hardMissing.length > 0 ? 'Missing Requirements' : 'Needs Confirmation / Gaps'}
            </span>
            {(hardMissing.length > 0 ? hardMissing : uncertainties).length > 0 ? (
              <ul className="space-y-1.5">
                {(hardMissing.length > 0 ? hardMissing : uncertainties).map((item, idx) => (
                  <li key={idx} className="text-xs text-[#2B2017] flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#D85A12] flex-shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#594433]">
                No missing requirements flagged from available criteria.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderChecklistContent = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[#4A554E]">
          {checklistSummary.total > 0
            ? `${checklistSummary.completedCount} of ${checklistSummary.total} tasks completed`
            : 'No checklist tasks added yet.'}
        </span>
        {effectiveChecklistStatus === 'complete' ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EDF4E4] border border-[#BBD7AE] text-[11px] font-bold text-[#164A33]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#2B8A3E]" />
            <span>Complete</span>
          </span>
        ) : effectiveChecklistStatus === 'in_progress' ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FCEBD8] text-[11px] font-semibold text-[#B2541C]">
            In progress
          </span>
        ) : null}
      </div>

      {effectiveChecklistStatus === 'complete' && (
        <p className="text-[11px] text-[#164A33] bg-[#EDF4E4]/75 border border-[#D8E6C7] rounded-xl px-3 py-2">
          All required checklist tasks are marked complete. Complete does not automatically confirm external submission — submit through the official source and keep a record when done.
        </p>
      )}

      {checklistItems.length > 0 && (
        <ul className="space-y-1.5">
          {checklistItems.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={item.completed}
                onClick={() => onToggleChecklistItem?.(item.id)}
                disabled={!onToggleChecklistItem}
                className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  item.completed
                    ? 'bg-[#EDF4E4]/65 border-[#D8E6C7] text-[#2B4334]'
                    : 'bg-white border-[#EAE2D0] text-[#17231C] hover:bg-[#FAF6EC]'
                }`}
              >
                {item.completed ? (
                  <CheckSquare className="w-4 h-4 text-[#0066D6] flex-shrink-0 mt-0.5" />
                ) : (
                  <Square className="w-4 h-4 text-[#6B766F] flex-shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <span
                    className={`text-xs font-medium leading-snug block ${
                      item.completed ? 'line-through opacity-80' : ''
                    }`}
                  >
                    {item.label}
                  </span>
                  {item.completed && item.evidenceNote && (
                    <span className="text-[10.5px] text-[#38604B] block mt-0.5">
                      {item.evidenceNote}
                    </span>
                  )}
                </div>
                {item.required && !item.completed && (
                  <span className="text-[10px] font-semibold text-[#B2541C] flex-shrink-0">
                    Required
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {onAddChecklistItem && (
        <div className="flex items-center gap-2 pt-1">
          <input
            type="text"
            value={newTaskText}
            onChange={(e) => setNewTaskText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddChecklistSubmit();
              }
            }}
            placeholder="Add a task to your checklist…"
            className="flex-1 min-w-0 bg-white border border-[#DFD7C4] rounded-xl px-3 py-1.5 text-xs text-[#17231C] placeholder:text-[#7A847D] focus:outline-none focus:border-[#0066D6]"
          />
          <button
            type="button"
            onClick={handleAddChecklistSubmit}
            disabled={!newTaskText.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0066D6] text-white text-xs font-semibold hover:bg-[#0052B0] disabled:bg-[#8BBCEB] disabled:opacity-60 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div ref={cardTopRef} className="my-3">
      <div className="relative rounded-[22px] bg-[#FCF9F1] border border-[#E4DCC9] shadow-[0_6px_24px_rgba(26,38,30,0.06)]">
        {/* Card Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#EDE6D6] bg-[#FAF6EC]/80 rounded-t-[21px]">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-white border border-[#DED5C1] flex items-center justify-center flex-shrink-0 shadow-2xs">
              {renderHeaderIcon()}
            </div>
            <span className="font-bold text-[15px] text-[#17231C] truncate">
              {displayOrg}
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FCEBD8] text-[#B2541C] flex-shrink-0">
              {categoryBadge}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            {isSourceVerified && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#184B34] pr-2.5 border-r border-[#DED6C3]">
                <CheckCircle2 className="w-4 h-4 text-[#1E824C]" />
                <span>Verified source</span>
              </span>
            )}

            {effectiveUrl && (
              <button
                type="button"
                onClick={handleOpenExternal}
                title="Open source website"
                aria-label="Open source website"
                className="p-1.5 rounded-lg text-[#4E5A53] hover:text-[#0066D6] hover:bg-[#E5F3FC] transition-colors cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
              </button>
            )}

            {onToggleBookmark && (
              <button
                type="button"
                onClick={onToggleBookmark}
                aria-pressed={isBookmarked}
                title={isBookmarked ? 'Saved in Captures' : 'Save capture'}
                aria-label={isBookmarked ? 'Remove saved capture' : 'Save capture'}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isBookmarked
                    ? 'text-[#0066D6] bg-[#E5F3FC]'
                    : 'text-[#4E5A53] hover:text-[#0066D6] hover:bg-[#E5F3FC]'
                }`}
              >
                <Bookmark
                  className={`w-4 h-4 ${isBookmarked ? 'fill-[#0066D6]' : ''}`}
                />
              </button>
            )}

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                title="Capture actions"
                aria-label="Capture actions"
                aria-expanded={menuOpen}
                className="p-1.5 rounded-lg text-[#4E5A53] hover:text-[#0066D6] hover:bg-[#E5F3FC] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-52 rounded-xl bg-white border border-[#E4DCC9] shadow-xl py-1.5 z-30 text-xs">
                  {effectiveUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          handleOpenExternal();
                        }}
                        className="w-full px-3 py-2 text-left text-[#1B241E] hover:bg-[#FAF6EC] flex items-center gap-2 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#0066D6]" />
                        <span>Open website</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyUrl}
                        className="w-full px-3 py-2 text-left text-[#1B241E] hover:bg-[#FAF6EC] flex items-center gap-2 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#4E5A53]" />
                        <span>{copiedLink ? 'Link copied' : 'Copy source link'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          selectTab(activeTab === 'live' ? 'details' : 'live');
                        }}
                        className="w-full px-3 py-2 text-left text-[#1B241E] hover:bg-[#FAF6EC] flex items-center gap-2 cursor-pointer"
                      >
                        <Monitor className="w-3.5 h-3.5 text-[#4E5A53]" />
                        <span>{activeTab === 'live' ? 'Back to summary' : 'Live site preview'}</span>
                      </button>
                    </>
                  )}
                  {onAssessFit && (normalizedKind === 'opportunity' || requirements.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onAssessFit();
                      }}
                      className="w-full px-3 py-2 text-left text-[#1B241E] hover:bg-[#FAF6EC] flex items-center gap-2 cursor-pointer"
                    >
                      <Target className="w-3.5 h-3.5 text-[#D85A12]" />
                      <span>{assessment ? 'Refresh profile fit' : 'Assess profile fit'}</span>
                    </button>
                  )}
                  {onOpenDocuments && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenDocuments();
                      }}
                      className="w-full px-3 py-2 text-left text-[#1B241E] hover:bg-[#FAF6EC] flex items-center gap-2 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5 text-[#4E5A53]" />
                      <span>Open workspace context</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sub-view return header when switched to Checklist / Live Site / Eligibility / Documents */}
        {activeTab !== 'details' && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-[#EDE6D6] bg-[#F7F1E2]/75 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => selectTab('details')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to summary</span>
            </button>
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {availableTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => selectTab(tab.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#0066D6] text-white'
                        : 'text-[#4A554E] hover:bg-[#E5F3FC] hover:text-[#004B9E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* OVERVIEW (Default Unified Card matching reference layout) */}
        {activeTab === 'details' && (
          <div className="p-4 sm:p-6 space-y-4">
            {/* 1. Headline with yellow underline + spark rays & brief description */}
            <div className="space-y-2">
              <div className="flex items-start gap-2.5">
                <div className="inline-block min-w-0 max-w-full">
                  <h3 className="text-[19px] sm:text-[23px] font-bold text-[#142019] leading-snug tracking-tight break-words">
                    {displayTitle}
                  </h3>
                  <div
                    aria-hidden="true"
                    className="mt-1 h-[4px] w-full rounded-full bg-gradient-to-r from-[#F9DC5C] via-[#F7CE3B] to-[#F5C229]"
                  />
                </div>

                {/* Small golden spark strokes beside headline */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 28 24"
                  className="w-6 h-5 flex-shrink-0 text-[#F4B738] mt-1"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                >
                  <path d="M4 10 L11 3" />
                  <path d="M8 14 L18 11" />
                  <path d="M10 19 L19 20" />
                </svg>
              </div>

              {captureMeta?.thumbnailDataUrl && (
                <button
                  type="button"
                  onClick={() => setShowImageLightbox(true)}
                  className="mt-2 block w-full overflow-hidden rounded-xl border border-[#DFD6C2] bg-white group cursor-pointer"
                  title="View screenshot preview"
                >
                  <img
                    src={captureMeta.thumbnailDataUrl}
                    alt={displayTitle}
                    className="w-full max-h-52 object-cover group-hover:scale-[1.01] transition-transform duration-200"
                  />
                </button>
              )}

              {resolvedDescription ? (
                <p className="text-[13.5px] sm:text-[14px] text-[#2A332E] leading-relaxed">
                  {resolvedDescription}
                </p>
              ) : (
                <p className="text-xs text-[#5C6760] leading-relaxed">
                  Saved from {domain || 'your capture'}. Details will refine as CLNCH reviews the full source.
                </p>
              )}
            </div>

            {/* 2. CLNCH Insight Peach Strip */}
            <div className="rounded-xl bg-[#FDF0E2] border border-[#F3DFCA] px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-1.5 sm:gap-2.5">
              <div className="flex items-center gap-1.5 flex-shrink-0 pt-0.5">
                <Sparkles className="w-4 h-4 text-[#D85A12]" />
                <span className="text-[13px] font-bold text-[#D85A12] whitespace-nowrap">
                  CLNCH Insight:
                </span>
              </div>
              {aiInsightText ? (
                <p className="text-[13px] text-[#2B2017] leading-relaxed italic flex-1 min-w-0">
                  {aiInsightText}
                </p>
              ) : (
                <p className="text-xs text-[#594433] leading-relaxed flex-1 min-w-0">
                  Captured context saved. Ask CLNCH below for a tailored interpretation based on your profile and goals.
                </p>
              )}
            </div>

            {/* 3. My Note Row with inline Edit action */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-1">
              {editingNote ? (
                <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <ClipboardCheck className="w-4 h-4 text-[#0066D6] flex-shrink-0" />
                    <input
                      type="text"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveNote();
                        } else if (e.key === 'Escape') {
                          setEditingNote(false);
                          setNoteDraft(userSavedReason || '');
                        }
                      }}
                      placeholder="Write a personal note about why you saved this…"
                      autoFocus
                      className="flex-1 min-w-0 bg-white border border-[#D8CFC0] rounded-xl px-3 py-1.5 text-xs text-[#17231C] placeholder:text-[#7A847D] focus:outline-none focus:border-[#0066D6]"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNote(false);
                        setNoteDraft(userSavedReason || '');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD7C4] bg-white text-xs font-medium text-[#4A554E] hover:bg-[#FAF6EC] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>Cancel</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveNote}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#0066D6] text-white text-xs font-semibold hover:bg-[#0052B0] cursor-pointer transition-colors"
                    >
                      <Check className="w-3 h-3" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start sm:items-center gap-2 flex-1 min-w-0">
                    <ClipboardCheck className="w-4 h-4 text-[#0066D6] flex-shrink-0 mt-0.5 sm:mt-0" />
                    <p className="text-[13px] text-[#1D2821] leading-snug min-w-0">
                      <span className="font-bold text-[#142019] mr-1.5">My note:</span>
                      {userSavedReason ? (
                        <span>{userSavedReason}</span>
                      ) : (
                        <span className="text-[#6B766F]">
                          Add a quick personal note about why this matters to you.
                        </span>
                      )}
                    </p>
                  </div>

                  {onUpdateNote && (
                    <button
                      type="button"
                      onClick={() => {
                        setNoteDraft(userSavedReason || '');
                        setEditingNote(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#DFD7C4] text-xs font-semibold text-[#17231C] hover:bg-[#FAF6EC] transition-colors flex-shrink-0 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3 text-[#4A554E]" />
                      <span>Edit</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* 4. Compact Horizontal Stacked Information Strips (static, no right-side arrows) */}
            <div className="space-y-2.5 pt-0.5">
              {/* Strip 1: At a glance */}
              <section
                aria-label="At a glance"
                className="rounded-2xl bg-[#FAF7EE] border border-[#E9E1CF] px-4 py-3 shadow-[0_1px_4px_rgba(26,38,30,0.03)]"
              >
                <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-5">
                  <div className="md:w-40 flex items-center gap-2 flex-shrink-0">
                    <Layers className="w-4 h-4 text-[#0066D6] flex-shrink-0" />
                    <h4 className="text-[13.5px] font-bold text-[#004B9E]">At a glance</h4>
                  </div>

                  {atAGlanceFacts.length > 0 ? (
                    <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1 min-w-0">
                      {atAGlanceFacts.map((fact) => {
                        const FactIcon = getFactIcon(fact.label);
                        return (
                          <div key={fact.label} className="flex items-start gap-2 min-w-0">
                            <FactIcon className="w-3.5 h-3.5 text-[#0066D6]/85 flex-shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <dt className="text-[11px] font-semibold text-[#4A5850] leading-tight">
                                {fact.label}:
                              </dt>
                              <dd className="mt-0.5 leading-snug break-words">
                                {fact.highlight ? (
                                  <span className="inline-block px-2 py-0.5 rounded-full bg-[#F7E396] text-[#2A2207] text-[11.5px] font-semibold">
                                    {fact.value}
                                  </span>
                                ) : (
                                  <span
                                    className={`text-xs ${
                                      fact.isKnown
                                        ? 'font-medium text-[#142019]'
                                        : 'text-[#5C6760] italic'
                                    }`}
                                  >
                                    {fact.value}
                                  </span>
                                )}
                              </dd>
                            </div>
                          </div>
                        );
                      })}
                    </dl>
                  ) : (
                    <p className="text-xs text-[#4A554E]">
                      No structured source facts extracted yet.
                    </p>
                  )}
                </div>
              </section>

              {/* Non-opportunity extracted notes when present */}
              {hasExtraExtractedNotes && (
                <section
                  aria-label="Extracted notes"
                  className="rounded-2xl bg-[#FAF7EE] border border-[#E9E1CF] px-4 py-3 shadow-[0_1px_4px_rgba(26,38,30,0.03)]"
                >
                  <div className="flex flex-col md:flex-row md:items-start gap-3 md:gap-5">
                    <div className="md:w-40 flex items-center gap-2 flex-shrink-0 md:pt-0.5">
                      <FileText className="w-4 h-4 text-[#0066D6] flex-shrink-0" />
                      <h4 className="text-[13.5px] font-bold text-[#004B9E]">Extracted notes</h4>
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      {researchArtifacts.slice(0, 2).map((res) => (
                        <div key={res.id} className="text-xs space-y-0.5">
                          <span className="font-semibold text-[#142019] block">{res.title}</span>
                          {res.content && (
                            <p className="text-[#3A453E] leading-relaxed">{res.content}</p>
                          )}
                        </div>
                      ))}
                      {documentArtifacts.map((doc) => (
                        <div key={doc.id} className="text-xs space-y-0.5">
                          <span className="font-semibold text-[#142019] block">{doc.title}</span>
                          {doc.content && (
                            <p className="text-[#3A453E] leading-relaxed">{doc.content}</p>
                          )}
                        </div>
                      ))}
                      {researchArtifacts.length === 0 &&
                        documentArtifacts.length === 0 &&
                        sourceArtifacts[0]?.content && (
                          <p className="text-xs text-[#313B35] leading-relaxed">
                            {sourceArtifacts[0].content}
                          </p>
                        )}
                    </div>
                  </div>
                </section>
              )}

              {/* Strip 2: Eligibility */}
              {showEligibilityCard && (
                <section
                  aria-label="Eligibility"
                  className="rounded-2xl bg-[#FAF7EE] border border-[#E9E1CF] px-4 py-3 shadow-[0_1px_4px_rgba(26,38,30,0.03)]"
                >
                  <div className="flex flex-col md:flex-row md:items-start gap-3 md:gap-5">
                    <div className="md:w-40 flex items-center gap-2 flex-shrink-0 md:pt-0.5">
                      <UserCheck className="w-4 h-4 text-[#D85A12] flex-shrink-0" />
                      <h4 className="text-[13.5px] font-bold text-[#004B9E]">Eligibility</h4>
                    </div>

                    <div className="flex-1 min-w-0 space-y-2">
                      {eligibilityRegions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-semibold text-[#4A554E]">Regions:</span>
                          {eligibilityRegions.map((reg) => (
                            <span
                              key={reg}
                              className="px-2 py-0.5 rounded-full bg-[#E5F3FC] border border-[#8CCCF2] text-[11px] font-medium text-[#004B9E]"
                            >
                              {reg}
                            </span>
                          ))}
                        </div>
                      )}

                      {eligibilityRowItems.length > 0 ? (
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5">
                          {eligibilityRowItems.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2 text-xs text-[#1B2B21] leading-snug"
                            >
                              {item.confirmed ? (
                                <CheckCircle2 className="w-4 h-4 text-[#1E8E49] flex-shrink-0 mt-0.5" />
                              ) : (
                                <Circle className="w-4 h-4 text-[#CBBFA8] flex-shrink-0 mt-0.5" />
                              )}
                              <span className={item.confirmed ? 'text-[#142019]' : 'text-[#4A554E]'}>
                                {item.label}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-[#4A554E] leading-relaxed">
                          Eligibility criteria were not available in the captured source — verify requirements on the official website.
                        </p>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* Strip 3: Your profile fit */}
              {showProfileFitCard && (
                <section
                  aria-label="Your profile fit"
                  className="rounded-2xl bg-[#FAF7EE] border border-[#E9E1CF] px-4 py-3 shadow-[0_1px_4px_rgba(26,38,30,0.03)]"
                >
                  <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-5">
                    <div className="md:w-40 flex items-center gap-2 flex-shrink-0">
                      <Target className="w-4 h-4 text-[#0066D6] flex-shrink-0" />
                      <h4 className="text-[13.5px] font-bold text-[#004B9E]">Your profile fit</h4>
                    </div>

                    {renderProfileFitBar()}
                  </div>
                </section>
              )}

              {/* Strip 4: Recommended steps */}
              {(resolvedRecommendedSteps.length > 0 || showChecklistSection) && (
                <section
                  aria-label="Recommended steps"
                  className="rounded-2xl bg-[#FAF7EE] border border-[#E9E1CF] px-4 py-3 shadow-[0_1px_4px_rgba(26,38,30,0.03)]"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4">
                    <div className="md:w-40 flex items-center gap-2 flex-shrink-0">
                      <CheckSquare className="w-4 h-4 text-[#0066D6] flex-shrink-0" />
                      <h4 className="text-[13.5px] font-bold text-[#004B9E]">Recommended steps</h4>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 flex-1 min-w-0">
                      {resolvedRecommendedSteps.length > 0 ? (
                        resolvedRecommendedSteps.map((step, idx) => (
                          <div key={idx} className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="w-5 h-5 rounded-full bg-[#F7E396] text-[#2A2207] font-bold text-[11px] inline-flex items-center justify-center flex-shrink-0 tabular-nums">
                              {idx + 1}
                            </span>
                            <span className="text-xs font-medium text-[#1D2821] leading-snug">
                              {step}
                            </span>
                          </div>
                        ))
                      ) : (
                        <span className="text-xs text-[#4A554E]">
                          Open your checklist to track tasks for this capture.
                        </span>
                      )}
                    </div>

                    {showChecklistSection && (
                      <div className="flex items-center gap-2.5 flex-shrink-0">
                        {checklistSummary.total > 0 && (
                          <span className="text-[11px] font-semibold text-[#4A554E] tabular-nums hidden xl:inline">
                            {effectiveChecklistStatus === 'complete'
                              ? 'Complete'
                              : `${checklistSummary.completedCount}/${checklistSummary.total}`}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={handleOpenChecklist}
                          className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-[#0066D6] hover:bg-[#0052B0] active:bg-[#003F8A] text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Open checklist
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        {/* LIVE SITE TAB */}
        {activeTab === 'live' && effectiveUrl && (
          <div className="bg-[#FAF6EC] rounded-b-[21px] overflow-hidden">
            <div className="px-4 py-2 bg-[#F5EFE0] border-b border-[#E4DCC9] flex items-center justify-between gap-2 text-xs">
              <span className="text-[#4A554E] truncate">
                Live webpage view · <strong className="text-[#0066D6]">{domain}</strong>
              </span>
              <div className="flex items-center gap-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIframeLoading(true);
                    setIframeError(false);
                  }}
                  className="inline-flex items-center gap-1 text-[#0066D6] hover:underline font-medium cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reload</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenExternal}
                  className="inline-flex items-center gap-1 text-[#0066D6] hover:underline font-semibold cursor-pointer"
                >
                  <span>Open external</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="relative w-full h-[380px] bg-white">
              {iframeLoading && !iframeError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#FCF9F1]/90 z-10 px-4 text-center">
                  <div className="w-6 h-6 border-2 border-[#0066D6] border-t-transparent rounded-full animate-spin mb-2" />
                  <span className="text-xs text-[#4A554E]">
                    Connecting to {domain}…
                  </span>
                  <button
                    type="button"
                    onClick={() => setIframeError(true)}
                    className="mt-3 text-[11px] font-medium text-[#B2541C] hover:underline cursor-pointer"
                  >
                    Blocked by site? Switch to fallback
                  </button>
                </div>
              )}

              {iframeError ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#FCF9F1] z-20">
                  <AlertTriangle className="w-8 h-8 text-[#D97706] mb-2" />
                  <h4 className="text-sm font-bold text-[#142019] mb-1">
                    Embedded view blocked by {domain}
                  </h4>
                  <p className="text-xs text-[#4A554E] max-w-sm mb-4 leading-relaxed">
                    Many external sites enforce frame-protection headers (X-Frame-Options or CSP). Review the summary or open the original website directly.
                  </p>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => selectTab('details')}
                      className="px-4 py-2 rounded-full border border-[#DFD7C4] bg-white text-xs font-semibold text-[#17231C] hover:bg-[#FAF6EC] cursor-pointer"
                    >
                      Back to Summary
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenExternal}
                      className="px-4 py-2 rounded-full bg-[#0066D6] text-white text-xs font-semibold hover:bg-[#0052B0] active:bg-[#003F8A] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <span>View Website</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <iframe
                  src={effectiveUrl}
                  title={`Live preview of ${displayTitle}`}
                  className="w-full h-full border-0 bg-white"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  loading="lazy"
                  onLoad={() => setIframeLoading(false)}
                  onError={() => {
                    setIframeLoading(false);
                    setIframeError(true);
                  }}
                />
              )}
            </div>
          </div>
        )}

        {/* ELIGIBILITY TAB */}
        {activeTab === 'eligibility' && (
          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-[#142019]">
                  Eligibility & Profile Fit
                </h4>
                <p className="text-xs text-[#4A554E]">
                  Extracted criteria from the captured source{assessment ? ' and your profile assessment' : ''}.
                </p>
              </div>
              {onAssessFit && (
                <button
                  type="button"
                  onClick={onAssessFit}
                  disabled={assessingFit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0066D6] hover:bg-[#0052B0] disabled:bg-[#8BBCEB] disabled:opacity-70 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>
                    {assessingFit
                      ? 'Assessing…'
                      : assessment
                        ? 'Refresh Fit Check'
                        : 'Check Profile Fit'}
                  </span>
                </button>
              )}
            </div>

            {eligibilityRegions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#4A554E]">
                  Eligible regions:
                </span>
                {eligibilityRegions.map((reg) => (
                  <span
                    key={reg}
                    className="px-2.5 py-1 rounded-full bg-[#E5F3FC] border border-[#8CCCF2] text-xs font-medium text-[#004B9E]"
                  >
                    {reg}
                  </span>
                ))}
              </div>
            )}

            {requirements.length > 0 ? (
              <ul className="space-y-2">
                {requirements.map((req, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-[#EDE6D6] text-xs text-[#1B2620] leading-relaxed"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#2B8A3E] flex-shrink-0 mt-0.5" />
                    <span>{req}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#4A554E] bg-white border border-[#EDE6D6] rounded-xl p-3">
                No structured requirement items were extracted from the source yet.
              </p>
            )}

            {assessment && (
              <>
                <div className="capture-faded-dashes" aria-hidden="true" />
                <div className="space-y-2">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-[#4A554E]">
                    Your Profile Fit
                  </h5>
                  {renderProfileFitDetailedContent()}
                </div>
              </>
            )}
          </div>
        )}

        {/* PLAN / CHECKLIST TAB */}
        {activeTab === 'plan' && (
          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#142019]">
                  Action Plan & Checklist
                </h4>
                <p className="text-xs text-[#4A554E]">
                  Recommended steps, key dates, and your tracked preparation checklist.
                </p>
              </div>
              {effectiveChecklistStatus === 'complete' ? (
                <span className="px-2.5 py-1 rounded-full bg-[#EDF4E4] border border-[#BBD7AE] text-[#164A33] text-xs font-bold">
                  Complete
                </span>
              ) : opportunity?.status ? (
                <span className="px-2.5 py-1 rounded-full bg-[#FCEBD8] text-[#B2541C] text-xs font-semibold capitalize">
                  {opportunity.status.replace(/_/g, ' ')}
                </span>
              ) : null}
            </div>

            {(resolvedDeadline || preparedAction) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resolvedDeadline && (
                  <div className="p-3.5 rounded-xl bg-[#FDF0E2] border border-[#F2DEC8] flex items-center gap-3">
                    <Calendar className="w-4 h-4 text-[#D85A12] flex-shrink-0" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9E4916] block">
                        {normalizedKind === 'event' ? 'Event Date' : 'Submission Deadline'}
                      </span>
                      <span className="text-sm font-bold text-[#2A2207]">
                        {resolvedDeadline}
                      </span>
                    </div>
                  </div>
                )}

                {preparedAction && (
                  <div className="p-3.5 rounded-xl bg-[#E5F3FC] border border-[#8CCCF2] flex items-start gap-3">
                    <ShieldCheck className="w-4 h-4 text-[#0066D6] flex-shrink-0 mt-0.5" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#004B9E] block">
                        Pending Approval
                      </span>
                      <span className="text-xs font-semibold text-[#1B2620]">
                        {preparedAction.title}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {resolvedRecommendedSteps.length > 0 && (
              <div className="space-y-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[#4A554E]">
                  Recommended Steps
                </h5>
                <ol className="space-y-1.5">
                  {resolvedRecommendedSteps.map((step, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-[#EDE6D6] text-xs text-[#1B2620]"
                    >
                      <span className="w-5 h-5 rounded-full bg-[#E5F3FC] text-[#004B9E] font-bold text-[11px] flex items-center justify-center flex-shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed pt-0.5">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <div className="capture-faded-dashes" aria-hidden="true" />

            <div className="space-y-2">
              <h5 className="text-xs font-bold uppercase tracking-wider text-[#4A554E]">
                Checklist
              </h5>
              {renderChecklistContent()}
            </div>

            {onAskClnch && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onAskClnch(
                      `Refine these recommended steps into a week-by-week plan for "${displayTitle}".`
                    )
                  }
                  className="px-4 py-2 rounded-full bg-[#0066D6] hover:bg-[#0052B0] active:bg-[#003F8A] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Tailor timeline with CLNCH
                </button>
              </div>
            )}
          </div>
        )}

        {/* DOCUMENTS TAB */}
        {activeTab === 'documents' && (
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#142019]">
                Attached Files & Drafts
              </h4>
              {onOpenDocuments && (
                <button
                  type="button"
                  onClick={onOpenDocuments}
                  className="text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                >
                  Open Workspace Context
                </button>
              )}
            </div>

            {captureMeta?.thumbnailDataUrl && (
              <div className="rounded-xl border border-[#E4DCC9] bg-white p-3 space-y-2">
                <span className="text-xs font-semibold text-[#4A554E] block">
                  Captured Screenshot
                </span>
                <img
                  src={captureMeta.thumbnailDataUrl}
                  alt={displayTitle}
                  className="w-full max-h-60 object-contain rounded-lg bg-[#FAF6EC]"
                />
              </div>
            )}

            {captureMeta?.fileName && (
              <div className="p-3 rounded-xl bg-white border border-[#E4DCC9] flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-4 h-4 text-[#0066D6] flex-shrink-0" />
                  <span className="font-semibold text-[#142019] truncate">
                    {captureMeta.fileName}
                  </span>
                </div>
                {captureMeta.fileType && (
                  <span className="px-2 py-0.5 rounded bg-[#FCEBD8] text-[#B2541C] font-semibold">
                    {captureMeta.fileType}
                  </span>
                )}
              </div>
            )}

            {draftArtifacts.map((draft) => (
              <div
                key={draft.id}
                className="p-3.5 rounded-xl bg-[#FDF0E2]/70 border border-[#F2DEC8] space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#142019]">{draft.title}</span>
                  {draft.content && (
                    <button
                      type="button"
                      onClick={() => handleCopyDraft(draft.id, draft.content!)}
                      className="text-[11px] font-semibold text-[#B2541C] hover:underline cursor-pointer"
                    >
                      {copiedDraftId === draft.id ? 'Copied!' : 'Copy draft'}
                    </button>
                  )}
                </div>
                {draft.content && (
                  <p className="text-[#2B221A] leading-relaxed whitespace-pre-wrap max-h-36 overflow-y-auto">
                    {draft.content}
                  </p>
                )}
              </div>
            ))}

            {documentArtifacts.map((doc) => (
              <div
                key={doc.id}
                className="p-3.5 rounded-xl bg-white border border-[#E4DCC9] space-y-1 text-xs"
              >
                <span className="font-bold text-[#142019] block">{doc.title}</span>
                {doc.content && (
                  <p className="text-[#4A554E] leading-relaxed">{doc.content}</p>
                )}
              </div>
            ))}

            {sourceArtifacts.length > 0 && (
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#4A554E] block">
                  Retrieved Sources ({sourceArtifacts.length})
                </span>
                {sourceArtifacts.map((src) => (
                  <div
                    key={src.id}
                    className="p-3 rounded-xl bg-white border border-[#E4DCC9] flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-[#142019] truncate">{src.title}</span>
                    {src.url && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#0066D6] hover:underline flex-shrink-0 inline-flex items-center gap-1 font-semibold"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Screenshot Lightbox Modal */}
      {showImageLightbox && captureMeta?.thumbnailDataUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowImageLightbox(false)}
        >
          <div
            className="max-w-3xl w-full bg-[#FCF9F1] rounded-2xl border border-[#E4DCC9] p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={captureMeta.thumbnailDataUrl}
              alt={displayTitle}
              className="w-full max-h-[80vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
