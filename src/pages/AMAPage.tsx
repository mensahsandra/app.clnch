import {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Bell,
  ArrowRight,
  GraduationCap,
  Briefcase,
  Layers,
  Mail,
  Target,
  FileText,
  Link2,
  Compass,
  Loader2,
  MoreHorizontal,
  Archive,
  Settings as SettingsIcon,
  BookOpen,
  PenLine,
  Check,
  Plus,
  Palette,
  Clock,
  Bookmark,
  Globe,
  LayoutGrid,
  List,
  Zap,
  Calendar,
  CheckSquare,
  X,
  Unlink,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useOpportunities } from '../context/OpportunitiesContext';
import { useMemory } from '../context/MemoryContext';
import { useMonitoring } from '../context/MonitoringContext';
import NotificationsMenu, { type NotificationEntry } from '../components/NotificationsMenu';
import { supabase } from '../services/supabase';
import { createConversationSession, appendSessionMessage } from '../services/sessionService';
import {
  getArchivedGoals,
  getGoalCustomizations,
  getArchivedAttentionItems,
  archiveAttentionEntry,
  getAttentionColors,
  saveAttentionColor,
  GOALS_ARCHIVE_EVENT,
  GOALS_CUSTOMIZE_EVENT,
  ATTENTION_ARCHIVE_EVENT,
  ATTENTION_COLOR_EVENT,
  type ArchivedGoalEntry,
  type ArchivedAttentionEntry,
  type GoalCustomization,
  type GoalIconKind,
  type GoalTone,
} from '../utils/goalArchive';
import {
  archiveStoredGoal,
  createStoredGoal,
  getActiveStoredGoals,
  getDomainDefaults,
  getGoalItemLinks,
  GOALS_UPDATED_EVENT,
  GOAL_LINKS_UPDATED_EVENT,
  inferGoalDomain,
  inferGoalIconForDomain,
  inferGoalToneForDomain,
  linkItemToGoal,
  resolveConnectedItemsForGoal,
  unlinkItemFromGoal,
  updateStoredGoal,
  type GoalDomain,
  type GoalLinkedItemType,
} from '../services/goalService';
import {
  TRACKING_STAGE_LABELS,
  TRACKING_UPDATED_EVENT,
  getDeadlineDiffDays,
  getTrackedMap,
  isApproachingDeadline,
  resolveOpportunityNextStep,
  type TrackedOpportunityEntry,
} from '../utils/trackingStore';
import { DEMO_DISCOVER, computeDateStatus } from './DiscoverPage';
import { matchDiscoverItemToProfile } from '../utils/profileMatching';
import {
  CARD_PALETTE_LIST,
  CARD_TEXT_TOKENS,
  resolveCardPalette,
  resolveCardPaletteId,
  type CardPaletteId,
} from '../utils/cardPalettes';
import type { ApplicationSession, DiscoverItem, Opportunity } from '../types';

interface GoalConnectedItem {
  id: string;
  itemType: GoalLinkedItemType;
  itemId: string;
  label: string;
  meta?: string;
  kind: 'doc' | 'bookmark' | 'web';
  to: string;
}

interface GoalCardItem {
  id: string;
  title: string;
  subtitle: string;
  domain: GoalDomain;
  statusLabel: 'In progress' | 'Active' | 'Exploring';
  statusTone: 'sage' | 'peach';
  connectedCount?: number;
  threadsCount?: number;
  connectedItems?: GoalConnectedItem[];
  allConnectedItems?: GoalConnectedItem[];
  callout?: {
    kind: 'attention' | 'next';
    title: string;
    subtitle: string;
    to: string;
  };
  actionLabel: string;
  to: string;
  tone: GoalTone;
  iconKind: GoalIconKind;
}

interface AttentionDateLine {
  text: string;
  tone?: 'default' | 'muted' | 'urgent';
}

interface AttentionItem {
  id: string;
  reasonLabel: string;
  title: string;
  contextLine?: string | null;
  nextAction: string;
  dateMetaLines: AttentionDateLine[];
  badgeLabel?: string | null;
  hasConfirmedDeadline?: boolean;
  to?: string | null;
  iconKind: 'doc' | 'link' | 'network';
  tone?: GoalTone;
}

