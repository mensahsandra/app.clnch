import { useState, useMemo, useEffect, useRef } from 'react';
import {
  Bookmark,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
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
  RotateCcw,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Target,
  Ticket,
  UserCheck,
  Users,
  AlertTriangle,
  Briefcase,
  BookOpen,
} from 'lucide-react';
import type { Opportunity } from '../types';
import type {
  Artifact,
  ClnchPreparedAction,
  ContentUnderstanding,
} from '../types/intelligence';
import type { AssessmentResult } from '../services/intelligenceService';
import type { StoredCaptureMeta } from '../services/captureService';

export type CaptureCardTabId =
  | 'live'
  | 'details'
  | 'eligibility'
  | 'plan'
  | 'profile_fit'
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
  isBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onAssessFit?: () => void;
  assessingFit?: boolean;
  onAskClnch?: (prompt: string) => void;
  onOpenDocuments?: () => void;
}

type NormalizedKind =
  | 'opportunity'
  | 'event'
  | 'research_paper'
  | 'webpage'
  | 'screenshot'
  | 'document'
  | 'note';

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

function formatCategoryBadge(rawCategory: string, kind: NormalizedKind): string {
  const lower = rawCategory.toLowerCase().trim();
  if (!lower) {
    if (kind === 'screenshot') return 'Screenshot';
    if (kind === 'document') return 'Document';
    if (kind === 'note') return 'Note';
    if (kind === 'event') return 'Event';
    if (kind === 'research_paper') return 'Research Paper';
    return 'Capture';
  }
  if (lower === 'events' || lower === 'event' || lower === 'conference') return 'Event';
  if (lower === 'research_paper') return 'Research Paper';
  if (lower === 'university_programme') return 'Programme';
  if (lower === 'research_opportunity') return 'Research';
  if (lower === 'contact_page') return 'Contact';
  if (lower === 'terms_policy') return 'Policy';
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

function splitTitleHighlight(title: string): { highlighted: string; rest: string } {
  const words = title.trim().split(/\s+/);
  if (words.length <= 2) {
    return { highlighted: title.trim(), rest: '' };
  }
  const splitIdx = Math.min(Math.max(2, Math.ceil(words.length * 0.65)), words.length - 1);
  return {
    highlighted: words.slice(0, splitIdx).join(' '),
    rest: words.slice(splitIdx).join(' '),
  };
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
  isBookmarked = false,
  onToggleBookmark,
  onAssessFit,
  assessingFit = false,
  onAskClnch,
  onOpenDocuments,
}: CaptureCardProps) {
  const [activeTab, setActiveTab] = useState<CaptureCardTabId>('details');
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);
  const [iframeLoading, setIframeLoading] = useState(true);
  const [iframeError, setIframeError] = useState(false);
  const [showImageLightbox, setShowImageLightbox] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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

  const normalizedKind: NormalizedKind = useMemo(() => {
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

  const displayTitle =
    title ||
    contentUnderstanding?.title ||
    captureMeta?.title ||
    domain ||
    'Captured Context';

  const displayOrg =
    org ||
    contentUnderstanding?.organization ||
    captureMeta?.sourceLabel ||
    domain ||
    (normalizedKind === 'screenshot'
      ? 'Captured Screenshot'
      : normalizedKind === 'document'
        ? 'Uploaded Document'
        : 'Saved Note');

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

  const resolvedDescription =
    description || captureMeta?.summary || captureMeta?.reason || '';

  const resolvedDeadline =
    deadline && !/unspecified|none/i.test(deadline)
      ? formatReadableDate(deadline) || deadline
      : deadlineText && !/rolling \/ unspecified|unspecified/i.test(deadlineText)
        ? deadlineText
        : undefined;

  const resolvedEligibilitySummary = useMemo(() => {
    if (requirements.length > 0) {
      return requirements.slice(0, 2).join(' · ');
    }
    if (eligibilityRegions.length > 0) {
      return `Eligible regions: ${eligibilityRegions.join(', ')}`;
    }
    return undefined;
  }, [requirements, eligibilityRegions]);

  // Determine available data-driven tabs (no speculative/empty tabs)
  const availableTabs = useMemo(() => {
    const tabs: Array<{ id: CaptureCardTabId; label: string; icon: typeof Layers }> = [];

    if (effectiveUrl) {
      tabs.push({ id: 'live', label: 'Live', icon: Monitor });
    }

    tabs.push({ id: 'details', label: 'Details', icon: Layers });

    const hasEligibilityData = requirements.length > 0 || eligibilityRegions.length > 0;
    if (hasEligibilityData) {
      tabs.push({ id: 'eligibility', label: 'Eligibility', icon: UserCheck });
    }

    const hasPlanData = Boolean(
      resolvedDeadline ||
        preparedAction ||
        draftArtifacts.length > 0 ||
        (opportunity?.status && opportunity.status !== 'saved')
    );
    if (hasPlanData) {
      tabs.push({ id: 'plan', label: 'Plan', icon: CheckSquare });
    }

    if (assessment) {
      tabs.push({ id: 'profile_fit', label: 'Profile Fit', icon: Target });
    }

    const hasDocumentsData = Boolean(
      captureMeta?.thumbnailDataUrl ||
        captureMeta?.fileName ||
        documentArtifacts.length > 0 ||
        draftArtifacts.length > 0 ||
        sourceArtifacts.length > 1
    );
    if (hasDocumentsData) {
      tabs.push({ id: 'documents', label: 'Documents', icon: FileText });
    }

    return tabs;
  }, [
    effectiveUrl,
    requirements.length,
    eligibilityRegions.length,
    resolvedDeadline,
    preparedAction,
    draftArtifacts.length,
    opportunity?.status,
    assessment,
    captureMeta?.thumbnailDataUrl,
    captureMeta?.fileName,
    documentArtifacts.length,
    sourceArtifacts.length,
  ]);

  // Reset to 'details' if active tab disappears after data changes
  useEffect(() => {
    if (!availableTabs.some((t) => t.id === activeTab)) {
      setActiveTab('details');
    }
  }, [availableTabs, activeTab]);

  // At a glance facts (strictly real fields, never fabricated)
  const atAGlanceFacts = useMemo(() => {
    const items: Array<{ label: string; value: string }> = [];

    if (categoryBadge && categoryBadge !== 'Capture') {
      items.push({
        label: normalizedKind === 'opportunity' ? 'Programme' : 'Type',
        value: categoryBadge,
      });
    }
    if (location) {
      items.push({ label: 'Location', value: location });
    }
    if (awardValue) {
      items.push({
        label: rawCategory === 'job' ? 'Compensation' : 'Funding',
        value: awardValue,
      });
    }
    if (requirements.length > 0) {
      items.push({
        label: 'Requirements',
        value: `${requirements.length} key requirement${requirements.length === 1 ? '' : 's'} identified`,
      });
    } else if (eligibilityRegions.length > 0) {
      items.push({
        label: 'Regions',
        value: eligibilityRegions.join(', '),
      });
    }
    if (assessment) {
      items.push({
        label: 'Profile Fit',
        value: `${assessment.fit_rating.charAt(0).toUpperCase() + assessment.fit_rating.slice(1)} alignment`,
      });
    }
    if (captureMeta?.fileName) {
      items.push({
        label: 'File',
        value: [captureMeta.fileName, captureMeta.fileSize].filter(Boolean).join(' · '),
      });
    }
    if (domain && items.length < 5) {
      items.push({ label: 'Source', value: domain });
    }
    const savedLabel = formatReadableDate(createdAt || captureMeta?.createdAt);
    if (savedLabel && items.length < 5) {
      items.push({ label: 'Captured', value: savedLabel });
    }

    return items.slice(0, 5);
  }, [
    categoryBadge,
    normalizedKind,
    location,
    awardValue,
    rawCategory,
    requirements.length,
    eligibilityRegions,
    assessment,
    captureMeta?.fileName,
    captureMeta?.fileSize,
    captureMeta?.createdAt,
    domain,
    createdAt,
  ]);

  // AI insight text clearly separated from user note & verified facts
  const aiInsightText = useMemo(() => {
    if (assessment?.summary) return assessment.summary;
    if (contentUnderstanding?.summary) return contentUnderstanding.summary;
    if (researchArtifacts[0]?.content) return researchArtifacts[0].content;
    if (
      captureMeta?.summary &&
      captureMeta.summary !== resolvedDescription
    ) {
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
    if (!r) return undefined;
    if (r === resolvedDescription) return undefined;
    return r;
  }, [captureMeta?.reason, resolvedDescription]);

  const { highlighted: titleLead, rest: titleTail } = useMemo(
    () => splitTitleHighlight(displayTitle),
    [displayTitle]
  );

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
        return <GraduationCap className="w-4 h-4 text-[#164A33]" />;
      case 'event':
        return <Ticket className="w-4 h-4 text-[#164A33]" />;
      case 'research_paper':
        return <BookOpen className="w-4 h-4 text-[#164A33]" />;
      case 'screenshot':
        return <ImageIcon className="w-4 h-4 text-[#164A33]" />;
      case 'document':
        return <FileText className="w-4 h-4 text-[#164A33]" />;
      case 'note':
        return captureMeta?.captureType === 'conversation' ? (
          <MessageSquare className="w-4 h-4 text-[#164A33]" />
        ) : (
          <StickyNote className="w-4 h-4 text-[#164A33]" />
        );
      default:
        return effectiveUrl ? (
          <Globe className="w-4 h-4 text-[#164A33]" />
        ) : (
          <Briefcase className="w-4 h-4 text-[#164A33]" />
        );
    }
  };

  return (
    <div className="relative my-3 pb-3 pr-0 md:pr-11">
      {/* Stacked physical paper depth layers underneath main card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1.5 left-2 right-2 md:right-[3.25rem] h-10 rounded-[22px] bg-[#F7F1E2] border border-[#E5DCC8]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-4 right-4 md:right-[3.75rem] h-10 rounded-[22px] bg-[#F2EBD9] border border-[#DFD5BE]"
      />

      {/* Main Card Container + Seamless Vertical File Divider Tabs */}
      <div className="relative flex flex-col md:flex-row items-stretch">
        {/* Main Parchment Card */}
        <div className="relative z-10 flex-1 min-w-0 rounded-[22px] bg-[#FCF9F1] border border-[#E4DCC9] shadow-[0_6px_24px_rgba(26,38,30,0.06)] overflow-hidden">
          {/* Card Header */}
          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#EDE6D6] bg-[#FAF6EC]/70">
            <div className="flex items-center gap-2.5 min-w-0">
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

            <div className="flex items-center gap-2 flex-shrink-0">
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
                  className="p-1.5 rounded-lg text-[#4E5A53] hover:text-[#164A33] hover:bg-[#EFE8D7] transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
              )}

              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  title="Capture actions"
                  aria-label="Capture actions"
                  aria-expanded={menuOpen}
                  className="p-1.5 rounded-lg text-[#4E5A53] hover:text-[#164A33] hover:bg-[#EFE8D7] transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-48 rounded-xl bg-card-white border border-[#E4DCC9] shadow-xl py-1.5 z-30 text-xs">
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
                          <ExternalLink className="w-3.5 h-3.5 text-[#164A33]" />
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
                      </>
                    )}
                    {onToggleBookmark && (
                      <button
                        type="button"
                        onClick={() => {
                          onToggleBookmark();
                          setMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-[#1B241E] hover:bg-[#FAF6EC] flex items-center gap-2 cursor-pointer"
                      >
                        <Bookmark
                          className={`w-3.5 h-3.5 ${
                            isBookmarked ? 'fill-[#164A33] text-[#164A33]' : 'text-[#4E5A53]'
                          }`}
                        />
                        <span>{isBookmarked ? 'Remove bookmark' : 'Save bookmark'}</span>
                      </button>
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
                        <FileText className="w-3.5 h-3.5 text-[#4E5A53]" />
                        <span>Open workspace files</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Mobile Horizontal Tab Bar (<md) */}
          {availableTabs.length > 1 && (
            <div className="flex md:hidden items-center gap-1.5 overflow-x-auto px-4 py-2 border-b border-[#EDE6D6] bg-[#F7F1E2]/70">
              {availableTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      if (tab.id === 'live') {
                        setIframeLoading(true);
                        setIframeError(false);
                      }
                      setActiveTab(tab.id);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#F8C89B] text-[#2B180B] shadow-2xs'
                        : 'text-[#4C5550] hover:bg-[#EFE7D5]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Tab Content Body */}
          {activeTab === 'details' && (
            <div className="p-4 sm:p-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
                {/* Left Column: Capture Headline, Facts, CTA */}
                <div className="lg:col-span-6 space-y-4 lg:pr-5 lg:border-r lg:border-[#EDE6D6]">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[19px] sm:text-[21px] font-bold text-[#142019] leading-[1.24] tracking-tight">
                        <span className="box-decoration-clone px-1 -mx-1 rounded-sm bg-[linear-gradient(180deg,transparent_42%,rgba(248,229,120,0.72)_42%,rgba(248,229,120,0.72)_92%,transparent_92%)]">
                          {titleLead}
                        </span>
                        {titleTail ? ` ${titleTail}` : ''}
                      </h3>

                      {/* Restrained handwritten spark accent */}
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 28 24"
                        className="w-6 h-5 flex-shrink-0 text-[#E66B27] mt-0.5 opacity-85"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      >
                        <path d="M5 12 L9 4" />
                        <path d="M12 13 L19 6" />
                        <path d="M15 18 L24 16" />
                      </svg>
                    </div>

                    {displayOrg && displayOrg !== displayTitle && (
                      <p className="text-xs font-medium text-[#4A554E] mt-1">
                        {displayOrg}
                      </p>
                    )}

                    {/* Screenshot Thumbnail if captured */}
                    {captureMeta?.thumbnailDataUrl && (
                      <button
                        type="button"
                        onClick={() => setShowImageLightbox(true)}
                        className="mt-3 block w-full overflow-hidden rounded-xl border border-[#DFD6C2] bg-white group cursor-pointer"
                        title="View screenshot preview"
                      >
                        <img
                          src={captureMeta.thumbnailDataUrl}
                          alt={displayTitle}
                          className="w-full max-h-48 object-cover group-hover:scale-[1.01] transition-transform duration-200"
                        />
                      </button>
                    )}

                    {resolvedDescription && (
                      <div className="mt-2.5 text-[13.5px] text-[#2A332E] leading-relaxed">
                        <p className="line-clamp-4">{resolvedDescription}</p>
                        {normalizedKind === 'opportunity' && (
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 180 10"
                            className="w-32 h-2.5 mt-0.5 text-[#30A46C]/80"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.6"
                            strokeLinecap="round"
                          >
                            <path d="M2 6 C 48 2, 122 8, 176 4" />
                          </svg>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Real Metadata Rows (Only displayed when real values exist) */}
                  {(resolvedDeadline ||
                    awardValue ||
                    resolvedEligibilitySummary ||
                    (location && !awardValue) ||
                    captureMeta?.fileName) && (
                    <div className="divide-y divide-[#EDE6D6] border-t border-[#EDE6D6]">
                      {resolvedDeadline && (
                        <div className="py-2.5 flex items-center gap-3">
                          <Calendar className="w-4 h-4 text-[#D96B27] flex-shrink-0" />
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="text-xs font-bold text-[#1A241E]">
                              Deadline
                            </span>
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F7E8AD] text-[#2A2207]">
                              {resolvedDeadline}
                            </span>
                          </div>
                        </div>
                      )}

                      {awardValue && (
                        <div className="py-2.5 flex items-start gap-3">
                          <Layers className="w-4 h-4 text-[#D96B27] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[#1A241E] block">
                              {rawCategory === 'job' ? 'Compensation' : 'Coverage'}
                            </span>
                            <span className="text-xs text-[#313B35] leading-relaxed block mt-0.5">
                              {awardValue}
                            </span>
                          </div>
                        </div>
                      )}

                      {resolvedEligibilitySummary && (
                        <div className="py-2.5 flex items-start gap-3">
                          <Users className="w-4 h-4 text-[#D96B27] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[#1A241E] block">
                              Eligibility
                            </span>
                            <span className="text-xs text-[#313B35] leading-relaxed line-clamp-2 block mt-0.5">
                              {resolvedEligibilitySummary}
                            </span>
                          </div>
                        </div>
                      )}

                      {location && !awardValue && (
                        <div className="py-2.5 flex items-start gap-3">
                          <MapPin className="w-4 h-4 text-[#D96B27] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[#1A241E] block">
                              Location
                            </span>
                            <span className="text-xs text-[#313B35] block mt-0.5">
                              {location}
                            </span>
                          </div>
                        </div>
                      )}

                      {captureMeta?.fileName && (
                        <div className="py-2.5 flex items-start gap-3">
                          <FileText className="w-4 h-4 text-[#D96B27] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[#1A241E] block">
                              Attachment
                            </span>
                            <span className="text-xs text-[#313B35] block mt-0.5 truncate">
                              {[captureMeta.fileName, captureMeta.fileType, captureMeta.fileSize]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Bottom CTA Row */}
                  <div className="flex items-center gap-2.5 pt-1">
                    {effectiveUrl ? (
                      <button
                        type="button"
                        onClick={handleOpenExternal}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#164A33] hover:bg-[#103826] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>
                          {normalizedKind === 'research_paper' ? 'Read Paper' : 'View Website'}
                        </span>
                      </button>
                    ) : onAssessFit && normalizedKind === 'opportunity' ? (
                      <button
                        type="button"
                        onClick={onAssessFit}
                        disabled={assessingFit}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#164A33] hover:bg-[#103826] disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                      >
                        <Target className="w-4 h-4" />
                        <span>{assessingFit ? 'Assessing Fit…' : 'Assess Profile Fit'}</span>
                      </button>
                    ) : onAskClnch ? (
                      <button
                        type="button"
                        onClick={() =>
                          onAskClnch(`Summarize the key takeaways and next steps for "${displayTitle}".`)
                        }
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#164A33] hover:bg-[#103826] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>Analyze with CLNCH</span>
                      </button>
                    ) : null}

                    {onToggleBookmark && (
                      <button
                        type="button"
                        onClick={onToggleBookmark}
                        aria-pressed={isBookmarked}
                        title={isBookmarked ? 'Bookmarked in Captures' : 'Bookmark capture'}
                        aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark capture'}
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer ${
                          isBookmarked
                            ? 'bg-[#EDF4E4] border-[#8BB58D] text-[#164A33]'
                            : 'bg-[#FCF9F1] border-[#DFD7C4] text-[#28332C] hover:bg-[#F3ECD9]'
                        }`}
                      >
                        <Bookmark
                          className={`w-4 h-4 ${isBookmarked ? 'fill-[#164A33]' : ''}`}
                        />
                      </button>
                    )}
                  </div>
                </div>

                {/* Right Column: CLNCH Insight + At a glance */}
                <div className="lg:col-span-6 space-y-3.5">
                  {/* CLNCH Insight (Soft Peach) */}
                  <div className="relative rounded-2xl bg-[#FDF0E2] border border-[#F2DEC8] p-4">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-[#D85A12]" />
                        <span className="text-sm font-bold text-[#D85A12]">
                          CLNCH Insight
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9E4916]/80">
                        AI interpretation
                      </span>
                    </div>

                    {aiInsightText ? (
                      <p className="text-[13px] text-[#2A221B] leading-relaxed italic">
                        {aiInsightText}
                      </p>
                    ) : (
                      <div className="text-xs text-[#594433] space-y-2">
                        <p>
                          Captured context saved. Ask CLNCH to interpret fit, implications, or next actions.
                        </p>
                        {onAskClnch && (
                          <button
                            type="button"
                            onClick={() =>
                              onAskClnch(`What should I pay attention to first about "${displayTitle}"?`)
                            }
                            className="text-xs font-semibold text-[#B84A0E] hover:underline cursor-pointer"
                          >
                            Generate interpretation →
                          </button>
                        )}
                      </div>
                    )}

                    {userSavedReason && (
                      <div className="mt-2.5 pt-2.5 border-t border-[#ECCFB1] text-xs text-[#3C2E22]">
                        <span className="font-semibold text-[#8C4115]">Your note: </span>
                        <span>{userSavedReason}</span>
                      </div>
                    )}
                  </div>

                  {/* At a glance (Sage Green) */}
                  <div className="rounded-2xl bg-[#EDF4E4] border border-[#D8E6C7] p-4">
                    <div className="flex items-center gap-1.5 mb-2.5">
                      <ClipboardList className="w-4 h-4 text-[#164A33]" />
                      <span className="text-sm font-bold text-[#164A33]">
                        At a glance
                      </span>
                    </div>

                    {atAGlanceFacts.length > 0 ? (
                      <ul className="space-y-2">
                        {atAGlanceFacts.map((fact) => (
                          <li
                            key={fact.label}
                            className="flex items-start gap-2 text-[12.5px] text-[#1D2D23] leading-snug"
                          >
                            <CheckCircle2 className="w-4 h-4 text-[#2B8A3E] flex-shrink-0 mt-0.5" />
                            <span>
                              <strong className="font-semibold text-[#132419]">
                                {fact.label}:
                              </strong>{' '}
                              {fact.value}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-[#384B3F]">
                        No structured source facts extracted yet.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* LIVE SITE TAB */}
          {activeTab === 'live' && effectiveUrl && (
            <div className="bg-[#FAF6EC]">
              <div className="px-4 py-2 bg-[#F5EFE0] border-b border-[#E4DCC9] flex items-center justify-between gap-2 text-xs">
                <span className="text-[#4A554E] truncate">
                  Live webpage view · <strong className="text-[#164A33]">{domain}</strong>
                </span>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIframeLoading(true);
                      setIframeError(false);
                    }}
                    className="inline-flex items-center gap-1 text-[#B2541C] hover:underline font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reload</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenExternal}
                    className="inline-flex items-center gap-1 text-[#164A33] hover:underline font-semibold cursor-pointer"
                  >
                    <span>Open external</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="relative w-full h-[360px] bg-white">
                {iframeLoading && !iframeError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#FCF9F1]/90 z-10 px-4 text-center">
                    <div className="w-6 h-6 border-2 border-[#164A33] border-t-transparent rounded-full animate-spin mb-2" />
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
                      Many external sites enforce frame-protection headers (X-Frame-Options or CSP). Review the extracted Details tab or open the live page directly.
                    </p>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setActiveTab('details')}
                        className="px-4 py-2 rounded-full border border-[#DFD7C4] bg-white text-xs font-semibold text-[#17231C] hover:bg-[#FAF6EC] cursor-pointer"
                      >
                        Back to Details
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenExternal}
                        className="px-4 py-2 rounded-full bg-[#164A33] text-white text-xs font-semibold hover:bg-[#103826] inline-flex items-center gap-1.5 cursor-pointer"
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
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-[#142019]">
                    Eligibility & Requirements
                  </h4>
                  <p className="text-xs text-[#4A554E]">
                    Extracted criteria from the captured source.
                  </p>
                </div>
                {onAssessFit && (
                  <button
                    type="button"
                    onClick={onAssessFit}
                    disabled={assessingFit}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#164A33] hover:bg-[#103826] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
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
                      className="px-2.5 py-1 rounded-full bg-[#EDF4E4] border border-[#D8E6C7] text-xs font-medium text-[#164A33]"
                    >
                      {reg}
                    </span>
                  ))}
                </div>
              )}

              {requirements.length > 0 && (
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
              )}
            </div>
          )}

          {/* PLAN TAB */}
          {activeTab === 'plan' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-[#142019]">
                    Timeline & Action Plan
                  </h4>
                  <p className="text-xs text-[#4A554E]">
                    Key dates, status, and prepared actions grounded in this capture.
                  </p>
                </div>
                {opportunity?.status && (
                  <span className="px-2.5 py-1 rounded-full bg-[#FCEBD8] text-[#B2541C] text-xs font-semibold capitalize">
                    {opportunity.status.replace(/_/g, ' ')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resolvedDeadline && (
                  <div className="p-3.5 rounded-xl bg-[#FDF0E2] border border-[#F2DEC8] flex items-center gap-3">
                    <Calendar className="w-4 h-4 text-[#D85A12] flex-shrink-0" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9E4916] block">
                        Submission Deadline
                      </span>
                      <span className="text-sm font-bold text-[#2A2207]">
                        {resolvedDeadline}
                      </span>
                    </div>
                  </div>
                )}

                {preparedAction && (
                  <div className="p-3.5 rounded-xl bg-[#EDF4E4] border border-[#D8E6C7] flex items-start gap-3">
                    <ShieldCheck className="w-4 h-4 text-[#164A33] flex-shrink-0 mt-0.5" />
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#164A33] block">
                        Pending Approval
                      </span>
                      <span className="text-xs font-semibold text-[#1B2620]">
                        {preparedAction.title}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {onAskClnch && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onAskClnch(
                        `Build a concrete step-by-step preparation timeline for "${displayTitle}" before the deadline.`
                      )
                    }
                    className="px-4 py-2 rounded-full bg-[#164A33] hover:bg-[#103826] text-white text-xs font-semibold cursor-pointer"
                  >
                    Build step-by-step plan
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAskClnch(
                        `What documents or materials should I gather first for "${displayTitle}"?`
                      )
                    }
                    className="px-4 py-2 rounded-full border border-[#DFD7C4] bg-white hover:bg-[#FAF6EC] text-xs font-semibold text-[#17231C] cursor-pointer"
                  >
                    Checklist of materials
                  </button>
                </div>
              )}
            </div>
          )}

          {/* PROFILE FIT TAB (Progressively introduced after assessment) */}
          {activeTab === 'profile_fit' && assessment && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-[#142019]">Profile Fit Assessment</h4>
                  <p className="text-xs text-[#4A554E] mt-0.5">{assessment.summary}</p>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider flex-shrink-0 ${
                    assessment.fit_rating === 'strong'
                      ? 'bg-[#EDF4E4] text-[#164A33] border border-[#BBD7AE]'
                      : assessment.fit_rating === 'moderate'
                        ? 'bg-[#FDF0E2] text-[#B2541C] border border-[#F0D1B2]'
                        : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  {assessment.fit_rating} fit
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {assessment.matching_criteria.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[#EDF4E4] border border-[#D8E6C7] space-y-2">
                    <span className="text-xs font-bold text-[#164A33] block">
                      Matching Criteria
                    </span>
                    <ul className="space-y-1.5">
                      {assessment.matching_criteria.map((item, idx) => (
                        <li key={idx} className="text-xs text-[#1B2B21] flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#2B8A3E] flex-shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {assessment.missing_criteria.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[#FDF0E2] border border-[#F2DEC8] space-y-2">
                    <span className="text-xs font-bold text-[#B2541C] block">
                      Gaps & Questions to Verify
                    </span>
                    <ul className="space-y-1.5">
                      {assessment.missing_criteria.map((item, idx) => (
                        <li key={idx} className="text-xs text-[#2B2017] flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#D85A12] flex-shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {assessment.recommendations.length > 0 && (
                <div className="p-3.5 rounded-xl bg-white border border-[#EDE6D6] space-y-1.5">
                  <span className="text-xs font-bold text-[#142019] block">
                    Recommended Next Steps
                  </span>
                  <ul className="space-y-1">
                    {assessment.recommendations.map((rec, idx) => (
                      <li key={idx} className="text-xs text-[#2D3831] flex items-start gap-2">
                        <span className="text-[#164A33] font-bold">•</span>
                        <span>{rec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* DOCUMENTS TAB (Progressively introduced when files/drafts/sources exist) */}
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
                    className="text-xs font-semibold text-[#164A33] hover:underline cursor-pointer"
                  >
                    Open full drawer →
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
                    <FileText className="w-4 h-4 text-[#164A33] flex-shrink-0" />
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
                          className="text-[#164A33] hover:underline flex-shrink-0 inline-flex items-center gap-1 font-semibold"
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

        {/* Desktop Right-Edge Vertical File Divider Tabs */}
        {availableTabs.length > 0 && (
          <div
            role="tablist"
            aria-label="Capture card sections"
            className="hidden md:flex flex-col gap-1.5 pt-4 -ml-px relative z-0 flex-shrink-0"
          >
            {availableTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    if (tab.id === 'live') {
                      setIframeLoading(true);
                      setIframeError(false);
                    }
                    setActiveTab(tab.id);
                  }}
                  title={tab.label}
                  className={`group flex flex-col items-center justify-center gap-1.5 w-11 py-3 px-1.5 rounded-r-2xl border border-l-0 transition-all cursor-pointer select-none ${
                    isActive
                      ? 'bg-[#F8C89B] border-[#E3B082] text-[#2A170A] shadow-sm translate-x-0 font-bold z-10'
                      : 'bg-[#F5EFE0] border-[#E4DCC9] text-[#4C554F] hover:bg-[#EFE7D5] hover:text-[#164A33]'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 flex-shrink-0 ${
                      isActive ? 'text-[#A2430E]' : 'text-[#5A655E]'
                    }`}
                  />
                  <span className="text-[11px] tracking-wide whitespace-nowrap [writing-mode:vertical-rl]">
                    {tab.label}
                  </span>
                </button>
              );
            })}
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