function CardColorPalettePicker({
  currentTone,
  onSelect,
}: {
  currentTone?: GoalTone | null;
  onSelect: (paletteId: CardPaletteId) => void;
}) {
  const activeId = resolveCardPaletteId(currentTone);

  return (
    <div role="radiogroup" aria-label="Card color palette" className="grid grid-cols-1 gap-1">
      {CARD_PALETTE_LIST.map((opt) => {
        const selected = activeId === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            aria-label={`${opt.label}${selected ? ', selected' : ''}`}
            onClick={() => onSelect(opt.id)}
            style={
              {
                '--swatch-accent': opt.accent,
                backgroundColor: selected ? opt.surface : 'transparent',
                borderColor: selected ? opt.accent : 'transparent',
              } as CSSProperties
            }
            className="w-full px-2 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors hover:bg-cream-fill/55 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:[outline-color:var(--swatch-accent)] cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                style={{
                  backgroundColor: opt.accent,
                  outline: selected ? `2px solid ${opt.accent}` : undefined,
                  outlineOffset: selected ? '2px' : undefined,
                }}
                className="w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0"
              >
                {selected && <Check className="w-2.5 h-2.5 text-white" aria-hidden="true" />}
              </span>
              <span
                className={`text-xs truncate ${
                  selected ? 'font-semibold text-charcoal' : 'font-medium text-body'
                }`}
              >
                {opt.label}
              </span>
            </span>
            {selected && (
              <span className="text-[10px] font-semibold" style={{ color: opt.accent }}>
                Selected
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const GOAL_ICON_OPTIONS: Array<{ kind: GoalIconKind; label: string }> = [
  { kind: 'grad', label: 'Academic' },
  { kind: 'briefcase', label: 'Career' },
  { kind: 'layers', label: 'Research' },
  { kind: 'mail', label: 'Follow up' },
  { kind: 'target', label: 'Focus' },
  { kind: 'compass', label: 'Explore' },
  { kind: 'book', label: 'Reading' },
  { kind: 'pen', label: 'Writing' },
];

const HEADER_PHRASES = [
  { heading: "Today's context", subheading: 'Pick up where you left off.' },
  { heading: "Today's context", subheading: 'Everything saved stays within reach.' },
  { heading: 'Back in your workspace', subheading: 'Ready to move forward from where you left off.' },
  { heading: 'In focus today', subheading: 'Recall what matters and keep going.' },
  { heading: 'Your active context', subheading: "Pick up any thread whenever you're ready." },
] as const;

const CAPTURE_CALLOUT_PHRASES = [
  { line1: 'Found something worth keeping?', line2: 'Bring it to CLNCH.' },
  { line1: 'What should we work on?', line2: 'Drop a link, note, or question.' },
  { line1: 'Spotted a useful detail?', line2: 'Save it before it slips away.' },
  { line1: 'Got a link or deadline in mind?', line2: 'Keep it here for later.' },
  { line1: 'Ready to start something new?', line2: 'Bring it into CLNCH.' },
] as const;

function pickRandomPhrase<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function deriveInquiryTitle(query: string): string {
  const isUrl = Boolean(query.match(/https?:\/\//i));
  if (isUrl) {
    try {
      const u = new URL(query.match(/https?:\/\/[^\s]+/i)?.[0] || '');
      return `Context: ${u.hostname.replace(/^www\./, '')}`;
    } catch {
      return 'Web Context Inquiry';
    }
  }
  const cleaned = query
    .trim()
    .replace(/^([Ff]ind|[Ss]earch for|[Ww]hat are|[Tt]ell me about|[Ll]ooking for)\s+/i, '');
  if (!cleaned) return 'New Inquiry';
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return capitalized.length > 50 ? `${capitalized.slice(0, 47)}…` : capitalized;
}

function formatShortDate(iso?: string): string | null {
  if (!iso) return null;
  const dateOnlyMatch = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    return new Date(year, month - 1, day).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatClockTime24(hours: number, minutes: number): string {
  const period = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const paddedMin = String(minutes).padStart(2, '0');
  return `${hour12}:${paddedMin} ${period}`;
}

function extractExplicitTimeZone(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/z$/i.test(trimmed)) return 'UTC';
  const offsetMatch = trimmed.match(/([+-]\d{2}:?\d{2})$/);
  if (offsetMatch) return `GMT${offsetMatch[1]}`;
  const abbrMatch = trimmed.match(
    /\b(UTC|GMT|EST|EDT|CST|CDT|MST|MDT|PST|PDT|WAT|EAT|BST|CET|CEST|IST|JST|AEST|AEDT)\b/i
  );
  if (abbrMatch) return abbrMatch[1].toUpperCase();
  return null;
}

function formatSourceDateTime(rawDate?: string, rawTime?: string, rawTimeZone?: string): string {
  const dateLabel = formatShortDate(rawDate);
  if (!dateLabel) return 'Date not listed';

  // Prefer explicit time field when provided cleanly (HH:MM)
  if (rawTime && rawTime.trim()) {
    const hmMatch = rawTime.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?/);
    const explicitTz =
      extractExplicitTimeZone(rawTimeZone) ||
      extractExplicitTimeZone(rawTime) ||
      extractExplicitTimeZone(rawDate);

    if (hmMatch) {
      const hours = Number(hmMatch[1]);
      const mins = Number(hmMatch[2]);
      if (hours >= 0 && hours <= 23 && mins >= 0 && mins <= 59) {
        const timeText = formatClockTime24(hours, mins);
        return explicitTz
          ? `${dateLabel} · ${timeText} ${explicitTz}`
          : `${dateLabel} · ${timeText} · Time zone not listed`;
      }
    }
    return explicitTz
      ? `${dateLabel} · ${rawTime.trim()} ${explicitTz}`
      : `${dateLabel} · ${rawTime.trim()} · Time zone not listed`;
  }

  // Check if rawDate itself contains an explicit time (never infer 11:59 PM from date-only strings)
  const isoTimeMatch = rawDate?.trim().match(/[T\s](\d{1,2}):(\d{2})(?::\d{2})?/);
  if (isoTimeMatch && rawDate) {
    const hours = Number(isoTimeMatch[1]);
    const mins = Number(isoTimeMatch[2]);
    if (hours >= 0 && hours <= 23 && mins >= 0 && mins <= 59) {
      const timeText = formatClockTime24(hours, mins);
      const explicitTz = extractExplicitTimeZone(rawTimeZone) || extractExplicitTimeZone(rawDate);
      return explicitTz
        ? `${dateLabel} · ${timeText} ${explicitTz}`
        : `${dateLabel} · ${timeText} · Time zone not listed`;
    }
  }

  return `${dateLabel} · Time not listed`;
}

function GoalIcon({ kind, className = 'w-4 h-4' }: { kind: GoalIconKind; className?: string }) {
  switch (kind) {
    case 'grad':
      return <GraduationCap className={className} aria-hidden="true" />;
    case 'briefcase':
      return <Briefcase className={className} aria-hidden="true" />;
    case 'layers':
      return <Layers className={className} aria-hidden="true" />;
    case 'mail':
      return <Mail className={className} aria-hidden="true" />;
    case 'compass':
      return <Compass className={className} aria-hidden="true" />;
    case 'book':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'pen':
      return <PenLine className={className} aria-hidden="true" />;
    default:
      return <Target className={className} aria-hidden="true" />;
  }
}

interface GoalPresetOption {
  title: string;
  iconKind: GoalIconKind;
  tone: GoalTone;
  focusOptions: string[];
}

const GOAL_PRESETS: GoalPresetOption[] = [
  {
    title: 'Career Search',
    iconKind: 'briefcase',
    tone: 'orange',
    focusOptions: [
      'Roles, internships & career opportunities',
      'Apply to 5 jobs',
      'Prepare CV & portfolio',
      'Explore full-time & contract roles',
    ],
  },
  {
    title: 'Academic & Graduate Studies',
    iconKind: 'grad',
    tone: 'green',
    focusOptions: [
      'Master programmes, scholarships & admissions',
      'Shortlist 3 programmes',
      'Check scholarship deadlines',
      'Draft personal statement',
    ],
  },
  {
    title: 'Funding & Grants',
    iconKind: 'layers',
    tone: 'teal',
    focusOptions: [
      'Grants, bursaries & non-dilutive support',
      'Track funding calls',
      'Prepare project proposal',
      'Compare award criteria',
    ],
  },
  {
    title: 'Find Events',
    iconKind: 'compass',
    tone: 'blue',
    focusOptions: [
      'Conferences, summits & peer gatherings',
      'Save registration deadlines',
      'Connect with speakers',
      'Search for local meetups',
    ],
  },
  {
    title: 'Follow Up',
    iconKind: 'mail',
    tone: 'purple',
    focusOptions: [
      'Interact with someone',
      'Reply to a collaborator',
      'Reach out to a mentor',
      'Check on an application',
    ],
  },
  {
    title: 'Project Research',
    iconKind: 'layers',
    tone: 'teal',
    focusOptions: [
      'Papers, labs & research directions',
      'Download key resources',
      'Compare saved notes & links',
      'Organize reading list',
    ],
  },
];

const GENERAL_FOCUS_OPTIONS = [
  'Search for something on the web',
  'Meet a deadline',
  'Interact with someone',
  'Download something',
  'Find events or opportunities',
];

function getSuggestedFocusOptions(goalTitle: string): string[] {
  const lower = goalTitle.trim().toLowerCase();
  if (!lower) {
    return [
      'Roles, internships & career opportunities',
      'Master programmes, scholarships & admissions',
      'Grants, bursaries & non-dilutive support',
      'Conferences, summits & peer gatherings',
      'Meet a deadline',
    ];
  }

  const exactPreset = GOAL_PRESETS.find((p) => p.title.toLowerCase() === lower);
  if (exactPreset) return exactPreset.focusOptions;

  const domain = inferGoalDomain(goalTitle);
  if (domain === 'career') return GOAL_PRESETS[0].focusOptions;
  if (domain === 'academic') return GOAL_PRESETS[1].focusOptions;
  if (domain === 'funding') return GOAL_PRESETS[2].focusOptions;
  if (domain === 'events') return GOAL_PRESETS[3].focusOptions;
  if (/(follow|interact|people|person|someone|contact|email|reply|mentor|network)/.test(lower)) {
    return GOAL_PRESETS[4].focusOptions;
  }
  if (domain === 'research') return GOAL_PRESETS[5].focusOptions;

  return GENERAL_FOCUS_OPTIONS;
}

function HorizontalFadedDivider({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`h-px w-full bg-gradient-to-r from-charcoal/20 via-charcoal/14 to-charcoal/10 ${className}`}
    />
  );
}

interface GoalIllustrationSpec {
  src: string;
  trimTopGradient?: boolean;
  softTopEdge?: boolean;
}

function getGoalIllustrationSpec(kind: GoalIconKind, title = ''): GoalIllustrationSpec {
  const lower = title.toLowerCase();

  if (/\b(job|jobs|hiring|employment|workplace)\b/.test(lower)) {
    return {
      src: '/assets/aistudio/clnch_goal_job_search_043e8eba.png',
      trimTopGradient: true,
    };
  }
  if (/(career|intern|role|resume|cv)/.test(lower)) {
    return {
      src: '/assets/aistudio/clnch_career_search_6ae5d435.png',
    };
  }
  if (/(scholar|fellow|grad|master|phd|university|academic|tuition|bursary|grant)/.test(lower)) {
    return {
      src: '/assets/aistudio/finding_scholarship_b1da6acb.png',
    };
  }
  if (/(build|project|startup|venture|code|software|tech|product|prototype|research|paper|lab)/.test(lower)) {
    return {
      src: '/assets/aistudio/clnch_goal_build_project_a4b321a1.png',
      softTopEdge: true,
    };
  }
  if (/(application|apply|submit|follow|email|letter|statement|pitch)/.test(lower)) {
    return {
      src: '/assets/aistudio/clnch_goal_applications_53a64bf1.png',
      trimTopGradient: true,
    };
  }
  if (/(semester|plan|course|syllabus|schedule|deadline|calendar|term|exam|midterm|prep)/.test(lower)) {
    return {
      src: '/assets/aistudio/clnch_goal_semester_planning_a5ce1ff5.png',
      trimTopGradient: true,
    };
  }

  switch (kind) {
    case 'grad':
    case 'book':
      return { src: '/assets/aistudio/finding_scholarship_b1da6acb.png' };
    case 'briefcase':
      return { src: '/assets/aistudio/clnch_career_search_6ae5d435.png' };
    case 'layers':
      return {
        src: '/assets/aistudio/clnch_goal_build_project_a4b321a1.png',
        softTopEdge: true,
      };
    case 'mail':
    case 'pen':
      return {
        src: '/assets/aistudio/clnch_goal_applications_53a64bf1.png',
        trimTopGradient: true,
      };
    case 'target':
      return {
        src: '/assets/aistudio/clnch_goal_semester_planning_a5ce1ff5.png',
        trimTopGradient: true,
      };
    default:
      return {
        src: '/assets/aistudio/clnch_goal_general_goal_a215d8ed.png',
        softTopEdge: true,
      };
  }
}

function GoalCardVignette({ kind, title }: { kind: GoalIconKind; title?: string }) {
  const spec = getGoalIllustrationSpec(kind, title);

  const maskStyle: CSSProperties = spec.trimTopGradient
    ? {
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 19%, black 33%, black 93%, transparent 100%), linear-gradient(to right, transparent 0%, black 14%, black 96%, transparent 100%)',
        WebkitMaskComposite: 'source-in',
        maskImage:
          'linear-gradient(to bottom, transparent 19%, black 33%, black 93%, transparent 100%), linear-gradient(to right, transparent 0%, black 14%, black 96%, transparent 100%)',
        maskComposite: 'intersect',
      }
    : spec.softTopEdge
    ? {
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 6%, black 18%, black 93%, transparent 100%), linear-gradient(to right, transparent 0%, black 12%, black 96%, transparent 100%)',
        WebkitMaskComposite: 'source-in',
        maskImage:
          'linear-gradient(to bottom, transparent 6%, black 18%, black 93%, transparent 100%), linear-gradient(to right, transparent 0%, black 12%, black 96%, transparent 100%)',
        maskComposite: 'intersect',
      }
    : {
        WebkitMaskImage:
          'radial-gradient(ellipse at 54% 56%, black 58%, transparent 98%)',
        maskImage:
          'radial-gradient(ellipse at 54% 56%, black 58%, transparent 98%)',
      };

  return (
    <div
      aria-hidden="true"
      className="w-28 sm:w-36 md:w-40 overflow-hidden pointer-events-none select-none opacity-80 sm:opacity-90"
    >
      <img
        src={spec.src}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        style={maskStyle}
        className={`w-full h-auto object-contain mix-blend-multiply contrast-[1.04] brightness-[1.04] pointer-events-none select-none ${
          spec.trimTopGradient ? '-mt-4 sm:-mt-5' : spec.softTopEdge ? '-mt-1.5' : ''
        }`}
      />
    </div>
  );
}

function AddGoalIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 190 92"
      className="w-28 sm:w-40 md:w-44 h-auto pointer-events-none select-none opacity-80 sm:opacity-100"
      fill="none"
    >
      <path
        d="M8 92 C48 48, 108 18, 190 12 V92 Z"
        fill="#C9D9C9"
        opacity="0.72"
      />
      <path
        d="M68 92 C98 58, 138 56, 160 68 C172 56, 184 58, 190 66 V92 Z"
        fill="#78A99A"
        opacity="0.88"
      />
    </svg>
  );
}

function AttentionCornerIllustration() {
  return (
    <div
      aria-hidden="true"
      className="w-24 md:w-28 lg:w-32 overflow-hidden pointer-events-none select-none opacity-90"
    >
      <img
        src="/assets/aistudio/needs_your_attention_41ba5253.png"
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        style={{
          WebkitMaskImage:
            'radial-gradient(ellipse at 52% 54%, black 58%, transparent 98%)',
          maskImage:
            'radial-gradient(ellipse at 52% 54%, black 58%, transparent 98%)',
        }}
        className="w-full h-auto object-contain mix-blend-multiply contrast-[1.03] brightness-[1.04] pointer-events-none select-none"
      />
    </div>
  );
}

function FoundForYouCornerIllustration() {
  return (
    <div
      aria-hidden="true"
      className="w-24 md:w-28 lg:w-32 overflow-hidden pointer-events-none select-none opacity-95"
    >
      <img
        src="/assets/aistudio/Designer_caf5cad1.png"
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="w-full h-auto object-contain mix-blend-multiply pointer-events-none select-none"
      />
    </div>
  );
}

interface ActiveGoalCardProps {
  key?: string;
  card: GoalCardItem;
  isLifted: boolean;
  isMenuOpen: boolean;
  onOpen: (to: string) => void;
  onInspectGoal: (card: GoalCardItem) => void;
  onArchive: (card: GoalCardItem) => void;
  onCustomize: (goalId: string, patch: GoalCustomization) => void;
  onToggleMenu: (id: string) => void;
  onLongPress: (id: string) => void;
  onManageInSettings: () => void;
}

function ActiveGoalCard({
  card,
  isLifted,
  isMenuOpen,
  onOpen,
  onInspectGoal,
  onArchive,
  onCustomize,
  onToggleMenu,
  onLongPress,
  onManageInSettings,
}: ActiveGoalCardProps) {
  const holdTimerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(card.title);
  const [draftSubtitle, setDraftSubtitle] = useState(card.subtitle);

  useEffect(() => {
    if (!isMenuOpen) {
      setIsRenaming(false);
    }
    setDraftTitle(card.title);
    setDraftSubtitle(card.subtitle);
  }, [isMenuOpen, card.title, card.subtitle]);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoldTimer();
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('[data-goal-action]')) return;

    startPosRef.current = { x: e.clientX, y: e.clientY };
    suppressNextClickRef.current = false;
    clearHoldTimer();

    holdTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(12);
        }
      } catch {
        /* ignore vibration errors */
      }
      onLongPress(card.id);
    }, 380);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!startPosRef.current || holdTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - startPosRef.current.x);
    const dy = Math.abs(e.clientY - startPosRef.current.y);
    if (dx > 8 || dy > 8) {
      clearHoldTimer();
    }
  };

  const handlePointerEnd = () => {
    clearHoldTimer();
    startPosRef.current = null;
  };

  const handleCardActivate = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (isLifted) {
      onLongPress('');
      return;
    }
    onInspectGoal(card);
  };

  const handleSaveRename = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmedTitle = draftTitle.trim();
    if (!trimmedTitle) return;
    onCustomize(card.id, {
      title: trimmedTitle,
      subtitle: draftSubtitle.trim() || card.subtitle,
    });
    setIsRenaming(false);
    onToggleMenu('');
  };

  const activeSurface = isHovered || isLifted || isMenuOpen;
  const palette = resolveCardPalette(card.tone);

  return (
    <div
      data-goal-card
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      style={{
        backgroundColor: activeSurface ? palette.hover : palette.surface,
        borderColor: palette.border,
      }}
      className="group relative w-full rounded-2xl border shadow-[0_2px_10px_rgba(34,26,18,0.045)] transition-[transform,background-color,box-shadow] duration-[160ms] ease-in-out motion-reduce:transition-none [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:motion-reduce:hover:translate-y-0 hover:shadow-[0_8px_22px_rgba(34,26,18,0.08)] has-[[data-card-main]:active]:scale-[0.99] motion-reduce:has-[[data-card-main]:active]:scale-100"
    >
      {/* Clipped scenic illustration layer inside the card bounds */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
      >
        <div
          className={`absolute right-0 ${
            card.callout ? 'bottom-12' : 'bottom-0'
          } transition-transform duration-[220ms] ease-out [@media(hover:hover)]:group-hover:scale-[1.02] motion-reduce:transition-none`}
        >
          <GoalCardVignette kind={card.iconKind} title={card.title} />
        </div>
      </div>

      {/* Full-card accessible hit target (sibling to chip buttons and corner pocket — never nested buttons) */}
      <button
        type="button"
        data-card-main
        onClick={handleCardActivate}
        onContextMenu={(e) => {
          e.preventDefault();
          onLongPress(card.id);
        }}
        aria-label={`Open ${card.title}`}
        style={{ '--card-accent': palette.accent } as CSSProperties}
        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:var(--card-accent)] cursor-pointer"
      />

      {/* Visual card content layer */}
      <div className="relative z-10 pointer-events-none p-4 sm:p-5 lg:p-6 flex flex-col justify-between gap-3.5 sm:gap-4 h-full select-none">
        <div>
          <div className="flex items-start gap-3 sm:gap-3.5 pr-10">
            <div
              style={{
                backgroundColor: activeSurface ? palette.surface : palette.hover,
                borderColor: palette.border,
                color: palette.accent,
              }}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center flex-shrink-0 transition-colors duration-[200ms]"
            >
              <GoalIcon kind={card.iconKind} className="w-5 h-5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center flex-wrap gap-2">
                <h3
                  style={{ color: CARD_TEXT_TOKENS.title }}
                  className="font-editorial font-semibold text-[19px] sm:text-[22px] leading-tight"
                >
                  {card.title}
                </h3>
                <span className="inline-flex items-center rounded-md border border-[#252C27]/15 bg-[#FCFDF9]/85 px-2 py-0.5 text-[11px] font-medium text-[#252C27]">
                  {card.statusLabel}
                </span>
              </div>
              {card.subtitle && (
                <p
                  style={{ color: CARD_TEXT_TOKENS.secondary }}
                  className="text-[13px] leading-snug mt-1 line-clamp-2 pr-1 sm:pr-24"
                >
                  {card.subtitle}
                </p>
              )}
            </div>
          </div>

          {((typeof card.connectedCount === 'number' && card.connectedCount > 0) ||
            (typeof card.threadsCount === 'number' && card.threadsCount > 0)) && (
            <div className="mt-3.5 sm:mt-4 space-y-2.5 pr-1 sm:pr-28">
              <div
                style={{ color: CARD_TEXT_TOKENS.secondary }}
                className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs"
              >
                {typeof card.connectedCount === 'number' && card.connectedCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Link2 className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                    <span>
                      {card.connectedCount} connected {card.connectedCount === 1 ? 'item' : 'items'}
                    </span>
                  </span>
                )}
                {typeof card.connectedCount === 'number' &&
                  card.connectedCount > 0 &&
                  typeof card.threadsCount === 'number' &&
                  card.threadsCount > 0 && (
                    <span aria-hidden="true" className="h-3.5 w-px bg-[#252C27]/20" />
                  )}
                {typeof card.threadsCount === 'number' && card.threadsCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Layers className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                    <span>
                      {card.threadsCount} {card.threadsCount === 1 ? 'thread' : 'threads'}
                    </span>
                  </span>
                )}
              </div>

              {card.connectedItems && card.connectedItems.length > 0 && (
                <div className="flex flex-wrap gap-2 pointer-events-auto">
                  {card.connectedItems.map((cItem) => (
                    <button
                      key={cItem.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(cItem.to);
                      }}
                      style={{ '--card-accent': palette.accent } as CSSProperties}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#252C27]/15 bg-[#FCFDF9]/90 hover:bg-[#FCFDF9] px-3 py-1.5 text-xs font-medium text-[#252C27] transition-colors cursor-pointer max-w-full sm:max-w-[205px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:[outline-color:var(--card-accent)]"
                    >
                      {cItem.kind === 'doc' ? (
                        <FileText className="w-3.5 h-3.5 text-[#4F5751] flex-shrink-0" aria-hidden="true" />
                      ) : cItem.kind === 'bookmark' ? (
                        <Bookmark className="w-3.5 h-3.5 text-[#4F5751] flex-shrink-0" aria-hidden="true" />
                      ) : (
                        <Globe className="w-3.5 h-3.5 text-[#4F5751] flex-shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{cItem.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {card.callout ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(card.callout!.to);
            }}
            style={{ '--card-accent': palette.accent } as CSSProperties}
            className="pointer-events-auto w-full rounded-xl bg-[#FCFDF9]/82 hover:bg-[#FCFDF9] border border-[#252C27]/14 px-3.5 py-2.5 min-h-[44px] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:var(--card-accent)]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                style={{
                  backgroundColor: palette.hover,
                  color: palette.accent,
                  borderColor: palette.border,
                }}
                className="w-8 h-8 rounded-lg border flex items-center justify-center flex-shrink-0"
              >
                {card.callout.kind === 'attention' ? (
                  <Clock className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Zap className="w-4 h-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <p
                  style={{ color: CARD_TEXT_TOKENS.title }}
                  className="text-[13px] font-semibold leading-tight"
                >
                  {card.callout.title}
                </p>
                <p
                  style={{ color: CARD_TEXT_TOKENS.secondary }}
                  className="text-xs truncate mt-0.5"
                >
                  {card.callout.subtitle}
                </p>
              </div>
            </div>
            <ArrowRight
              style={{ color: palette.accent }}
              className="w-4 h-4 flex-shrink-0 transition-transform duration-[160ms] ease-out group-hover:translate-x-0.5 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </button>
        ) : (
          <div className="pt-1 flex items-center">
            <span
              style={{ color: palette.accent }}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap"
            >
              <span>{card.actionLabel}</span>
              <ArrowRight
                className="w-3.5 h-3.5 transition-transform duration-[160ms] ease-out group-hover:translate-x-0.5 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </span>
          </div>
        )}
      </div>

      {/* Subtle circular ⋯ goal options button at top-right */}
      <div data-goal-action className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 z-30">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMenu(card.id);
          }}
          aria-label={`Goal options for ${card.title}`}
          title="Goal options"
          style={
            {
              '--card-accent': palette.accent,
              backgroundColor: isMenuOpen ? palette.hover : '#FCFDF9E6',
              borderColor: palette.border,
              color: CARD_TEXT_TOKENS.title,
            } as CSSProperties
          }
          className="w-9 h-9 sm:w-8 sm:h-8 rounded-full border flex items-center justify-center transition-colors duration-[180ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:var(--card-accent)] cursor-pointer"
        >
          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Goal options popover: Rename Goal, Change Icon, Change Color, Archive Goal */}
      {isMenuOpen && (
        <div
          data-goal-action
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 sm:right-1 top-12 z-30 w-60 max-w-[calc(100vw-5.5rem)] rounded-xl bg-card-white border border-card-border shadow-[0_12px_28px_rgba(23,59,53,0.12)] py-2 text-xs text-charcoal"
        >
          {isRenaming ? (
            <form onSubmit={handleSaveRename} className="px-3 py-1 space-y-2">
              <div>
                <label className="block text-[11px] font-medium text-slate mb-1">
                  Goal name
                </label>
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  autoFocus
                  className="w-full rounded-lg bg-card-white border border-card-border px-2.5 py-1.5 text-xs text-charcoal focus:outline-none focus:border-primary"
                  placeholder="Goal title"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate mb-1">
                  Context note
                </label>
                <input
                  type="text"
                  value={draftSubtitle}
                  onChange={(e) => setDraftSubtitle(e.target.value)}
                  className="w-full rounded-lg bg-card-white border border-card-border px-2.5 py-1.5 text-xs text-charcoal focus:outline-none focus:border-primary"
                  placeholder="Short focus note"
                />
              </div>
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setIsRenaming(false)}
                  className="px-2.5 py-1 rounded-md text-slate hover:text-charcoal hover:bg-cream-fill/60 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-md bg-primary hover:bg-primary-hover text-white font-medium transition-colors cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => setIsRenaming(true)}
                className="w-full px-3 py-2 text-left text-charcoal hover:bg-cream-fill/55 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <PenLine className="w-3.5 h-3.5 text-slate" aria-hidden="true" />
                <span>Rename Goal</span>
              </button>

              <div className="px-3 py-2 border-t border-card-border/70">
                <p className="text-[11px] text-slate mb-1.5">Change Icon</p>
                <div className="grid grid-cols-4 gap-1">
                  {GOAL_ICON_OPTIONS.map((opt) => {
                    const selected = card.iconKind === opt.kind;
                    return (
                      <button
                        key={opt.kind}
                        type="button"
                        aria-label={`Use ${opt.label} icon`}
                        title={opt.label}
                        onClick={() => onCustomize(card.id, { iconKind: opt.kind })}
                        className={`h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                          selected
                            ? 'bg-cream-fill text-charcoal ring-1 ring-sage-accent'
                            : 'text-slate hover:text-charcoal hover:bg-cream-fill/55'
                        }`}
                      >
                        <GoalIcon kind={opt.kind} className="w-3.5 h-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="px-3 py-2 border-t border-card-border/70">
                <p className="text-[11px] text-body mb-1.5">Change Color</p>
                <CardColorPalettePicker
                  currentTone={card.tone}
                  onSelect={(paletteId) => onCustomize(card.id, { tone: paletteId })}
                />
              </div>

              <div className="my-1 h-px bg-gradient-to-r from-charcoal/12 via-charcoal/5 to-transparent" />

              <button
                type="button"
                role="menuitem"
                onClick={() => onInspectGoal(card)}
                className="w-full px-3 py-1.5 text-left text-charcoal hover:bg-cream-fill/55 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5 text-slate" aria-hidden="true" />
                <span>Open Goal</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => onManageInSettings()}
                className="w-full px-3 py-1.5 text-left text-charcoal hover:bg-cream-fill/55 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <SettingsIcon className="w-3.5 h-3.5 text-slate" aria-hidden="true" />
                <span>Archived Goals</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => onArchive(card)}
                className="w-full px-3 py-1.5 text-left text-charcoal hover:bg-cream-fill/55 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5 text-slate" aria-hidden="true" />
                <span>Archive Goal</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface AttentionPaperCardProps {
  key?: string;
  item: AttentionItem;
  tone: GoalTone;
  scheduledLabel?: string;
  isLifted: boolean;
  isMenuOpen: boolean;
  onOpen: (to: string) => void;
  onArchive: (item: AttentionItem) => void;
  onChangeColor: (itemId: string, tone: GoalTone) => void;
  onToggleMenu: (itemId: string) => void;
  onScheduleReminder: (item: AttentionItem, targetDate: Date, labelText: string) => void;
  onLongPress: (id: string) => void;
}

function AttentionPaperCard({
  item,
  tone,
  scheduledLabel,
  isLifted,
  isMenuOpen,
  onOpen,
  onArchive,
  onChangeColor,
  onToggleMenu,
  onScheduleReminder,
  onLongPress,
}: AttentionPaperCardProps) {
  const holdTimerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<'color' | 'schedule' | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const [customHours, setCustomHours] = useState('4');
  const [customDate, setCustomDate] = useState(() => {
    const d = new Date(Date.now() + 6 * 3600 * 1000);
    return d.toISOString().split('T')[0];
  });
  const [customTime, setCustomTime] = useState(() => {
    const d = new Date(Date.now() + 6 * 3600 * 1000);
    return d.toTimeString().slice(0, 5);
  });

  useEffect(() => {
    if (!isMenuOpen) {
      setActiveSubmenu(null);
      setMenuPosition(null);
    }
  }, [isMenuOpen]);

  useLayoutEffect(() => {
    if (!isMenuOpen) return;

    const updatePosition = () => {
      const trigger = menuTriggerRef.current;
      if (!trigger || typeof window === 'undefined') return;

      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const menuW = Math.min(264, vw - 16);
      const left = Math.max(8, Math.min(rect.right - menuW, vw - menuW - 8));

      const spaceBelow = vh - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const measuredHeight = menuRef.current?.offsetHeight ?? 0;
      const minNeeded = Math.max(
        measuredHeight,
        activeSubmenu === 'schedule' ? 336 : activeSubmenu === 'color' ? 188 : 148
      );

      const shouldFlipUp = spaceBelow < minNeeded && spaceAbove > spaceBelow;
      if (shouldFlipUp) {
        setMenuPosition({
          left,
          bottom: Math.max(8, vh - rect.top + 6),
          maxHeight: Math.max(150, spaceAbove - 4),
        });
      } else {
        setMenuPosition({
          left,
          top: Math.max(8, rect.bottom + 6),
          maxHeight: Math.max(150, spaceBelow - 4),
        });
      }
    };

    updatePosition();
    const rafId = window.requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isMenuOpen, activeSubmenu]);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoldTimer();
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('[data-attention-action]')) return;

    startPosRef.current = { x: e.clientX, y: e.clientY };
    suppressNextClickRef.current = false;
    clearHoldTimer();

    holdTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(12);
        }
      } catch {
        /* ignore vibration errors */
      }
      onLongPress(item.id);
    }, 380);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!startPosRef.current || holdTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - startPosRef.current.x);
    const dy = Math.abs(e.clientY - startPosRef.current.y);
    if (dx > 8 || dy > 8) {
      clearHoldTimer();
    }
  };

  const handlePointerEnd = () => {
    clearHoldTimer();
    startPosRef.current = null;
  };

  const handleCardActivate = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (isLifted || isMenuOpen) {
      onLongPress('');
      onToggleMenu('');
      return;
    }
    onOpen(item.to);
  };

  const handleQuickHoursSchedule = (hours: number, label: string) => {
    const target = new Date(Date.now() + hours * 3600 * 1000);
    onScheduleReminder(item, target, label);
    onToggleMenu('');
  };

  const handleCustomHoursSubmit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const parsedHours = Number(customHours);
    if (!Number.isFinite(parsedHours) || parsedHours <= 0) return;
    const target = new Date(Date.now() + parsedHours * 3600 * 1000);
    const label = parsedHours === 1 ? 'In 1 hour' : `In ${parsedHours} hours`;
    onScheduleReminder(item, target, label);
    onToggleMenu('');
  };

  const handleCustomDateTimeSubmit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!customDate) return;
    const target = new Date(`${customDate}T${customTime || '09:00'}:00`);
    if (Number.isNaN(target.getTime())) return;
    const formattedDate = target.toLocaleDateString([], { month: 'short', day: 'numeric' });
    const formattedTime = target.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    onScheduleReminder(item, target, `${formattedDate}, ${formattedTime}`);
    onToggleMenu('');
  };

  const activeSurface = isHovered || isLifted || isMenuOpen;
  const palette = resolveCardPalette(tone);
  const hasDestination = Boolean(item.to);

  const displayedDateLines: AttentionDateLine[] = scheduledLabel
    ? [{ text: `Reminder · ${scheduledLabel}`, tone: 'urgent' }, ...item.dateMetaLines]
    : item.dateMetaLines;

  const menuPortalContent =
    isMenuOpen && menuPosition && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            data-attention-action
            role="menu"
            aria-label={`Actions for ${item.title}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: `${menuPosition.left}px`,
              ...(menuPosition.top !== undefined ? { top: `${menuPosition.top}px` } : {}),
              ...(menuPosition.bottom !== undefined ? { bottom: `${menuPosition.bottom}px` } : {}),
              maxHeight: `${menuPosition.maxHeight}px`,
              width: 'min(264px, calc(100vw - 16px))',
            }}
            className="z-50 overflow-y-auto rounded-xl bg-card-white border border-card-border shadow-[0_14px_32px_rgba(23,59,53,0.14)] py-1.5 text-xs text-charcoal"
          >
            {/* Option 1: Change color */}
            <div>
              <button
                type="button"
                role="menuitem"
                onClick={() => setActiveSubmenu((prev) => (prev === 'color' ? null : 'color'))}
                className="w-full px-3 py-2 text-left text-charcoal hover:bg-cream-fill/55 flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Palette className="w-3.5 h-3.5 text-slate" aria-hidden="true" />
                  <span>Change color</span>
                </span>
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: palette.accent }}
                  className="w-3 h-3 rounded-full"
                />
              </button>

              {activeSubmenu === 'color' && (
                <div className="px-2.5 pb-2.5 pt-1 border-b border-card-border/70">
                  <CardColorPalettePicker
                    currentTone={tone}
                    onSelect={(paletteId) => {
                      onChangeColor(item.id, paletteId);
                      onToggleMenu('');
                    }}
                  />
                </div>
              )}
            </div>

            {/* Option 2: Schedule */}
            <div>
              <button
                type="button"
                role="menuitem"
                onClick={() => setActiveSubmenu((prev) => (prev === 'schedule' ? null : 'schedule'))}
                className="w-full px-3 py-2 text-left text-charcoal hover:bg-cream-fill/55 flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Clock className="w-3.5 h-3.5 text-slate" aria-hidden="true" />
                  <span>Schedule</span>
                </span>
                {scheduledLabel && (
                  <span className="text-[11px] text-primary font-semibold truncate max-w-[96px]">
                    {scheduledLabel}
                  </span>
                )}
              </button>

              {activeSubmenu === 'schedule' && (
                <div className="px-3 pb-2.5 pt-1.5 space-y-2 border-y border-card-border/70 bg-cream">
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { hours: 6, label: 'In 6 hours' },
                      { hours: 12, label: 'In 12 hours' },
                      { hours: 24, label: 'In 24 hours' },
                      { hours: 72, label: 'In 3 days' },
                    ].map((preset) => (
                      <button
                        key={preset.hours}
                        type="button"
                        onClick={() => handleQuickHoursSchedule(preset.hours, preset.label)}
                        className="px-2 py-1.5 rounded-lg bg-card-white border border-card-border hover:bg-cream-fill/60 text-charcoal font-medium text-[11px] text-left transition-colors cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleCustomHoursSubmit} className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate whitespace-nowrap">In</span>
                    <input
                      type="number"
                      min="1"
                      max="720"
                      value={customHours}
                      onChange={(e) => setCustomHours(e.target.value)}
                      aria-label="Hours from now"
                      className="w-14 rounded-md bg-card-white border border-card-border px-2 py-1 text-xs text-charcoal focus:outline-none focus:border-primary"
                    />
                    <span className="text-[11px] text-slate">hours</span>
                    <button
                      type="submit"
                      className="ml-auto px-2.5 py-1 rounded-md bg-primary hover:bg-primary-hover text-white text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      Set
                    </button>
                  </form>

                  <form onSubmit={handleCustomDateTimeSubmit} className="space-y-1.5 pt-1 border-t border-card-border/70">
                    <p className="text-[11px] text-slate">Any other date &amp; time</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="date"
                        value={customDate}
                        onChange={(e) => setCustomDate(e.target.value)}
                        aria-label="Reminder date"
                        className="rounded-md bg-card-white border border-card-border px-2 py-1 text-[11px] text-charcoal focus:outline-none focus:border-primary"
                      />
                      <input
                        type="time"
                        value={customTime}
                        onChange={(e) => setCustomTime(e.target.value)}
                        aria-label="Reminder time"
                        className="rounded-md bg-card-white border border-card-border px-2 py-1 text-[11px] text-charcoal focus:outline-none focus:border-primary"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full py-1.5 rounded-lg bg-cream-fill hover:bg-soft-green text-charcoal text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      Schedule reminder
                    </button>
                  </form>
                </div>
              )}
            </div>

            <div className="my-1 h-px bg-gradient-to-r from-charcoal/12 via-charcoal/5 to-transparent" />

            {/* Option 3: Archive */}
            <button
              type="button"
              role="menuitem"
              onClick={() => onArchive(item)}
              className="w-full px-3 py-2 text-left text-charcoal hover:bg-cream-fill/55 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5 text-slate" aria-hidden="true" />
              <span>Archive</span>
            </button>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      data-attention-card
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      style={{
        backgroundColor: activeSurface ? palette.hover : palette.surface,
        borderColor: palette.border,
      }}
      className={`group relative rounded-2xl border shadow-[0_2px_10px_rgba(34,26,18,0.04)] transition-[transform,background-color,box-shadow] duration-[160ms] ease-in-out motion-reduce:transition-none ${
        hasDestination
          ? '[@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:motion-reduce:hover:translate-y-0 hover:shadow-[0_8px_20px_rgba(34,26,18,0.075)] has-[[data-card-main]:active]:scale-[0.99] motion-reduce:has-[[data-card-main]:active]:scale-100'
          : ''
      }`}
    >
      {/* Full-card accessible hit target only when the card has a destination (never nested links) */}
      {hasDestination && (
        <button
          type="button"
          data-card-main
          onClick={() => {
            if (suppressNextClickRef.current) {
              suppressNextClickRef.current = false;
              return;
            }
            if (isLifted || isMenuOpen) {
              onLongPress('');
              onToggleMenu('');
              return;
            }
            if (item.to) onOpen(item.to);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            onLongPress(item.id);
          }}
          aria-label={`Open ${item.title}`}
          style={{ '--card-accent': palette.accent } as CSSProperties}
          className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:var(--card-accent)] cursor-pointer"
        />
      )}

      {/* Visual card content layer */}
      <div className="relative z-10 pointer-events-none p-4 flex flex-col justify-between gap-3 h-full select-none">
        <div className="space-y-2">
          {/* Top: reason label + clearly labeled date(s), clear of the top-right ⋯ control */}
          <div className="pr-9 space-y-1.5">
            <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
              <span
                style={{
                  backgroundColor: activeSurface ? palette.surface : palette.hover,
                  borderColor: palette.border,
                  color: palette.accent,
                }}
                className="w-6 h-6 rounded-lg border flex items-center justify-center flex-shrink-0 transition-colors duration-[200ms]"
              >
                {item.hasConfirmedDeadline ? (
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                ) : item.iconKind === 'doc' ? (
                  <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </span>

              <span style={{ color: palette.accent }} className="text-[11px] font-semibold">
                {item.reasonLabel}
              </span>

              {item.badgeLabel && (
                <>
                  <span aria-hidden="true" className="text-[#4F5751]/60 text-[11px]">
                    ·
                  </span>
                  <span className="inline-flex items-center rounded border border-[#252C27]/15 bg-[#FCFDF9]/85 px-1.5 py-0.5 text-[10px] font-medium text-[#252C27]">
                    {item.badgeLabel}
                  </span>
                </>
              )}
            </div>

            {displayedDateLines.length > 0 && (
              <div className="space-y-0.5 tabular-nums">
                {displayedDateLines.map((line, index) => (
                  <p
                    key={`${item.id}-date-${index}`}
                    style={{
                      color:
                        line.tone === 'urgent'
                          ? CARD_TEXT_TOKENS.title
                          : CARD_TEXT_TOKENS.secondary,
                    }}
                    className={`text-[11px] leading-snug break-words ${
                      line.tone === 'urgent' ? 'font-semibold' : 'font-medium'
                    }`}
                  >
                    {line.text}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Middle: wrapping title (thin underline on all wrapped lines when linked; plain otherwise) + optional context */}
          <div className="min-w-0">
            <h3
              style={{ color: CARD_TEXT_TOKENS.title }}
              className="font-editorial font-semibold text-[15px] sm:text-[16px] leading-snug break-words"
            >
              <span
                className={
                  hasDestination
                    ? 'underline decoration-[1px] underline-offset-[3px] decoration-[#252C27]/45 group-hover:decoration-[#252C27] group-focus-within:decoration-[#252C27] transition-[text-decoration-color] duration-150'
                    : ''
                }
              >
                {item.title}
              </span>
            </h3>
            {item.contextLine && (
              <p
                style={{ color: CARD_TEXT_TOKENS.secondary }}
                className="text-xs leading-snug mt-0.5 line-clamp-1"
              >
                {item.contextLine}
              </p>
            )}
          </div>
        </div>

        {/* Bottom: short leading next action inside a soft tinted Next: strip, wrapping cleanly */}
        <div className="pt-0.5">
          <div className="w-full rounded-xl bg-[#FCFDF9]/78 group-hover:bg-[#FCFDF9]/94 border border-[#252C27]/12 px-3 py-2 flex items-center justify-between gap-2.5 transition-colors">
            <div className="min-w-0 flex-1 text-xs leading-snug break-words">
              <span style={{ color: palette.accent }} className="font-semibold mr-1">
                Next:
              </span>
              <span style={{ color: CARD_TEXT_TOKENS.title }}>{item.nextAction}</span>
            </div>
            <ArrowRight
              style={{ color: palette.accent }}
              className="w-3.5 h-3.5 flex-shrink-0 transition-transform duration-[160ms] ease-out group-hover:translate-x-0.5 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Top-right ⋯ options button: always reachable on narrow & desktop viewports */}
      <div data-attention-action className="absolute top-3 right-3 z-20">
        <button
          ref={menuTriggerRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMenu(item.id);
          }}
          aria-label={`Options for ${item.title}`}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          title="Options"
          style={
            {
              '--card-accent': palette.accent,
              backgroundColor: isMenuOpen ? palette.hover : '#FCFDF9E6',
              borderColor: palette.border,
              color: CARD_TEXT_TOKENS.title,
            } as CSSProperties
          }
          className="w-8 h-8 sm:w-7 sm:h-7 rounded-full border flex items-center justify-center transition-colors duration-[180ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:var(--card-accent)] cursor-pointer"
        >
          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {menuPortalContent}
    </div>
  );
}

interface UnderlineSegment {
  left: number;
  top: number;
  width: number;
}

function AnimatedHandUnderlineHeading({ text }: { text: string }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [segments, setSegments] = useState<UnderlineSegment[]>([]);

  useLayoutEffect(() => {
    const headingEl = headingRef.current;
    const textEl = textRef.current;
    if (!headingEl || !textEl) return;

    let cancelled = false;
    let rafId = 0;

    const measure = () => {
      if (cancelled) return;
      const hRect = headingEl.getBoundingClientRect();
      const rawRects = (Array.from(textEl.getClientRects()) as DOMRect[]).filter(
        (rect) => rect.width > 2 && rect.height > 2
      );

      if (rawRects.length === 0) {
        setSegments((prev) => (prev.length === 0 ? prev : []));
        return;
      }

      const mergedLines: Array<{ left: number; right: number; top: number; bottom: number }> = [];
      for (const rect of rawRects) {
        const last = mergedLines[mergedLines.length - 1];
        if (last && Math.abs(rect.top - last.top) < 8) {
          last.left = Math.min(last.left, rect.left);
          last.right = Math.max(last.right, rect.right);
          last.bottom = Math.max(last.bottom, rect.bottom);
        } else {
          mergedLines.push({
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
          });
        }
      }

      const nextSegments = mergedLines.map((line) => ({
        left: Math.max(0, Math.round(line.left - hRect.left)),
        top: Math.max(0, Math.round(line.bottom - hRect.top) - 3),
        width: Math.max(24, Math.round(line.right - line.left)),
      }));

      setSegments((prev) => {
        if (
          prev.length === nextSegments.length &&
          prev.every(
            (s, i) =>
              s.left === nextSegments[i].left &&
              s.top === nextSegments[i].top &&
              s.width === nextSegments[i].width
          )
        ) {
          return prev;
        }
        return nextSegments;
      });
    };

    const scheduleMeasure = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    measure();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => scheduleMeasure()) : null;
    resizeObserver?.observe(headingEl);
    window.addEventListener('resize', scheduleMeasure);

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) scheduleMeasure();
      });
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [text]);

  return (
    <h1
      ref={headingRef}
      className="relative block w-fit max-w-full pb-2 font-editorial italic font-medium text-[26px] sm:text-[32px] lg:text-[36px] leading-[1.2] tracking-[-0.015em] text-charcoal"
    >
      <span ref={textRef} className="inline">
        {text}
      </span>
      {segments.map((seg, idx) => {
        const w = seg.width;
        const midX = Math.round(w * 0.48);
        const startY = idx % 2 === 0 ? 5.6 : 5.0;
        const ctrlY = idx % 2 === 0 ? 1.6 : 2.1;
        const endY = idx % 2 === 0 ? 4.4 : 4.9;
        return (
          <svg
            key={`${text}-${idx}`}
            aria-hidden="true"
            width={w}
            height={8}
            viewBox={`0 0 ${w} 8`}
            preserveAspectRatio="none"
            style={{
              left: `${seg.left}px`,
              top: `${seg.top}px`,
              width: `${w}px`,
              height: '8px',
            }}
            className="pointer-events-none absolute text-warm-accent/90 overflow-visible"
            fill="none"
          >
            <path
              pathLength={1}
              d={`M 1 ${startY} Q ${midX} ${ctrlY}, ${w - 1} ${endY}`}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="animate-draw-underline"
              style={{
                animationDelay: `${160 + idx * 320}ms`,
              }}
            />
          </svg>
        );
      })}
    </h1>
  );
}

export default function AMAPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { profile, loading: onboardingLoading, saveProfile } = useOnboarding();
  const { opportunities } = useOpportunities();
  const { addReminder, reminders, toggleReminderStatus, workflows } = useMemory();
  const { monitors } = useMonitoring();

  const [query, setQuery] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sessions, setSessions] = useState<ApplicationSession[]>([]);
  const [homeSectionFilter, setHomeSectionFilter] = useState<'goals' | 'attention' | 'found' | 'all'>('all');
  const [goalViewMode, setGoalViewMode] = useState<'grid' | 'list'>('grid');
  const [archivedGoals, setArchivedGoals] = useState<ArchivedGoalEntry[]>(() =>
    getArchivedGoals(user?.id)
  );
  const [goalCustomizations, setGoalCustomizations] = useState<
    Record<string, GoalCustomization>
  >(() => getGoalCustomizations(user?.id));
  const [archivedAttention, setArchivedAttention] = useState<ArchivedAttentionEntry[]>(() =>
    getArchivedAttentionItems(user?.id)
  );
  const [attentionColors, setAttentionColors] = useState<Record<string, GoalTone>>(() =>
    getAttentionColors(user?.id)
  );
  const [scheduledAttentionNotes, setScheduledAttentionNotes] = useState<Record<string, string>>(
    {}
  );
  const [liftedCardId, setLiftedCardId] = useState<string | null>(null);
  const [openMenuCardId, setOpenMenuCardId] = useState<string | null>(null);
  const [liftedAttentionId, setLiftedAttentionId] = useState<string | null>(null);
  const [openAttentionMenuId, setOpenAttentionMenuId] = useState<string | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`clnch_read_notifications_${user?.id || 'anon'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [goalRevision, setGoalRevision] = useState(0);
  const [inspectedGoalId, setInspectedGoalId] = useState<string | null>(null);
  const [isAddingGoal, setIsAddingGoal] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalSubtitle, setNewGoalSubtitle] = useState('');
  const [newGoalPace, setNewGoalPace] = useState<'' | 'This week' | 'This month'>('');
  const [newGoalIcon, setNewGoalIcon] = useState<GoalIconKind>('target');
  const [newGoalTone, setNewGoalTone] = useState<GoalTone>('orange');
  const [headerPhrase] = useState(() => pickRandomPhrase(HEADER_PHRASES));
  const [captureCallout] = useState(() => pickRandomPhrase(CAPTURE_CALLOUT_PHRASES));
  const [trackedMap, setTrackedMap] = useState<Record<string, TrackedOpportunityEntry>>(() =>
    getTrackedMap(user?.id)
  );
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`clnch_read_notifications_${user?.id || 'anon'}`);
      setReadNotificationIds(raw ? JSON.parse(raw) : []);
    } catch {
      setReadNotificationIds([]);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (notificationsRef.current && target && !notificationsRef.current.contains(target)) {
        setNotificationsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [notificationsOpen]);

  useEffect(() => {
    setArchivedGoals(getArchivedGoals(user?.id));
    setGoalCustomizations(getGoalCustomizations(user?.id));
    setArchivedAttention(getArchivedAttentionItems(user?.id));
    setAttentionColors(getAttentionColors(user?.id));
    setTrackedMap(getTrackedMap(user?.id));
    const handleArchiveSync = () => {
      setArchivedGoals(getArchivedGoals(user?.id));
      setGoalRevision((v) => v + 1);
    };
    const handleCustomizeSync = () => {
      setGoalCustomizations(getGoalCustomizations(user?.id));
      setGoalRevision((v) => v + 1);
    };
    const handleExplicitGoalSync = () => setGoalRevision((v) => v + 1);
    const handleAttentionArchiveSync = () =>
      setArchivedAttention(getArchivedAttentionItems(user?.id));
    const handleAttentionColorSync = () => setAttentionColors(getAttentionColors(user?.id));
    const handleTrackingSync = () => setTrackedMap(getTrackedMap(user?.id));
    window.addEventListener(GOALS_ARCHIVE_EVENT, handleArchiveSync);
    window.addEventListener(GOALS_CUSTOMIZE_EVENT, handleCustomizeSync);
    window.addEventListener(GOALS_UPDATED_EVENT, handleExplicitGoalSync);
    window.addEventListener(GOAL_LINKS_UPDATED_EVENT, handleExplicitGoalSync);
    window.addEventListener(ATTENTION_ARCHIVE_EVENT, handleAttentionArchiveSync);
    window.addEventListener(ATTENTION_COLOR_EVENT, handleAttentionColorSync);
    window.addEventListener(TRACKING_UPDATED_EVENT, handleTrackingSync);
    return () => {
      window.removeEventListener(GOALS_ARCHIVE_EVENT, handleArchiveSync);
      window.removeEventListener(GOALS_CUSTOMIZE_EVENT, handleCustomizeSync);
      window.removeEventListener(GOALS_UPDATED_EVENT, handleExplicitGoalSync);
      window.removeEventListener(GOAL_LINKS_UPDATED_EVENT, handleExplicitGoalSync);
      window.removeEventListener(ATTENTION_ARCHIVE_EVENT, handleAttentionArchiveSync);
      window.removeEventListener(ATTENTION_COLOR_EVENT, handleAttentionColorSync);
      window.removeEventListener(TRACKING_UPDATED_EVENT, handleTrackingSync);
    };
  }, [user?.id]);

  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  useEffect(() => {
    if (!liftedCardId && !openMenuCardId && !liftedAttentionId && !openAttentionMenuId) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-goal-card]')) {
        setLiftedCardId(null);
        setOpenMenuCardId(null);
      }
      if (!target?.closest('[data-attention-card]') && !target?.closest('[data-attention-action]')) {
        setLiftedAttentionId(null);
        setOpenAttentionMenuId(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLiftedCardId(null);
        setOpenMenuCardId(null);
        setLiftedAttentionId(null);
        setOpenAttentionMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [liftedCardId, openMenuCardId, liftedAttentionId, openAttentionMenuId]);

  useEffect(() => {
    let isMounted = true;
    async function loadSessions() {
      try {
        const { data } = await supabase
          .from('application_sessions')
          .select('*')
          .eq('status', 'active')
          .order('last_active_at', { ascending: false })
          .limit(12);

        if (isMounted && Array.isArray(data)) {
          setSessions(data as ApplicationSession[]);
        }
      } catch (err) {
        console.warn('Failed to load sessions for Home:', err);
      }
    }

    loadSessions();
    return () => {
      isMounted = false;
    };
  }, []);

  const activeOpportunities = useMemo(
    () => opportunities.filter((o) => !o.archived && o.status !== 'archived'),
    [opportunities]
  );

  const activeStoredGoals = useMemo(() => {
    void goalRevision;
    void goalCustomizations;
    void archivedGoals;
    return getActiveStoredGoals(user?.id, profile);
  }, [user?.id, profile, goalRevision, goalCustomizations, archivedGoals]);

  const rawGoalCards = useMemo((): GoalCardItem[] => {
    const buildConnectedItems = (
      matchedOpps: Opportunity[],
      matchedSessions: ApplicationSession[]
    ): GoalConnectedItem[] => {
      const items: GoalConnectedItem[] = [];
      const seenTitles = new Set<string>();

      for (const opp of matchedOpps) {
        const key = opp.title.trim().toLowerCase();
        if (!key || seenTitles.has(key)) continue;
        seenTitles.add(key);
        items.push({
          id: `opp-${opp.id}`,
          itemType: 'opportunity',
          itemId: opp.id,
          label: opp.title,
          meta: opp.org || undefined,
          kind: opp.status === 'in_progress' ? 'doc' : 'bookmark',
          to: `/found?q=${encodeURIComponent(opp.title)}`,
        });
      }

      for (const sess of matchedSessions) {
        const label = (sess.opportunity_title || 'Saved thread').trim();
        const key = label.toLowerCase();
        if (!key || seenTitles.has(key)) continue;
        seenTitles.add(key);
        items.push({
          id: `sess-${sess.id}`,
          itemType: 'session',
          itemId: sess.id,
          label,
          meta: sess.opportunity_org || undefined,
          kind: 'web',
          to: `/chat/${sess.id}`,
        });
      }

      return items;
    };

    const buildGoalCallout = (
      goalTitle: string,
      matchedOpps: Opportunity[],
      matchedSessions: ApplicationSession[],
      fallbackTo: string
    ): GoalCardItem['callout'] => {
      const deadlineOpp = matchedOpps.find((o) => Boolean(o.deadline));
      if (deadlineOpp && deadlineOpp.deadline) {
        const shortDue = formatShortDate(deadlineOpp.deadline);
        return {
          kind: 'attention',
          title: 'Needs your attention',
          subtitle: `${deadlineOpp.title}${shortDue ? ` · Due ${shortDue}` : ''}.`,
          to: `/found?q=${encodeURIComponent(deadlineOpp.title)}`,
        };
      }
      const inProgressOpp = matchedOpps.find((o) => o.status === 'in_progress');
      if (inProgressOpp) {
        return {
          kind: 'attention',
          title: 'Needs your attention',
          subtitle: `${inProgressOpp.title} draft is in progress.`,
          to: `/found?q=${encodeURIComponent(inProgressOpp.title)}`,
        };
      }
      if (matchedSessions.length > 0) {
        const latestSess = matchedSessions[0];
        return {
          kind: 'next',
          title: 'Next step',
          subtitle: `Review "${latestSess.opportunity_title}" in your latest thread.`,
          to: `/chat/${latestSess.id}`,
        };
      }
      if (matchedOpps.length > 0) {
        return {
          kind: 'next',
          title: 'Next step',
          subtitle: `Review ${matchedOpps[0].title} and plan your next step.`,
          to: `/found?q=${encodeURIComponent(matchedOpps[0].title)}`,
        };
      }
      return {
        kind: 'next',
        title: 'Next step',
        subtitle: `Explore ${goalTitle.toLowerCase()} opportunities in Discover.`,
        to: fallbackTo,
      };
    };

    // Only render explicit user-created / onboarding-declared goals.
    // Goal identity (title, subtitle, tone, icon, domain, route) stays completely stable
    // when opportunities or links are captured.
    return activeStoredGoals.map((goal) => {
      const { matchedOpportunities, matchedSessions } = resolveConnectedItemsForGoal({
        userId: user?.id,
        goal,
        allGoals: activeStoredGoals,
        opportunities: activeOpportunities,
        sessions,
      });

      const connected = buildConnectedItems(matchedOpportunities, matchedSessions);
      const hasInProgress = matchedOpportunities.some((o) => o.status === 'in_progress');
      const statusLabel: GoalCardItem['statusLabel'] = hasInProgress
        ? 'In progress'
        : connected.length > 0
        ? 'Active'
        : 'Exploring';

      const stableRoute = '/discover';
      const stableSubtitle =
        goal.subtitle || getDomainDefaults(goal.domain).suggestedGoalSubtitle;

      return {
        id: goal.id,
        title: goal.title,
        subtitle: stableSubtitle,
        domain: goal.domain,
        statusLabel,
        statusTone: statusLabel === 'Exploring' ? 'peach' : 'sage',
        connectedCount: connected.length > 0 ? connected.length : undefined,
        threadsCount: matchedSessions.length > 0 ? matchedSessions.length : undefined,
        connectedItems: connected.length > 0 ? connected.slice(0, 3) : undefined,
        allConnectedItems: connected,
        callout: buildGoalCallout(goal.title, matchedOpportunities, matchedSessions, stableRoute),
        actionLabel: 'Open goal',
        to: stableRoute,
        tone: goal.tone,
        iconKind: goal.iconKind,
      };
    });
  }, [activeStoredGoals, user?.id, activeOpportunities, sessions]);

  const goalCards = rawGoalCards;

  const handleCustomizeGoal = (goalId: string, patch: GoalCustomization) => {
    updateStoredGoal(user?.id, goalId, patch);
    setGoalCustomizations(getGoalCustomizations(user?.id));
    setGoalRevision((v) => v + 1);
  };

  const handleArchiveGoal = (card: GoalCardItem) => {
    const updated = archiveStoredGoal(user?.id, {
      id: card.id,
      title: card.title,
      subtitle: card.subtitle,
    });
    setArchivedGoals(updated);
    setLiftedCardId((prev) => (prev === card.id ? null : prev));
    setOpenMenuCardId((prev) => (prev === card.id ? null : prev));
    setInspectedGoalId((prev) => (prev === card.id ? null : prev));
    setGoalRevision((v) => v + 1);
  };

  const suggestedFocusOptions = useMemo(
    () => getSuggestedFocusOptions(newGoalTitle),
    [newGoalTitle]
  );

  const handleSelectGoalPreset = (preset: GoalPresetOption) => {
    setNewGoalTitle(preset.title);
    setNewGoalIcon(preset.iconKind);
    setNewGoalTone(preset.tone);
    setNewGoalSubtitle((prev) => (prev.trim() ? prev : preset.focusOptions[0] || ''));
  };

  const handleGoalTitleInput = (value: string) => {
    setNewGoalTitle(value);
    if (value.trim()) {
      const domain = inferGoalDomain(value);
      setNewGoalIcon(inferGoalIconForDomain(domain, value));
      setNewGoalTone(inferGoalToneForDomain(domain, value));
    }
  };

  const handleAddGoalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const title = newGoalTitle.trim();
    if (!title) return;

    const rawFocus = newGoalSubtitle.trim();
    const combinedSubtitle = rawFocus
      ? newGoalPace && !rawFocus.toLowerCase().includes(newGoalPace.toLowerCase())
        ? `${rawFocus} · ${newGoalPace}`
        : rawFocus
      : newGoalPace
      ? `Focus · ${newGoalPace}`
      : getDomainDefaults(inferGoalDomain(title)).suggestedGoalSubtitle;

    createStoredGoal(user?.id, {
      title,
      subtitle: combinedSubtitle,
      iconKind: newGoalIcon,
      tone: newGoalTone,
      source: 'user',
    });

    const nextActiveTitles = Array.from(
      new Set([...activeStoredGoals.map((g) => g.title), title])
    )
      .slice(0, 8)
      .join('\n');

    await saveProfile({
      profile: {
        ...profile,
        goals: nextActiveTitles,
      },
    });

    setGoalRevision((v) => v + 1);
    setNewGoalTitle('');
    setNewGoalSubtitle('');
    setNewGoalPace('');
    setNewGoalIcon('target');
    setNewGoalTone('orange');
    setIsAddingGoal(false);
  };

  // Strictly actionable items only: approaching deadlines (including tracked opportunities),
  // blocked/in-progress steps, changed watched pages, and pending reminders/decisions needing input.
  // Ordinary saved threads and links stay out of this section.
  const rawAttentionItems = useMemo(() => {
    const actionable: AttentionItem[] = [];
    const seenOppIds = new Set<string>();

    // 1. Tracked or active opportunities with approaching deadlines (within 14 days)
    const approachingOpps = activeOpportunities
      .filter((opp) => {
        const tracked = trackedMap[opp.id];
        if (tracked?.stage === 'applied') return false;
        if (['applied', 'rejected', 'awarded', 'filed', 'archived'].includes(opp.status)) return false;
        return isApproachingDeadline(opp, 14);
      })
      .sort((a, b) => (getDeadlineDiffDays(a.deadline) ?? 99) - (getDeadlineDiffDays(b.deadline) ?? 99));

    for (const opp of approachingOpps) {
      seenOppIds.add(opp.id);
      const tracked = trackedMap[opp.id];
      const nextStep = resolveOpportunityNextStep(opp, tracked, sessions);
      const diffDays = getDeadlineDiffDays(opp.deadline);
      const urgencyNote =
        diffDays === 0 ? 'Due today' : diffDays === 1 ? 'Due tomorrow' : null;
      const dateMetaLines: AttentionDateLine[] = opp.deadline
        ? [{ text: `Deadline · ${formatSourceDateTime(opp.deadline)}`, tone: 'urgent' }]
        : [{ text: 'Application deadline: Not confirmed', tone: 'muted' }];

      actionable.push({
        id: `att-opp-${opp.id}`,
        reasonLabel: 'Approaching deadline',
        title: opp.title,
        contextLine: opp.org || opp.location || null,
        nextAction: nextStep
          ? nextStep.label
          : 'Review requirements and submission details',
        dateMetaLines,
        badgeLabel: tracked
          ? `Tracked · ${TRACKING_STAGE_LABELS[tracked.stage]}`
          : urgencyNote,
        hasConfirmedDeadline: Boolean(opp.deadline),
        to: tracked
          ? `/tracking?opp=${encodeURIComponent(opp.id)}`
          : `/found?q=${encodeURIComponent(opp.title)}`,
        iconKind: 'doc',
        tone: 'orange',
      });
    }

    // 2. Monitored pages that detected a change
    for (const opp of activeOpportunities) {
      if (seenOppIds.has(opp.id)) continue;
      if (opp.monitorStatus === 'changed') {
        seenOppIds.add(opp.id);
        const dateMetaLines: AttentionDateLine[] = opp.deadline
          ? [{ text: `Deadline · ${formatSourceDateTime(opp.deadline)}`, tone: 'urgent' }]
          : [{ text: 'Application deadline: Not confirmed', tone: 'muted' }];

        actionable.push({
          id: `att-chg-${opp.id}`,
          reasonLabel: 'Update detected',
          title: opp.title,
          contextLine: opp.org || opp.location || null,
          nextAction: opp.changeSummary || 'Check updated page details',
          dateMetaLines,
          badgeLabel: trackedMap[opp.id]
            ? `Tracked · ${TRACKING_STAGE_LABELS[trackedMap[opp.id].stage]}`
            : null,
          hasConfirmedDeadline: Boolean(opp.deadline),
          to: `/found?q=${encodeURIComponent(opp.title)}`,
          iconKind: 'link',
          tone: 'green',
        });
      }
    }

    // 3. Blocked / in-progress preparation steps
    for (const opp of activeOpportunities) {
      if (seenOppIds.has(opp.id)) continue;
      const tracked = trackedMap[opp.id];
      const isInPrep =
        opp.status === 'in_progress' || (tracked && tracked.stage === 'preparing');
      if (!isInPrep) continue;

      seenOppIds.add(opp.id);
      const nextStep = resolveOpportunityNextStep(opp, tracked, sessions);
      const dateMetaLines: AttentionDateLine[] = opp.deadline
        ? [{ text: `Deadline · ${formatSourceDateTime(opp.deadline)}`, tone: 'urgent' }]
        : [{ text: 'Application deadline: Not confirmed', tone: 'muted' }];

      actionable.push({
        id: `att-prep-${opp.id}`,
        reasonLabel: 'Step in progress',
        title: opp.title,
        contextLine: opp.org || opp.location || null,
        nextAction: nextStep ? nextStep.label : 'Finish remaining preparation steps',
        dateMetaLines,
        badgeLabel: tracked ? `Tracked · ${TRACKING_STAGE_LABELS[tracked.stage]}` : null,
        hasConfirmedDeadline: Boolean(opp.deadline),
        to: tracked
          ? `/tracking?opp=${encodeURIComponent(opp.id)}`
          : `/found?q=${encodeURIComponent(opp.title)}`,
        iconKind: 'doc',
        tone: 'green',
      });
    }

    // 4. Pending reminders / tasks / portal check-ins needing input
    for (const rem of reminders) {
      if (rem.status !== 'pending') continue;
      const diffDays = getDeadlineDiffDays(rem.dueDate);
      const isDueSoonOrNeedsDecision =
        rem.priority === 'high' || diffDays === null || diffDays <= 14;
      if (!isDueSoonOrNeedsDecision) continue;

      const combinedText = `${rem.title} ${rem.linkedTitle || ''} ${rem.description || ''}`;
      const isPortalCheckIn =
        /(portal\s+opening|course\s+portal|watcher|scout|check\b.*portal|audit\b.*portal)/i.test(
          combinedText
        );
      const isOpeningOrIntakeCheck =
        /(portal\s+opening|intake|application\s+link|scout)/i.test(combinedText);

      // Check if an actual saved opportunity record provides a verified external deadline
      const linkedNorm = (rem.linkedTitle || rem.title).toLowerCase().trim();
      const matchedOpp = activeOpportunities.find(
        (opp) =>
          Boolean(opp.deadline) &&
          (opp.title.toLowerCase().trim() === linkedNorm ||
            linkedNorm.includes(opp.title.toLowerCase().trim()))
      );

      const dateMetaLines: AttentionDateLine[] = [];
      if (rem.dueDate) {
        const prefix = isPortalCheckIn
          ? 'Portal check-in'
          : rem.recurring !== 'none'
          ? 'Reminder'
          : 'Task due';
        dateMetaLines.push({
          text: `${prefix} · ${formatSourceDateTime(rem.dueDate, rem.dueTime)}`,
          tone: 'default',
        });
      }

      if (matchedOpp?.deadline) {
        dateMetaLines.push({
          text: `Deadline · ${formatSourceDateTime(matchedOpp.deadline)}`,
          tone: 'urgent',
        });
      } else if (isOpeningOrIntakeCheck) {
        dateMetaLines.push({
          text: 'Application deadline: Not confirmed',
          tone: 'muted',
        });
      }

      const rawNextAction = (rem.description || '').trim();
      let nextAction: string;
      if (/^follow up with academic referees\b/i.test(rawNextAction)) {
        nextAction = 'Follow up with academic referees';
      } else if (
        isPortalCheckIn &&
        /(course|syllabus)\s+portal/i.test(combinedText)
      ) {
        nextAction = 'Check the course portal';
      } else if (isOpeningOrIntakeCheck) {
        nextAction = 'Check if applications are open';
      } else {
        const shortened = rawNextAction
          .replace(/\s+to\s+ensure\b.*$/i, '')
          .replace(/\.$/, '')
          .trim();
        nextAction =
          shortened ||
          (rem.linkedTitle ? `Review ${rem.linkedTitle}` : 'Review details and confirm next step');
      }

      const normalizedTitle = rem.title.trim().toLowerCase();
      const normalizedContext = (rem.linkedTitle || '').trim().toLowerCase();
      const contextLine =
        rem.linkedTitle &&
        !normalizedTitle.includes(normalizedContext) &&
        !normalizedContext.includes(normalizedTitle)
          ? rem.linkedTitle
          : null;

      actionable.push({
        id: `att-rem-${rem.id}`,
        reasonLabel: rem.priority === 'high' ? 'Decision needed' : 'Reminder due',
        title: rem.title,
        contextLine,
        nextAction,
        dateMetaLines,
        badgeLabel: rem.recurring !== 'none' ? `Repeats ${rem.recurring}` : null,
        hasConfirmedDeadline: Boolean(matchedOpp?.deadline),
        to: '/settings?tab=reminders',
        iconKind: isPortalCheckIn ? 'link' : 'doc',
        tone: rem.priority === 'high' ? 'clay' : 'moss',
      });
    }

    return actionable;
  }, [activeOpportunities, trackedMap, sessions, reminders]);

  const { foundRecommendations, discoverSourceAvailable } = useMemo(() => {
    if (!Array.isArray(DEMO_DISCOVER) || DEMO_DISCOVER.length === 0) {
      return {
        foundRecommendations: [] as Array<{
          item: DiscoverItem;
          reason: string;
          dateStatus: ReturnType<typeof computeDateStatus>;
          palette: ReturnType<typeof resolveCardPalette>;
        }>,
        discoverSourceAvailable: false,
      };
    }

    const goalLines = activeStoredGoals.map((g) => g.title);

    const ranked = DEMO_DISCOVER.map((item, idx) => {
      const dateStatus = computeDateStatus(item.date, item.dateType);
      if (dateStatus.isExpired) return null;
      const match = matchDiscoverItemToProfile(item, profile);
      if (match.score <= 0) return null;

      // Tie short match reason directly to the user's goal or profile when supported
      const itemText = `${item.title} ${item.org} ${item.sector || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
      const matchedGoal = goalLines.find((goal) =>
        goal
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4)
          .some((w) => itemText.includes(w))
      );

      let reason: string;
      if (matchedGoal && item.tags && item.tags.length > 0) {
        reason = `Tied to ${matchedGoal} · ${item.tags.slice(0, 2).join(', ')}`;
      } else if (matchedGoal) {
        reason = `Supports your ${matchedGoal} goal`;
      } else if (item.sector && match.reasons[0]) {
        reason = `${match.reasons[0]} · ${item.sector}`;
      } else if (item.tags && item.tags.length > 0 && match.reasons[0]) {
        reason = `${match.reasons[0]} · ${item.tags.slice(0, 2).join(', ')}`;
      } else {
        reason = match.reasons[0] || 'Aligns with your profile';
      }

      // Use existing card theme if provided on the item; otherwise fall back visually to Moss without saving
      const itemTheme = (item as DiscoverItem & { theme?: string; tone?: string }).theme ||
        (item as DiscoverItem & { theme?: string; tone?: string }).tone;

      return {
        item,
        score: match.score,
        reason,
        dateStatus,
        palette: resolveCardPalette(itemTheme),
        idx,
      };
    })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const aDays = a.dateStatus.daysLeft ?? 999;
        const bDays = b.dateStatus.daysLeft ?? 999;
        if (aDays !== bDays) return aDays - bDays;
        return a.idx - b.idx;
      })
      .slice(0, 3);

    return {
      foundRecommendations: ranked.map(({ item, reason, dateStatus, palette }) => ({
        item,
        reason,
        dateStatus,
        palette,
      })),
      discoverSourceAvailable: true,
    };
  }, [profile]);

  const attentionItems = useMemo(() => {
    const archivedIds = new Set(archivedAttention.map((item) => item.id));
    return rawAttentionItems.filter((item) => !archivedIds.has(item.id)).slice(0, 6);
  }, [rawAttentionItems, archivedAttention]);

  const handleArchiveAttention = (item: AttentionItem) => {
    const updated = archiveAttentionEntry(user?.id, {
      id: item.id,
      title: item.title,
      subtitle: item.nextAction,
    });
    setArchivedAttention(updated);
    setLiftedAttentionId((prev) => (prev === item.id ? null : prev));
    setOpenAttentionMenuId((prev) => (prev === item.id ? null : prev));
  };

  const handleChangeAttentionColor = (itemId: string, tone: GoalTone) => {
    const updated = saveAttentionColor(user?.id, itemId, tone);
    setAttentionColors(updated);
  };

  const handleScheduleAttentionReminder = (
    item: AttentionItem,
    targetDate: Date,
    labelText: string
  ) => {
    const dueDate = targetDate.toISOString().split('T')[0];
    const dueTime = targetDate.toTimeString().slice(0, 5);
    addReminder({
      title: `Follow up: ${item.title}`,
      description: item.nextAction,
      dueDate,
      dueTime,
      recurring: 'none',
      status: 'pending',
      priority: 'medium',
      channel: 'in_app',
      linkedTitle: item.title,
    });
    setScheduledAttentionNotes((prev) => ({
      ...prev,
      [item.id]: labelText,
    }));
  };

  const handleSearchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const rawQuery = query.trim();
    if (!rawQuery || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const title = deriveInquiryTitle(rawQuery);
      const session = await createConversationSession({
        title,
        org: 'Inquiry',
        inquiryQuery: rawQuery,
        stage: 'inquiry',
        initialMessage: rawQuery,
      });
      await appendSessionMessage(session.id, 'user', rawQuery);
      navigate(`/chat/${session.id}`);
    } catch (err) {
      console.error('Failed to start inquiry from Home:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const persistReadNotifications = (nextIds: string[]) => {
    setReadNotificationIds(nextIds);
    try {
      localStorage.setItem(
        `clnch_read_notifications_${user?.id || 'anon'}`,
        JSON.stringify(nextIds)
      );
    } catch {
      /* ignore storage quota issues */
    }
  };

  const notificationItems = useMemo<NotificationEntry[]>(() => {
    const list: NotificationEntry[] = [];

    for (const rem of reminders) {
      if (rem.status !== 'pending') continue;
      const duePart = rem.dueDate ? formatSourceDateTime(rem.dueDate, rem.dueTime) : 'Scheduled';
      list.push({
        id: `notif-rem-${rem.id}`,
        title: rem.title,
        meta: rem.linkedTitle ? `${rem.linkedTitle} · ${duePart}` : `Reminder · ${duePart}`,
        kind: 'reminder',
        urgent: rem.priority === 'high',
        to: '/settings?tab=reminders',
        reminderId: rem.id,
      });
    }

    for (const item of rawAttentionItems) {
      if (!item.id.startsWith('att-opp-') && !item.id.startsWith('att-chg-')) continue;
      list.push({
        id: `notif-${item.id}`,
        title: item.nextAction ? `${item.title} — ${item.nextAction}` : item.title,
        meta: [item.reasonLabel, item.dateMetaLines[0]?.text].filter(Boolean).join(' · '),
        kind: item.id.startsWith('att-chg-') ? 'update' : 'deadline',
        urgent: item.id.startsWith('att-opp-'),
        to: item.to,
      });
    }

    for (const mon of monitors) {
      if (mon.status !== 'changed') continue;
      const alreadyListed = list.some(
        (n) => n.kind === 'update' && n.title.toLowerCase().includes(mon.name.toLowerCase())
      );
      if (alreadyListed) continue;
      list.push({
        id: `notif-mon-${mon.id}`,
        title: mon.changeSummary ? `${mon.name} — ${mon.changeSummary}` : `${mon.name} updated`,
        meta: `Web monitor · ${mon.lastCheckedAt}`,
        kind: 'update',
        urgent: true,
        to: '/settings?tab=monitoring',
      });
    }

    for (const wf of workflows) {
      if (wf.status !== 'active' || !wf.logs?.length) continue;
      const alertLog = wf.logs.find((l) => l.type === 'alert' || l.type === 'match');
      if (!alertLog) continue;
      list.push({
        id: `notif-wf-${wf.id}-${alertLog.id}`,
        title: `${wf.title}: ${alertLog.message}`,
        meta: `Workflow ${alertLog.type} · ${alertLog.date}`,
        kind: 'workflow',
        urgent: alertLog.type === 'alert',
        to: '/workflows',
      });
    }

    return list;
  }, [reminders, rawAttentionItems, monitors, workflows]);

  const unreadNotificationsCount = useMemo(
    () => notificationItems.filter((item) => !readNotificationIds.includes(item.id)).length,
    [notificationItems, readNotificationIds]
  );

  const handleSelectNotification = (item: NotificationEntry) => {
    if (!readNotificationIds.includes(item.id)) {
      persistReadNotifications([...readNotificationIds, item.id]);
    }
    setNotificationsOpen(false);
    navigate(item.to);
  };

  const handleMarkAllNotificationsRead = () => {
    const allIds = Array.from(
      new Set([...readNotificationIds, ...notificationItems.map((item) => item.id)])
    );
    persistReadNotifications(allIds);
  };

  const canAddGoal = goalCards.length < 8;

  const renderAttentionSection = () => {
    return (
      <section
        aria-labelledby="attention-heading"
        className="relative overflow-hidden rounded-2xl bg-card-white border border-card-border p-4 sm:p-5 shadow-[0_2px_10px_rgba(23,59,53,0.04)] mb-6"
      >
        {/* Small right-side decorative illustration when room */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute top-1 right-3 pointer-events-none select-none"
        >
          <AttentionCornerIllustration />
        </div>

        <div className="relative z-10">
          <div className="flex items-center justify-between gap-3 sm:pr-28 md:pr-32 lg:pr-36">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-warm-accent/14 text-warm-accent flex items-center justify-center flex-shrink-0">
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <h2
                id="attention-heading"
                className="font-editorial font-semibold text-[18px] sm:text-[21px] text-charcoal truncate"
              >
                What needs your attention
              </h2>
              {attentionItems.length > 0 && (
                <span className="inline-flex items-center justify-center rounded-md bg-cream-fill text-charcoal text-xs font-semibold px-2 py-0.5 tabular-nums">
                  {attentionItems.length}
                </span>
              )}
            </div>
          </div>

          {attentionItems.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-3.5 sm:mt-4">
              {attentionItems.map((item) => (
                <AttentionPaperCard
                  key={item.id}
                  item={item}
                  tone={attentionColors[item.id] || item.tone || 'orange'}
                  scheduledLabel={scheduledAttentionNotes[item.id]}
                  isLifted={liftedAttentionId === item.id}
                  isMenuOpen={openAttentionMenuId === item.id}
                  onOpen={(to) => navigate(to)}
                  onArchive={handleArchiveAttention}
                  onChangeColor={handleChangeAttentionColor}
                  onToggleMenu={(id) => {
                    if (!id) {
                      setOpenAttentionMenuId(null);
                      setLiftedAttentionId(null);
                      return;
                    }
                    setLiftedAttentionId(id);
                    setOpenAttentionMenuId((prev) => (prev === id ? null : id));
                  }}
                  onScheduleReminder={handleScheduleAttentionReminder}
                  onLongPress={(id) => {
                    setLiftedAttentionId(id || null);
                    setOpenAttentionMenuId(null);
                  }}
                />
              ))}
            </div>
          ) : rawAttentionItems.length > 0 && archivedAttention.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mt-3.5 sm:mt-4">
              <button
                type="button"
                onClick={() => navigate('/settings?tab=goals')}
                className="group text-left bg-cream-fill/55 hover:bg-cream-fill border border-card-border rounded-xl px-3.5 py-3 transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-card-white border border-card-border text-charcoal flex items-center justify-center flex-shrink-0">
                    <Archive className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-charcoal truncate">
                      All attention items archived
                    </p>
                    <p className="text-xs text-slate truncate mt-0.5">
                      Restore archived items in Settings
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-primary flex-shrink-0" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="mt-3.5 rounded-xl border border-card-border bg-cream/75 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <p className="text-xs sm:text-[13px] text-body leading-relaxed">
                Nothing urgent right now. Approaching deadlines, blocked steps, and tracked priorities will appear here.
              </p>
              <button
                type="button"
                onClick={() => navigate('/discover')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap flex-shrink-0 cursor-pointer"
              >
                <span>Explore Discover</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </section>
    );
  };

  const renderFoundForYouSection = () => {
    const hasMatches = discoverSourceAvailable && foundRecommendations.length > 0;

    return (
      <section
        aria-labelledby="found-for-you-heading"
        className="relative overflow-hidden rounded-2xl bg-card-white border border-card-border p-4 sm:p-5 shadow-[0_2px_10px_rgba(23,59,53,0.04)] mb-6"
      >
        {/* Small right-side decorative illustration at top-right corner of the card */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute top-1 right-3 pointer-events-none select-none"
        >
          <FoundForYouCornerIllustration />
        </div>

        <div className="relative z-10">
          <div className="flex items-start justify-between gap-3 mb-3.5 sm:pr-28 md:pr-32 lg:pr-36">
            <div className="min-w-0">
              <h2
                id="found-for-you-heading"
                className="font-editorial font-semibold text-lg sm:text-[20px] text-charcoal leading-tight"
              >
                Found for you
              </h2>
              <p className="text-[12px] text-body leading-snug mt-0.5">
                Matches CLNCH found based on your goals and profile.
              </p>
            </div>
            {hasMatches && (
              <button
                type="button"
                onClick={() => navigate('/discover')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap flex-shrink-0 cursor-pointer pt-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded"
              >
                <span>Open Discover</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

        {!discoverSourceAvailable ? (
          <div className="rounded-2xl border border-card-border bg-cream-fill/55 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-xs sm:text-[13px] text-body">
              Discover matches are currently unavailable.
            </p>
            <button
              type="button"
              onClick={() => navigate('/discover')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded"
            >
              <span>Open Discover</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : hasMatches ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-stretch">
            {foundRecommendations.map(({ item, reason, dateStatus, palette }) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate('/discover')}
                style={
                  {
                    '--card-surface': palette.surface,
                    '--card-hover': palette.hover,
                    '--card-border': palette.border,
                    '--card-accent': palette.accent,
                  } as CSSProperties
                }
                className="group text-left rounded-2xl border border-[color:var(--card-border)] bg-[color:var(--card-surface)] hover:bg-[color:var(--card-hover)] p-4 shadow-[0_2px_10px_rgba(23,59,53,0.04)] hover:shadow-[0_6px_18px_rgba(23,59,53,0.07)] flex flex-col justify-between gap-3 transition-[transform,background-color,box-shadow] duration-[160ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:var(--card-accent)] cursor-pointer"
              >
                <div className="space-y-1.5 min-w-0">
                  <p
                    style={{ color: palette.accent }}
                    className="text-[11px] font-semibold capitalize leading-snug"
                  >
                    {item.category}
                  </p>
                  <h3
                    style={{ color: CARD_TEXT_TOKENS.title }}
                    className="font-editorial font-semibold text-[15px] leading-snug break-words"
                  >
                    {item.title}
                  </h3>
                  <p
                    style={{ color: CARD_TEXT_TOKENS.secondary }}
                    className="text-xs leading-snug break-words"
                  >
                    {reason}
                  </p>
                </div>

                <div className="pt-2 border-t border-charcoal/10 flex items-center justify-between gap-2 text-xs">
                  <span
                    style={{ color: CARD_TEXT_TOKENS.secondary }}
                    className="text-[11px] truncate tabular-nums"
                  >
                    {dateStatus.label}
                  </span>
                  <span
                    style={{ color: palette.accent }}
                    className="inline-flex items-center gap-1 font-semibold whitespace-nowrap flex-shrink-0"
                  >
                    <span>View match</span>
                    <ArrowRight
                      className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform"
                      aria-hidden="true"
                    />
                  </span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-card-border bg-cream-fill/55 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-xs sm:text-[13px] text-body">
              No matches yet.
            </p>
            <button
              type="button"
              onClick={() => navigate('/discover')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded"
            >
              <span>Open Discover</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
        </div>
      </section>
    );
  };

  return (
    <div className="flex h-full overflow-hidden bg-cream">
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <div className="min-h-full flex flex-col justify-between">
            <div className="w-full max-w-[1440px] px-3.5 sm:px-6 lg:px-7 pt-3 sm:pt-3.5">
              {/* Top Hero: Search + Heading on Left, Books Illustration + Bell on Top-Right */}
              <header
                data-tour="workspace"
                className="relative grid grid-cols-[minmax(0,1fr)_auto] sm:grid-rows-[auto_1fr] gap-x-3 sm:gap-x-6 gap-y-2.5 sm:gap-y-3 items-start mb-1.5 sm:mb-1"
              >
                {/* Search / Ask Input positioned top-left */}
                <form
                  onSubmit={handleSearchSubmit}
                  className="col-start-1 row-start-1 w-full max-w-[440px] min-w-0"
                >
                  <div className="flex items-center gap-2 sm:gap-2.5 bg-card-white border border-card-border rounded-xl px-3 sm:px-3.5 py-2 shadow-2xs focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 transition-all">
                    <Search className="w-4 h-4 text-slate flex-shrink-0" aria-hidden="true" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Find something, or ask from memory..."
                      aria-label="Find something, or ask from memory"
                      className="w-full bg-transparent text-sm text-charcoal placeholder:text-slate focus:outline-none min-w-0"
                    />
                    {query.trim().length > 0 ? (
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors flex-shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {isSubmitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <>
                            <span>Ask</span>
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    ) : (
                      <kbd className="hidden md:inline-flex items-center rounded-md border border-card-border bg-cream-fill/60 px-1.5 py-0.5 text-[10px] font-medium text-body flex-shrink-0 whitespace-nowrap">
                        Ctrl K
                      </kbd>
                    )}
                  </div>
                </form>

                {/* Heading + Subheading pulled cleanly beneath Search */}
                <div className="col-span-2 sm:col-span-1 sm:col-start-1 row-start-2 min-w-0">
                  <AnimatedHandUnderlineHeading text={headerPhrase.heading} />
                  <p className="text-sm text-body mt-0.5">
                    {headerPhrase.subheading}
                  </p>
                </div>

                {/* Books Illustration: anchored top-right on tablet/desktop, sized to stay clear above divider */}
                <div className="col-span-2 sm:col-span-1 sm:col-start-2 row-start-3 sm:row-start-1 sm:row-span-2 justify-self-end flex items-start justify-end gap-2 sm:gap-2.5 sm:pr-12">
                  <img
                    src="/assets/aistudio/clnch_books_hero_e9e0712b.png"
                    alt=""
                    aria-hidden="true"
                    width={1152}
                    height={1024}
                    className="w-32 sm:w-40 md:w-48 lg:w-[216px] xl:w-[228px] h-auto aspect-[9/8] object-contain mix-blend-multiply pointer-events-none select-none"
                  />
                </div>

                {/* Notifications Bell + Dropdown Menu pinned to the top-right corner of the hero */}
                <div
                  ref={notificationsRef}
                  className="col-start-2 row-start-1 justify-self-end relative z-30 flex-shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setNotificationsOpen((prev) => !prev)}
                    aria-label={
                      unreadNotificationsCount > 0
                        ? `Notifications (${unreadNotificationsCount} unread)`
                        : 'Notifications'
                    }
                    title="Notifications"
                    aria-expanded={notificationsOpen}
                    aria-haspopup="menu"
                    className={`relative w-10 h-10 rounded-full border flex items-center justify-center text-charcoal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 cursor-pointer ${
                      notificationsOpen
                        ? 'bg-cream-fill border-sage-accent'
                        : 'bg-card-white border-card-border hover:border-sage-accent hover:bg-cream-fill/60'
                    }`}
                  >
                    <Bell className="w-4 h-4" aria-hidden="true" />
                    {unreadNotificationsCount > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-warm-accent ring-2 ring-card-white"
                      />
                    )}
                  </button>

                  {notificationsOpen && (
                    <NotificationsMenu
                      items={notificationItems}
                      readIds={readNotificationIds}
                      onSelectNotification={handleSelectNotification}
                      onMarkAllRead={handleMarkAllNotificationsRead}
                      onCompleteReminder={(reminderId) => toggleReminderStatus(reminderId)}
                      onManageAll={() => {
                        setNotificationsOpen(false);
                        navigate('/settings?tab=reminders');
                      }}
                    />
                  )}
                </div>
              </header>

              {/* Compact Home section filter row at bottom of welcome area, flush above horizontal divider */}
              <div
                role="tablist"
                aria-label="Filter Home sections"
                className="flex items-center flex-wrap sm:flex-nowrap gap-x-4 sm:gap-x-6 gap-y-1 pt-1"
              >
                {(
                  [
                    {
                      id: 'goals',
                      label: 'Active goals',
                      shortLabel: 'Goals',
                    },
                    {
                      id: 'attention',
                      label: 'What needs your attention',
                      shortLabel: 'Needs attention',
                    },
                    {
                      id: 'found',
                      label: 'Found for you',
                      shortLabel: 'Found for you',
                    },
                    {
                      id: 'all',
                      label: 'All',
                      shortLabel: 'All',
                    },
                  ] as const
                ).map((tab) => {
                  const selected = homeSectionFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setHomeSectionFilter(tab.id)}
                      className={`relative pb-2 text-xs sm:text-[13px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-t cursor-pointer ${
                        selected
                          ? 'font-semibold text-charcoal'
                          : 'font-medium text-body/75 hover:text-charcoal'
                      }`}
                    >
                      <span className="sm:hidden">{tab.shortLabel}</span>
                      <span className="hidden sm:inline">{tab.label}</span>
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 right-0 bottom-0 h-[2px] bg-warm-accent rounded-full"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <HorizontalFadedDivider className="mb-3.5 sm:mb-4" />

              {/* Active Goals */}
              {(homeSectionFilter === 'all' || homeSectionFilter === 'goals') && (
              <section
                data-tour="goals"
                aria-labelledby="active-goals-heading"
                className="mb-5 sm:mb-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
                  <h2
                    id="active-goals-heading"
                    className="font-editorial font-semibold text-xl sm:text-[22px] text-charcoal"
                  >
                    Active goals
                  </h2>

                  <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0">
                    <div
                      role="group"
                      aria-label="Goal layout view"
                      className="inline-flex items-center rounded-xl bg-[#E9EEE8] border border-card-border p-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => setGoalViewMode('grid')}
                        aria-label="Grid view"
                        aria-pressed={goalViewMode === 'grid'}
                        className={`w-8 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                          goalViewMode === 'grid'
                            ? 'bg-card-white text-charcoal shadow-2xs'
                            : 'text-slate hover:text-charcoal'
                        }`}
                      >
                        <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setGoalViewMode('list')}
                        aria-label="List view"
                        aria-pressed={goalViewMode === 'list'}
                        className={`w-8 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                          goalViewMode === 'list'
                            ? 'bg-card-white text-charcoal shadow-2xs'
                            : 'text-slate hover:text-charcoal'
                        }`}
                      >
                        <List className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {canAddGoal && goalCards.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsAddingGoal((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold px-3 sm:px-3.5 py-2 shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>New goal</span>
                      </button>
                    )}
                  </div>
                </div>

                {isAddingGoal && (
                  <form
                    onSubmit={handleAddGoalSubmit}
                    className="mb-4 rounded-2xl bg-card-white border border-card-border p-4 sm:p-5 shadow-[0_3px_12px_rgba(23,59,53,0.05)] space-y-3.5"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {/* Goal Title + Starter Options */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="add-goal-title"
                            className="text-xs font-semibold text-charcoal"
                          >
                            What are you working toward?
                          </label>
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate">
                            {(() => {
                              const previewPalette = resolveCardPalette(newGoalTone);
                              return (
                                <span
                                  style={{
                                    backgroundColor: previewPalette.surface,
                                    borderColor: previewPalette.border,
                                    color: previewPalette.accent,
                                  }}
                                  className="w-4 h-4 rounded border flex items-center justify-center"
                                >
                                  <GoalIcon kind={newGoalIcon} className="w-2.5 h-2.5" />
                                </span>
                              );
                            })()}
                            <span>{newGoalTitle.trim() ? 'Auto-matched' : 'Choose or type'}</span>
                          </span>
                        </div>
                        <input
                          id="add-goal-title"
                          type="text"
                          value={newGoalTitle}
                          onChange={(e) => handleGoalTitleInput(e.target.value)}
                          placeholder="Type any goal, or pick a starting point..."
                          autoFocus
                          className="w-full rounded-lg bg-card-white border border-card-border px-3 py-2 text-xs text-charcoal placeholder:text-slate focus:outline-none focus:border-primary"
                        />
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {GOAL_PRESETS.map((preset) => {
                            const selected =
                              newGoalTitle.trim().toLowerCase() === preset.title.toLowerCase();
                            return (
                              <button
                                key={preset.title}
                                type="button"
                                onClick={() => handleSelectGoalPreset(preset)}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                  selected
                                    ? 'bg-primary text-white border-primary'
                                    : 'bg-cream text-body border-card-border hover:bg-cream-fill/60 hover:text-charcoal'
                                }`}
                              >
                                {preset.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Connected Focus Note + Contextual Focus Suggestions */}
                      <div className="space-y-2">
                        <label
                          htmlFor="add-goal-focus"
                          className="block text-xs font-semibold text-charcoal"
                        >
                          Focus or next milestone
                        </label>
                        <input
                          id="add-goal-focus"
                          type="text"
                          value={newGoalSubtitle}
                          onChange={(e) => setNewGoalSubtitle(e.target.value)}
                          placeholder={
                            newGoalTitle.trim()
                              ? `What is the focus for ${newGoalTitle.trim()}?`
                              : 'Type your focus (e.g. Apply to 5 jobs)...'
                          }
                          className="w-full rounded-lg bg-card-white border border-card-border px-3 py-2 text-xs text-charcoal placeholder:text-slate focus:outline-none focus:border-primary"
                        />
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {suggestedFocusOptions.map((option) => {
                            const selected =
                              newGoalSubtitle.trim().toLowerCase() === option.toLowerCase();
                            return (
                              <button
                                key={option}
                                type="button"
                                onClick={() => setNewGoalSubtitle(option)}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                  selected
                                    ? 'bg-cream-fill text-charcoal border-sage-accent'
                                    : 'bg-cream text-body border-card-border hover:bg-cream-fill/60 hover:text-charcoal'
                                }`}
                              >
                                {option}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Optional Timeframe + Save Controls */}
                    <div className="pt-2.5 border-t border-card-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-[11px] font-medium text-slate mr-1">Timeframe:</span>
                        {(['', 'This week', 'This month'] as const).map((pace) => {
                          const label = pace || 'Flexible';
                          const selected = newGoalPace === pace;
                          return (
                            <button
                              key={label}
                              type="button"
                              onClick={() => setNewGoalPace(pace)}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-cream-fill text-charcoal'
                                  : 'text-slate hover:text-charcoal hover:bg-cream-fill/45'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-end gap-2 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => setIsAddingGoal(false)}
                          className="px-3 py-1.5 rounded-lg text-xs text-slate hover:text-charcoal hover:bg-cream-fill/55 transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={!newGoalTitle.trim()}
                          className="px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          Save goal
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {onboardingLoading ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {[0, 1].map((idx) => (
                      <div
                        key={idx}
                        className="w-full h-[210px] rounded-2xl bg-card-white border border-card-border animate-pulse motion-reduce:animate-none"
                      />
                    ))}
                  </div>
                ) : goalCards.length > 0 ? (
                  <div
                    className={`grid grid-cols-1 gap-4 items-stretch ${
                      goalViewMode === 'grid' ? 'lg:grid-cols-2' : ''
                    }`}
                  >
                    {goalCards.map((card) => (
                      <ActiveGoalCard
                        key={card.id}
                        card={card}
                        isLifted={liftedCardId === card.id}
                        isMenuOpen={openMenuCardId === card.id}
                        onOpen={(to) => navigate(to)}
                        onInspectGoal={(c) => {
                          setOpenMenuCardId(null);
                          setLiftedCardId(null);
                          setInspectedGoalId(c.id);
                        }}
                        onArchive={handleArchiveGoal}
                        onCustomize={handleCustomizeGoal}
                        onToggleMenu={(id) => {
                          if (!id) {
                            setOpenMenuCardId(null);
                            setLiftedCardId(null);
                            return;
                          }
                          setLiftedCardId(id);
                          setOpenMenuCardId((prev) => (prev === id ? null : id));
                        }}
                        onLongPress={(id) => {
                          setLiftedCardId(id || null);
                          setOpenMenuCardId(null);
                        }}
                        onManageInSettings={() => navigate('/settings?tab=goals')}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 items-stretch">
                    <div className="relative rounded-2xl border-[1.5px] border-dashed border-card-border bg-card-white/90 p-5 sm:p-6 overflow-hidden flex flex-col justify-between gap-4 min-h-[176px]">
                      <div className="flex items-start gap-3.5 relative z-10 pr-8 sm:pr-24">
                        <div className="w-11 h-11 rounded-xl bg-cream-fill text-primary flex items-center justify-center flex-shrink-0">
                          {archivedGoals.length > 0 ? (
                            <Archive className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Target className="w-5 h-5" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="font-editorial font-semibold text-lg sm:text-[20px] text-charcoal leading-tight">
                            {archivedGoals.length > 0 ? 'No active goals right now' : 'No active goals yet'}
                          </h3>
                          <p className="text-[13px] text-body leading-relaxed mt-1 max-w-[340px]">
                            {archivedGoals.length > 0
                              ? 'Your current goals are archived. Start a new focus or restore one from Settings.'
                              : 'Set a focus, project, or outcome you want to keep in view.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 relative z-10">
                        {canAddGoal && (
                          <button
                            type="button"
                            onClick={() => setIsAddingGoal((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold px-3.5 py-2 shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>New goal</span>
                          </button>
                        )}
                        {archivedGoals.length > 0 && (
                          <button
                            type="button"
                            onClick={() => navigate('/settings?tab=goals')}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded cursor-pointer whitespace-nowrap"
                          >
                            <span>View archived goals</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="absolute bottom-0 right-0 pointer-events-none">
                        <AddGoalIllustration />
                      </div>
                    </div>
                  </div>
                )}
              </section>
              )}

              {/* Separate faint divider below Active goals (only when All view shows multiple stacked sections) */}
              {homeSectionFilter === 'all' && (
                <HorizontalFadedDivider className="mb-5 sm:mb-6" />
              )}

              {/* What needs your attention (placed below Active goals in both grid and list views) */}
              {(homeSectionFilter === 'all' || homeSectionFilter === 'attention') &&
                renderAttentionSection()}

              {/* Separate faint divider below What needs your attention (only when All view shows multiple stacked sections) */}
              {homeSectionFilter === 'all' && (
                <HorizontalFadedDivider className="mb-5 sm:mb-6" />
              )}

              {/* Found for you (up to 3 actual recommendations from Discover) */}
              {(homeSectionFilter === 'all' || homeSectionFilter === 'found') &&
                renderFoundForYouSection()}

            </div>

            {/* Bottom Callout + Sweeping Orange Arrow toward the existing bottom-right + button */}
            <div className="w-full mt-8 sm:mt-10 pl-3.5 sm:pl-6 lg:pl-7 pr-20 sm:pr-24 pb-6 sm:pb-8">
              <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                <p className="text-[13px] sm:text-[15px] italic text-charcoal/80 leading-snug sm:shrink-0">
                  {captureCallout.line1}
                  <br />
                  {captureCallout.line2}
                </p>

                <div
                  aria-hidden="true"
                  className="flex items-center flex-1 min-w-[36px] pointer-events-none select-none text-warm-accent"
                >
                  <svg
                    viewBox="0 0 360 40"
                    preserveAspectRatio="none"
                    className="flex-1 h-9 sm:h-10 overflow-visible"
                    fill="none"
                  >
                    <path
                      d="M 4 26 C 115 6, 245 36, 358 20"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 14 14"
                    className="w-3.5 h-3.5 -ml-2.5 shrink-0"
                    fill="none"
                  >
                    <path
                      d="M 2.5 2.5 L 11.5 7 L 3 11.5"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Goal Detail Drawer / Modal: Inspect linked items, unlink, or connect unlinked captures */}
      {inspectedGoalId && (() => {
        const inspectedCard = goalCards.find((g) => g.id === inspectedGoalId);
        if (!inspectedCard) return null;
        const palette = resolveCardPalette(inspectedCard.tone);
        const connected = inspectedCard.allConnectedItems || [];
        const connectedOppIds = new Set(
          connected.filter((i) => i.itemType === 'opportunity').map((i) => i.itemId)
        );
        const connectedSessIds = new Set(
          connected.filter((i) => i.itemType === 'session').map((i) => i.itemId)
        );
        const existingLinks = getGoalItemLinks(user?.id);
        const linkedToAnyGoalOpp = new Set(
          existingLinks.filter((l) => l.itemType === 'opportunity').map((l) => l.itemId)
        );
        const availableOpps = activeOpportunities.filter(
          (o) => !connectedOppIds.has(o.id) && !linkedToAnyGoalOpp.has(o.id)
        );
        const availableSessions = sessions.filter(
          (s) =>
            !connectedSessIds.has(s.id) &&
            !(s.opportunity_id && connectedOppIds.has(s.opportunity_id)) &&
            !existingLinks.some((l) => l.itemType === 'session' && l.itemId === s.id)
        );

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="goal-detail-heading"
            onClick={() => setInspectedGoalId(null)}
            className="fixed inset-0 z-[170] bg-charcoal/35 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl bg-card-white border border-card-border shadow-[0_20px_50px_rgba(23,59,53,0.18)] overflow-hidden flex flex-col max-h-[85dvh]"
            >
              <div
                style={{ backgroundColor: palette.surface, borderColor: palette.border }}
                className="px-5 py-4 border-b flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    style={{
                      backgroundColor: palette.hover,
                      borderColor: palette.border,
                      color: palette.accent,
                    }}
                    className="w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0"
                  >
                    <GoalIcon kind={inspectedCard.iconKind} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="goal-detail-heading"
                      className="font-editorial font-semibold text-xl text-charcoal leading-tight"
                    >
                      {inspectedCard.title}
                    </h3>
                    <p className="text-xs text-body mt-1">{inspectedCard.subtitle}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedGoalId(null)}
                  aria-label="Close goal details"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate hover:text-charcoal hover:bg-card-white/70 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate">
                      Linked opportunities &amp; threads ({connected.length})
                    </h4>
                  </div>
                  {connected.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-card-border bg-cream/60 p-4 text-center">
                      <p className="text-xs text-body">
                        Nothing linked to {inspectedCard.title} yet.
                      </p>
                      <p className="text-[11px] text-slate mt-1">
                        Link saved items below or capture new links matching this goal.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-card-border/70 rounded-xl border border-card-border bg-card-white">
                      {connected.map((item) => (
                        <div
                          key={item.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedGoalId(null);
                              navigate(item.to);
                            }}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left group cursor-pointer"
                          >
                            {item.kind === 'doc' ? (
                              <FileText className="w-4 h-4 text-slate flex-shrink-0" />
                            ) : item.kind === 'bookmark' ? (
                              <Bookmark className="w-4 h-4 text-slate flex-shrink-0" />
                            ) : (
                              <Globe className="w-4 h-4 text-slate flex-shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-charcoal group-hover:text-primary truncate">
                                {item.label}
                              </p>
                              {item.meta && (
                                <p className="text-[11px] text-slate truncate">{item.meta}</p>
                              )}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              unlinkItemFromGoal(
                                user?.id,
                                item.itemType,
                                item.itemId,
                                inspectedCard.id
                              );
                              setGoalRevision((v) => v + 1);
                            }}
                            title="Unlink from this goal"
                            aria-label={`Unlink ${item.label}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-card-border text-[11px] font-medium text-slate hover:text-charcoal hover:bg-cream-fill/60 transition-colors cursor-pointer flex-shrink-0"
                          >
                            <Unlink className="w-3 h-3" />
                            <span>Unlink</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {(availableOpps.length > 0 || availableSessions.length > 0) && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate mb-2">
                      Add existing captures to this goal
                    </h4>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                      {availableOpps.slice(0, 6).map((opp) => (
                        <div
                          key={`avail-opp-${opp.id}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-card-border bg-cream/50"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-charcoal truncate">{opp.title}</p>
                            <p className="text-[11px] text-slate truncate">{opp.org}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              linkItemToGoal(user?.id, {
                                goalId: inspectedCard.id,
                                itemType: 'opportunity',
                                itemId: opp.id,
                                title: opp.title,
                                linkedBy: 'user',
                              });
                              setGoalRevision((v) => v + 1);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-white text-[11px] font-medium hover:bg-primary-hover transition-colors cursor-pointer flex-shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Link</span>
                          </button>
                        </div>
                      ))}
                      {availableSessions.slice(0, 4).map((sess) => (
                        <div
                          key={`avail-sess-${sess.id}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-card-border bg-cream/50"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-charcoal truncate">
                              {sess.opportunity_title}
                            </p>
                            <p className="text-[11px] text-slate truncate">
                              {sess.opportunity_org || 'Conversation thread'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              linkItemToGoal(user?.id, {
                                goalId: inspectedCard.id,
                                itemType: 'session',
                                itemId: sess.id,
                                title: sess.opportunity_title,
                                linkedBy: 'user',
                              });
                              setGoalRevision((v) => v + 1);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-white text-[11px] font-medium hover:bg-primary-hover transition-colors cursor-pointer flex-shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Link</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-card-border bg-cream/50 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setInspectedGoalId(null);
                    navigate('/found');
                  }}
                  className="text-xs font-medium text-body hover:text-charcoal transition-colors cursor-pointer"
                >
                  View all saved
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInspectedGoalId(null);
                    navigate('/discover');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold px-3.5 py-2 transition-colors cursor-pointer"
                >
                  <span>Explore in Discover</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
