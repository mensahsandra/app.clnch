import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Folder,
  FileText,
  CheckCircle2,
  ListTodo,
  ChevronDown,
  MoreHorizontal,
  Layers,
  GraduationCap,
  Leaf,
  Briefcase,
  Compass,
  MessageSquare,
  Check,
  Bell,
  Plus,
  Trash2,
  ArrowUpRight,
  ExternalLink,
  Archive,
  Pencil,
  Sparkles,
  Send,
  Loader2,
  Link2,
  X,
} from 'lucide-react';
import PaperAirplaneIcon from './PaperAirplaneIcon';
import CaptureTimelineCard, { type TimelineCaptureItem } from './CaptureTimelineCard';
import type { ApplicationSession } from '../types';
import {
  getThreadWorkspaceState,
  mapStepToInquiryStage,
  saveThreadWorkspaceState,
  type ThreadDecisionItem,
  type ThreadNextStepItem,
  type ThreadNoteEntry,
  type ThreadWorkStatus,
  type ThreadWorkspaceState,
} from '../services/threadWorkspaceService';
import {
  buildGroundedThreadRetrievalBundle,
  type CanonicalCapture,
  type CanonicalThread,
  type ThreadPurposeType,
} from '../services/unifiedContextService';
import { chatWithAssistant } from '../services/intelligenceService';
import { updateSessionStage, updateSessionTitle } from '../services/sessionService';

type ThreadDetailSubTab = 'journey' | 'captures' | 'notes' | 'decisions' | 'next_steps';

interface ThreadsWorkspaceViewProps {
  userId?: string | null;
  threads: CanonicalThread[];
  allCaptures: CanonicalCapture[];
  timelineItemsById: Map<string, TimelineCaptureItem>;
  sessions: ApplicationSession[];
  initialSelectedThreadId?: string | null;
  loading: boolean;
  searchQuery: string;
  bookmarkedIds: Set<string>;
  onOpenCaptureDetail: (captureId: string) => void;
  onAttachCaptureToThread: (captureId: string, threadId: string) => void;
  onDetachCaptureFromThread: (captureId: string, threadId: string) => void;
  onCreateThread: (params: {
    title: string;
    purpose: string;
    threadType: ThreadPurposeType;
  }) => CanonicalThread | void;
  onToggleBookmark: (id: string) => void;
  onArchiveCapture: (item: TimelineCaptureItem) => void;
  onOpenChat: (path: string) => void;
  onDeleteThread: (thread: CanonicalThread) => void;
  onThreadRenamed?: (thread: CanonicalThread, newTitle: string) => void;
  onSwitchToCaptures: () => void;
}

const STATUS_OPTIONS: Array<{
  id: ThreadWorkStatus;
  label: string;
  dotColor: string;
  pillBg: string;
  pillText: string;
}> = [
  {
    id: 'exploring',
    label: 'Exploring',
    dotColor: '#2E8BE6',
    pillBg: 'bg-[#E9F2FC] border-[#CFE2F7]',
    pillText: 'text-[#1D548C]',
  },
  {
    id: 'in_progress',
    label: 'In Progress',
    dotColor: '#F27124',
    pillBg: 'bg-[#FBF0D9] border-[#F0DEC0]',
    pillText: 'text-[#8B4B12]',
  },
  {
    id: 'prepared',
    label: 'Prepared',
    dotColor: '#2F8A47',
    pillBg: 'bg-[#E8F5EB] border-[#C9E5CF]',
    pillText: 'text-[#215E31]',
  },
  {
    id: 'submitted',
    label: 'Submitted',
    dotColor: '#6D4AC9',
    pillBg: 'bg-[#EFEAFB] border-[#DDD2F6]',
    pillText: 'text-[#4C3194]',
  },
  {
    id: 'paused',
    label: 'Paused',
    dotColor: '#8E7A74',
    pillBg: 'bg-[#F2ECE3] border-[#E2D8C8]',
    pillText: 'text-[#5E4A44]',
  },
];

const PURPOSE_LABELS: Record<ThreadPurposeType, string> = {
  application: 'Application',
  research: 'Research',
  product: 'Product',
  exploratory: 'Exploratory',
};

function getAdaptiveStepsForThread(thread: CanonicalThread): Array<{
  num: number;
  code: string;
  title: string;
  desc: string;
}> {
  if (thread.threadType === 'research') {
    return [
      {
        num: 1,
        code: '01',
        title: 'Frame Core Questions',
        desc: `Clarify what you want to investigate around ${thread.title}.`,
      },
      {
        num: 2,
        code: '02',
        title: 'Gather Sources & Evidence',
        desc: 'Collect papers, links, notes, and observations into this thread.',
      },
      {
        num: 3,
        code: '03',
        title: 'Synthesize Themes & Findings',
        desc: 'Connect patterns across your captures and log key takeaways.',
      },
      {
        num: 4,
        code: '04',
        title: 'Open Questions & Next Inquiry',
        desc: 'Track unresolved questions and decide where to dig deeper.',
      },
    ];
  }

  if (thread.threadType === 'product') {
    return [
      {
        num: 1,
        code: '01',
        title: 'Scope & Architecture',
        desc: `Define the problem, constraints, and direction for ${thread.title}.`,
      },
      {
        num: 2,
        code: '02',
        title: 'Build & Prototype',
        desc: 'Assemble references, specs, and working iterations.',
      },
      {
        num: 3,
        code: '03',
        title: 'Validate & Refine',
        desc: 'Test assumptions against captures, notes, and recorded decisions.',
      },
      {
        num: 4,
        code: '04',
        title: 'Ship & Iterate',
        desc: 'Track rollout, feedback, and next engineering steps.',
      },
    ];
  }

  if (thread.threadType === 'exploratory') {
    return [
      {
        num: 1,
        code: '01',
        title: 'Initial Sparks & Signals',
        desc: `Hold early ideas, links, and curiosities around ${thread.title}.`,
      },
      {
        num: 2,
        code: '02',
        title: 'Collect Relevant Context',
        desc: 'Bring related captures and notes together without forcing structure.',
      },
      {
        num: 3,
        code: '03',
        title: 'Emerging Patterns & Decisions',
        desc: 'Clarify what resonates, what fits, and what to pursue.',
      },
      {
        num: 4,
        code: '04',
        title: 'Next Experiments',
        desc: 'Choose concrete conversations or follow-ups to move forward.',
      },
    ];
  }

  // Default: 'application'
  return [
    {
      num: 1,
      code: '01',
      title: 'Discover & Understand',
      desc: `Learn about ${thread.org || thread.title}, focus areas and eligibility.`,
    },
    {
      num: 2,
      code: '02',
      title: 'Gather & Prepare',
      desc: 'Collect requirements, examples and prepare application materials.',
    },
    {
      num: 3,
      code: '03',
      title: 'Apply',
      desc: 'Complete and submit the application.',
    },
    {
      num: 4,
      code: '04',
      title: 'Follow Up',
      desc: 'Track status and respond if further information is needed.',
    },
  ];
}

function ThreadIconBadge({
  thread,
  size = 'sm',
}: {
  thread: CanonicalThread;
  size?: 'sm' | 'lg';
}) {
  const dim = size === 'lg' ? 'w-11 h-11 rounded-xl text-[13px]' : 'w-9 h-9 rounded-xl text-[11px]';
  const iconDim = size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';

  if (thread.badgeStyle === 'maroon' && thread.monogram) {
    return (
      <div
        className={`${dim} bg-[#5C1214] text-[#FFFDF9] font-bold tracking-tight flex items-center justify-center flex-shrink-0 shadow-2xs`}
      >
        {thread.monogram}
      </div>
    );
  }

  if (thread.badgeStyle === 'grad') {
    return (
      <div
        className={`${dim} bg-[#FDF3F2] border border-[#F2DCD9] text-[#A92E2A] flex items-center justify-center flex-shrink-0`}
      >
        <GraduationCap className={iconDim} strokeWidth={1.75} />
      </div>
    );
  }

  if (thread.badgeStyle === 'leaf') {
    return (
      <div
        className={`${dim} bg-[#EFF7EE] border border-[#D4EAD1] text-[#2F8A38] flex items-center justify-center flex-shrink-0`}
      >
        <Leaf className={iconDim} strokeWidth={1.75} />
      </div>
    );
  }

  if (thread.badgeStyle === 'briefcase') {
    return (
      <div
        className={`${dim} bg-[#FDF4EB] border border-[#F2DEC8] text-[#B9561D] flex items-center justify-center flex-shrink-0`}
      >
        <Briefcase className={iconDim} strokeWidth={1.75} />
      </div>
    );
  }

  if (thread.badgeStyle === 'layers') {
    return (
      <div
        className={`${dim} bg-[#EFF2F7] border border-[#D9E0EC] text-[#2D3E58] flex items-center justify-center flex-shrink-0`}
      >
        <Layers className={iconDim} strokeWidth={1.75} />
      </div>
    );
  }

  return (
    <div
      className={`${dim} bg-[#F5EFE6] border border-[#E5DACB] text-[#5B403A] flex items-center justify-center flex-shrink-0`}
    >
      <Compass className={iconDim} strokeWidth={1.75} />
    </div>
  );
}

interface JourneyCurveCanvasProps {
  thread: CanonicalThread;
  linkedCaptures: CanonicalCapture[];
  workspaceState: ThreadWorkspaceState;
  onToggleStep: (stepNumber: number) => void;
  onOpenChat: () => void;
}

function JourneyCurveCanvas({
  thread,
  linkedCaptures,
  workspaceState,
  onToggleStep,
  onOpenChat,
}: JourneyCurveCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stepCircleRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [svgSize, setSvgSize] = useState({ width: 700, height: 440 });
  const [points, setPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [isDesktop, setIsDesktop] = useState(true);

  const shortBadgeText = useMemo(() => {
    if (thread.monogram) return thread.monogram;
    const words = thread.title.split(/\s+/).filter(Boolean);
    if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
    return words
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
  }, [thread.monogram, thread.title]);

  const docCapture = linkedCaptures.find((c) => c.captureType === 'document');
  const noteCapture = linkedCaptures.find((c) => c.captureType === 'note');
  const steps = useMemo(() => getAdaptiveStepsForThread(thread), [thread]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let rafId = 0;

    const measure = () => {
      if (!containerRef.current) return;
      const rootRect = containerRef.current.getBoundingClientRect();
      const desktop = window.innerWidth >= 768;
      const measured: Array<{ x: number; y: number }> = [];

      stepCircleRefs.current.forEach((btn) => {
        if (!btn) return;
        const r = btn.getBoundingClientRect();
        measured.push({
          x: Math.round(r.left - rootRect.left + r.width / 2),
          y: Math.round(r.top - rootRect.top + r.height / 2),
        });
      });

      setIsDesktop(desktop);
      setSvgSize({
        width: Math.max(300, Math.round(rootRect.width)),
        height: Math.max(360, Math.round(rootRect.height)),
      });
      setPoints(measured);
    };

    const schedule = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    ro?.observe(el);
    window.addEventListener('resize', schedule);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [thread.id, steps]);

  const curvePaths = useMemo(() => {
    if (points.length < 4) return null;
    const [p1, p2, p3, p4] = points;
    const w = svgSize.width;
    const h = svgSize.height;

    if (!isDesktop) {
      return {
        full: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${p3.x} ${p3.y} L ${p4.x} ${p4.y}`,
        planePoint: null,
        sparks: [] as Array<{ x: number; y: number; flip?: boolean }>,
      };
    }

    const leftSweep = Math.max(24, p1.x - 140);
    const rightSweep = Math.min(w - 28, Math.max(p2.x + 280, w * 0.92));
    const farLeftSweep = Math.max(20, p3.x - 165);
    const tailSweep = Math.min(w - 22, Math.max(p4.x + 300, w * 0.93));

    const leadIn = `M ${Math.max(36, p1.x - 105)} ${Math.max(20, p1.y + 52)} C ${leftSweep} ${p1.y + 4}, ${p1.x - 52} ${p1.y - 4}, ${p1.x} ${p1.y}`;
    const s1to2 = `C ${p1.x + 120} ${p1.y - 16}, ${p2.x - 70} ${p2.y - 28}, ${p2.x} ${p2.y}`;
    const s2to3 = `C ${p2.x + 240} ${p2.y + 8}, ${rightSweep} ${Math.round((p2.y + p3.y) / 2) - 10}, ${Math.round(w * 0.56)} ${Math.round((p2.y + p3.y) / 2) + 8} C ${Math.round(w * 0.25)} ${p3.y - 18}, ${farLeftSweep} ${p3.y - 2}, ${p3.x} ${p3.y}`;
    const s3to4 = `C ${farLeftSweep + 20} ${p3.y + 52}, ${Math.round(w * 0.42)} ${p4.y - 12}, ${p4.x} ${p4.y}`;
    const tailOut = `C ${p4.x + 210} ${p4.y + 22}, ${tailSweep} ${Math.min(h - 6, p4.y + 22)}, ${tailSweep - 90} ${Math.min(h - 4, p4.y + 28)}`;

    return {
      full: `${leadIn} ${s1to2} ${s2to3} ${s3to4} ${tailOut}`,
      planePoint: { x: Math.min(w - 58, rightSweep - 52), y: Math.round((p2.y + p3.y) / 2) - 4 },
      sparks: [
        { x: Math.max(12, p1.x - 122), y: Math.max(12, p1.y + 8), flip: false },
        { x: Math.min(w - 30, p3.x + 410), y: p3.y + 42, flip: true },
      ],
    };
  }, [points, svgSize, isDesktop]);

  const completedSet = new Set(workspaceState.completedSteps);

  return (
    <div ref={containerRef} className="relative pt-3 pb-5 min-h-[400px] select-none">
      {curvePaths && (
        <svg
          aria-hidden="true"
          width={svgSize.width}
          height={svgSize.height}
          viewBox={`0 0 ${svgSize.width} ${svgSize.height}`}
          className="pointer-events-none absolute inset-0 overflow-visible"
          fill="none"
        >
          <path
            d={curvePaths.full}
            stroke="var(--color-warm-accent, #D18A45)"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            strokeLinecap="round"
            opacity="0.82"
          />

          {curvePaths.planePoint && (
            <g
              transform={`translate(${curvePaths.planePoint.x}, ${curvePaths.planePoint.y}) rotate(-10)`}
            >
              <path
                d="M1 8.5L16 2L11 16L8.2 10.6L1 8.5Z"
                fill="var(--color-card-white, #FFFFFF)"
                stroke="var(--color-warm-accent, #D18A45)"
                strokeWidth="1.55"
                strokeLinejoin="round"
              />
              <path
                d="M8.2 10.6L16 2"
                stroke="var(--color-warm-accent, #D18A45)"
                strokeWidth="1.35"
                strokeLinecap="round"
              />
            </g>
          )}

          {curvePaths.sparks.map((spark, idx) => (
            <g
              key={idx}
              transform={`translate(${spark.x}, ${spark.y}) ${spark.flip ? 'scale(-1, 1)' : ''}`}
            >
              <line
                x1="0"
                y1="0"
                x2="10"
                y2="6"
                stroke="var(--color-warm-accent, #D18A45)"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <line
                x1="2"
                y1="10"
                x2="12"
                y2="11"
                stroke="var(--color-warm-accent, #D18A45)"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </g>
          ))}
        </svg>
      )}

      <div className="relative z-10 space-y-6 md:space-y-5">
        {steps.map((step, idx) => {
          const isCompleted = completedSet.has(step.num);
          const isActive = !isCompleted && workspaceState.activeStep === step.num;

          const alignmentClass =
            idx === 0
              ? 'md:ml-[13%] md:max-w-[540px]'
              : idx === 1
                ? 'md:ml-[28%] md:max-w-[540px]'
                : idx === 2
                  ? 'md:ml-[18%] md:max-w-[530px]'
                  : 'md:ml-[28%] md:max-w-[500px]';

          return (
            <div key={step.code} className={`relative flex items-center gap-4 ${alignmentClass}`}>
              {idx === 1 && (
                <div
                  aria-hidden="true"
                  className="hidden md:flex items-center -ml-28 mr-1 flex-shrink-0 pointer-events-none"
                >
                  <div className="w-11 h-14 rounded-xl bg-card-white border border-card-border shadow-sm -rotate-6 flex flex-col items-center justify-center p-1.5">
                    <div className="w-6 h-1 rounded bg-[#D8DED6] mb-1" />
                    <span className="px-1.5 py-0.5 rounded bg-primary text-white text-[8px] font-bold tracking-wider">
                      {docCapture?.fileType?.slice(0, 4) || 'PDF'}
                    </span>
                    <div className="w-6 h-1 rounded bg-[#E9EEE8] mt-1" />
                  </div>
                  <div className="w-12 h-14 -ml-2 rounded-xl bg-[#FEF7DA] border border-[#EFE1A8] shadow-sm rotate-6 p-2 flex flex-col justify-center gap-1">
                    <div className="w-full h-1 rounded bg-[#DFBE5B]" />
                    <div className="w-4/5 h-1 rounded bg-[#E9D183]" />
                    <div className="w-3/4 h-1 rounded bg-[#E9D183]" />
                    {noteCapture && <span className="sr-only">{noteCapture.title}</span>}
                  </div>
                </div>
              )}

              {idx === 3 && (
                <div
                  aria-hidden="true"
                  className="hidden md:flex items-center justify-center w-14 h-14 -ml-20 mr-1 rounded-2xl bg-card-white border border-card-border shadow-sm flex-shrink-0 pointer-events-none"
                >
                  <Bell className="w-5 h-5 text-primary" strokeWidth={1.65} />
                </div>
              )}

              <div
                className={`group flex-1 rounded-2xl border px-4 py-3.5 transition-all bg-card-white/95 backdrop-blur-xs ${
                  isActive
                    ? 'border-sage-accent shadow-[0_6px_18px_rgba(36,75,63,0.08)]'
                    : 'border-card-border shadow-[0_2px_10px_rgba(23,59,53,0.035)] hover:border-sage-accent'
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    ref={(el) => {
                      stepCircleRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => onToggleStep(step.num)}
                    aria-label={
                      isCompleted
                        ? `Mark ${step.title} incomplete`
                        : `Complete ${step.title}`
                    }
                    title={isCompleted ? 'Click to toggle step' : 'Mark step complete'}
                    data-journey-step-circle
                    className={`mt-0.5 w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 transition-transform active:scale-95 cursor-pointer ${
                      isCompleted
                        ? 'bg-primary text-white shadow-xs'
                        : isActive
                          ? 'bg-cream-fill border-[2.5px] border-warm-accent shadow-xs'
                          : 'bg-card-white border-[1.75px] border-slate/70 hover:border-primary'
                    }`}
                  >
                    {isCompleted && <Check className="w-3.5 h-3.5" strokeWidth={2.75} />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-[14px] sm:text-[14.5px] font-bold text-charcoal leading-snug">
                        <span className="text-slate font-semibold mr-2 tabular-nums">
                          {step.code}
                        </span>
                        {step.title}
                      </h4>
                      {isActive && thread.sessionId && (
                        <button
                          type="button"
                          onClick={onOpenChat}
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>Continue</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <p className="text-[12.5px] text-body mt-0.5 leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                </div>
              </div>

              {idx === 0 && (
                <div
                  aria-hidden="true"
                  className="hidden md:flex items-center ml-1 flex-shrink-0 pointer-events-none"
                >
                  <div className="w-12 h-12 rounded-xl bg-charcoal text-white font-bold text-[11px] flex items-center justify-center -rotate-6 shadow-md z-10">
                    {shortBadgeText}
                  </div>
                  <div className="w-14 h-12 -ml-2 rounded-xl bg-card-white border border-card-border shadow-sm rotate-6 p-1.5 flex flex-col justify-between overflow-hidden">
                    <div className="h-2.5 w-full rounded bg-cream-fill" />
                    <div className="space-y-1">
                      <div className="h-1 w-4/5 rounded bg-soft-green" />
                      <div className="h-1 w-3/5 rounded bg-[#E9EEE8]" />
                    </div>
                  </div>
                </div>
              )}

              {idx === 2 && (
                <div
                  aria-hidden="true"
                  className="hidden md:flex flex-col items-center ml-1 flex-shrink-0 pointer-events-none -rotate-6"
                >
                  <div className="w-14 h-10 rounded-lg border-2 border-primary bg-card-white flex items-center justify-center shadow-xs">
                    <Check className="w-4 h-4 text-primary" strokeWidth={2} />
                  </div>
                  <div className="w-16 h-1.5 rounded-b bg-sage-accent mt-0.5" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function ThreadsWorkspaceView({
  userId,
  threads,
  allCaptures,
  timelineItemsById,
  sessions,
  initialSelectedThreadId,
  loading,
  searchQuery,
  bookmarkedIds,
  onOpenCaptureDetail,
  onAttachCaptureToThread,
  onDetachCaptureFromThread,
  onCreateThread,
  onToggleBookmark,
  onArchiveCapture,
  onOpenChat,
  onDeleteThread,
  onThreadRenamed,
  onSwitchToCaptures,
}: ThreadsWorkspaceViewProps) {
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(
    initialSelectedThreadId || null
  );
  const [subTab, setSubTab] = useState<ThreadDetailSubTab>('journey');
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');

  // Standalone Thread creation state
  const [showCreateThread, setShowCreateThread] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPurpose, setNewPurpose] = useState('');
  const [newType, setNewType] = useState<ThreadPurposeType>('exploratory');

  // Attach capture inside Thread
  const [showAttachCapture, setShowAttachCapture] = useState(false);

  // Forms for Notes, Decisions, Next Steps
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [decisionTitle, setDecisionTitle] = useState('');
  const [decisionRationale, setDecisionRationale] = useState('');
  const [nextStepLabel, setNextStepLabel] = useState('');

  // Cross-record grounded Thread Q&A
  const [askQuestion, setAskQuestion] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const [askAnswer, setAskAnswer] = useState<{
    text: string;
    sources: Array<{ label: string; kind: string; captureId?: string }>;
  } | null>(null);

  const [workspaceMap, setWorkspaceMap] = useState<Record<string, ThreadWorkspaceState>>({});

  const statusMenuRef = useRef<HTMLDivElement>(null);
  const overflowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialSelectedThreadId && threads.some((t) => t.id === initialSelectedThreadId)) {
      setSelectedThreadId(initialSelectedThreadId);
    }
  }, [initialSelectedThreadId, threads]);

  useEffect(() => {
    if (threads.length === 0) {
      setSelectedThreadId(null);
      return;
    }
    if (!selectedThreadId || !threads.some((t) => t.id === selectedThreadId)) {
      setSelectedThreadId(threads[0].id);
    }
  }, [threads, selectedThreadId]);

  const selectedThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) || threads[0] || null,
    [threads, selectedThreadId]
  );

  const currentState = useMemo(() => {
    if (!selectedThread) return null;
    return (
      workspaceMap[selectedThread.id] ||
      getThreadWorkspaceState(userId, selectedThread.id, {
        sessionId: selectedThread.sessionId,
        stage: selectedThread.stage,
        opportunityStatus: selectedThread.opportunityStatus,
        requirements: selectedThread.requirements,
      })
    );
  }, [selectedThread, workspaceMap, userId]);

  const retrievalBundle = useMemo(() => {
    if (!selectedThread) return null;
    return buildGroundedThreadRetrievalBundle({
      userId,
      thread: selectedThread,
      allCaptures,
      sessions,
    });
  }, [userId, selectedThread, allCaptures, sessions]);

  useEffect(() => {
    setStatusMenuOpen(false);
    setOverflowOpen(false);
    setEditingMeta(false);
    setShowAttachCapture(false);
    setAskAnswer(null);
  }, [selectedThread?.id]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (statusMenuRef.current && !statusMenuRef.current.contains(target)) {
        setStatusMenuOpen(false);
      }
      if (overflowRef.current && !overflowRef.current.contains(target)) {
        setOverflowOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const commitState = (patch: Partial<ThreadWorkspaceState>) => {
    if (!selectedThread || !currentState) return;
    const updated: ThreadWorkspaceState = {
      ...currentState,
      ...patch,
    };
    const saved = saveThreadWorkspaceState(
      userId,
      selectedThread.id,
      updated,
      selectedThread.sessionId
    );
    setWorkspaceMap((prev) => ({
      ...prev,
      [selectedThread.id]: saved,
    }));
  };

  const handleToggleStep = (stepNumber: number) => {
    if (!selectedThread || !currentState) return;
    const exists = currentState.completedSteps.includes(stepNumber);
    const nextCompleted = exists
      ? currentState.completedSteps.filter((n) => n !== stepNumber)
      : [...currentState.completedSteps, stepNumber].sort((a, b) => a - b);

    const nextActive = [1, 2, 3, 4].find((n) => !nextCompleted.includes(n)) ?? 4;
    const nextStatus: ThreadWorkStatus =
      nextCompleted.length === 4
        ? 'submitted'
        : nextCompleted.length > 0 && currentState.status === 'exploring'
          ? 'in_progress'
          : currentState.status;

    commitState({
      completedSteps: nextCompleted,
      activeStep: nextActive,
      status: nextStatus,
    });

    if (selectedThread.sessionId) {
      updateSessionStage(selectedThread.sessionId, mapStepToInquiryStage(nextActive));
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim() || !currentState) return;
    const entry: ThreadNoteEntry = {
      id: `note-${Date.now()}`,
      title: noteTitle.trim() || 'Thread note',
      body: noteBody.trim(),
      updatedAt: new Date().toISOString(),
    };
    commitState({ notes: [entry, ...currentState.notes] });
    setNoteTitle('');
    setNoteBody('');
  };

  const handleDeleteNote = (noteId: string) => {
    if (!currentState) return;
    commitState({ notes: currentState.notes.filter((n) => n.id !== noteId) });
  };

  const handleAddDecision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTitle.trim() || !currentState) return;
    const item: ThreadDecisionItem = {
      id: `dec-${Date.now()}`,
      title: decisionTitle.trim(),
      rationale: decisionRationale.trim() || undefined,
      outcome: 'decided',
      createdAt: new Date().toISOString(),
    };
    commitState({ decisions: [item, ...currentState.decisions] });
    setDecisionTitle('');
    setDecisionRationale('');
  };

  const handleCycleDecisionOutcome = (decisionId: string) => {
    if (!currentState) return;
    const order: ThreadDecisionItem['outcome'][] = ['decided', 'open', 'revisit'];
    commitState({
      decisions: currentState.decisions.map((d) => {
        if (d.id !== decisionId) return d;
        const nextIdx = (order.indexOf(d.outcome) + 1) % order.length;
        return { ...d, outcome: order[nextIdx] };
      }),
    });
  };

  const handleDeleteDecision = (decisionId: string) => {
    if (!currentState) return;
    commitState({ decisions: currentState.decisions.filter((d) => d.id !== decisionId) });
  };

  const handleAddNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextStepLabel.trim() || !currentState) return;
    const item: ThreadNextStepItem = {
      id: `step-${Date.now()}`,
      label: nextStepLabel.trim(),
      completed: false,
      createdAt: new Date().toISOString(),
    };
    commitState({ nextSteps: [...currentState.nextSteps, item] });
    setNextStepLabel('');
  };

  const handleToggleNextStep = (stepId: string) => {
    if (!currentState) return;
    commitState({
      nextSteps: currentState.nextSteps.map((s) =>
        s.id === stepId ? { ...s, completed: !s.completed } : s
      ),
    });
  };

  const handleDeleteNextStep = (stepId: string) => {
    if (!currentState) return;
    commitState({
      nextSteps: currentState.nextSteps.filter((s) => s.id !== stepId),
    });
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !draftTitle.trim()) return;
    const cleanTitle = draftTitle.trim();
    const cleanDesc = draftDescription.trim();
    commitState({ customDescription: cleanDesc || undefined });
    if (selectedThread.sessionId) {
      await updateSessionTitle(selectedThread.sessionId, cleanTitle);
    }
    onThreadRenamed?.(selectedThread, cleanTitle);
    setEditingMeta(false);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const created = onCreateThread({
      title: newTitle.trim(),
      purpose: newPurpose.trim(),
      threadType: newType,
    });
    if (created && 'id' in created) {
      setSelectedThreadId(created.id);
    }
    setNewTitle('');
    setNewPurpose('');
    setNewType('exploratory');
    setShowCreateThread(false);
  };

  const handleAskAcrossThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!askQuestion.trim() || !selectedThread || !retrievalBundle) return;
    setAskLoading(true);

    const sources: Array<{ label: string; kind: string; captureId?: string }> = [];
    for (const c of retrievalBundle.captures) {
      sources.push({ label: c.title, kind: c.captureType, captureId: c.id });
    }
    for (const n of retrievalBundle.notes) {
      sources.push({ label: n.title, kind: 'note' });
    }
    for (const d of retrievalBundle.decisions) {
      sources.push({ label: d.title, kind: 'decision' });
    }

    try {
      const response = await chatWithAssistant(
        askQuestion.trim(),
        {
          title: selectedThread.title,
          org: selectedThread.org || 'Thread Workspace',
          category: selectedThread.category || selectedThread.threadType,
          description: selectedThread.purpose,
          link: selectedThread.sourceUrl,
          requirements: selectedThread.requirements,
        },
        [],
        undefined,
        undefined,
        {
          id: selectedThread.id,
          title: selectedThread.title,
          purpose: selectedThread.purpose,
          threadType: selectedThread.threadType,
          status: currentState?.status,
          captures: retrievalBundle.captures.map((c) => ({
            id: c.id,
            title: c.title,
            captureType: c.captureType,
            sourceLabel: c.sourceLabel,
            sourceUrl: c.sourceUrl,
            userReason: c.userReason,
            aiInterpretation: c.aiInterpretation,
            rawContent: c.rawContent || c.description,
          })),
          notes: retrievalBundle.notes.map((n) => ({ title: n.title, body: n.body })),
          decisions: retrievalBundle.decisions.map((d) => ({
            title: d.title,
            rationale: d.rationale,
            outcome: d.outcome,
          })),
          nextSteps: retrievalBundle.nextSteps.map((s) => ({
            label: s.label,
            completed: s.completed,
          })),
          conversations: retrievalBundle.conversations.map((c) => ({
            title: c.title,
            preview: c.preview,
          })),
        }
      );

      setAskAnswer({
        text: response.reply,
        sources,
      });
    } catch {
      const hasRecords =
        retrievalBundle.captures.length > 0 ||
        retrievalBundle.notes.length > 0 ||
        retrievalBundle.decisions.length > 0;
      setAskAnswer({
        text: hasRecords
          ? `Retrieved ${retrievalBundle.captures.length} capture(s), ${retrievalBundle.notes.length} note(s), and ${retrievalBundle.decisions.length} decision(s) connected to "${selectedThread.title}". Live AI synthesis could not run right now, so inspect the cited sources below directly.`
          : `There are no connected captures, notes, or decisions in "${selectedThread.title}" yet to answer that question. Connect captures or add notes first.`,
        sources,
      });
    } finally {
      setAskLoading(false);
    }
  };

  const activeStatusConfig =
    STATUS_OPTIONS.find((s) => s.id === (currentState?.status || 'in_progress')) ||
    STATUS_OPTIONS[1];

  const unattachedCaptures = useMemo(() => {
    if (!selectedThread) return [];
    const attached = new Set(selectedThread.connectedCaptureIds);
    return allCaptures.filter((c) => !attached.has(c.id));
  }, [allCaptures, selectedThread]);

  const journeyTabLabel =
    selectedThread?.threadType === 'research'
      ? 'Inquiry Path'
      : selectedThread?.threadType === 'product'
        ? 'Milestones'
        : selectedThread?.threadType === 'exploratory'
          ? 'Direction'
          : 'Journey';

  return (
    <div className="space-y-4">
      {/* Editorial Tagline + Dashed Paper Plane Flourish */}
      <div className="flex items-center justify-between gap-4 pb-3 border-b border-card-border">
        <p className="font-editorial italic text-[14.5px] sm:text-[15.5px] text-charcoal leading-snug">
          The pursuits, goals and questions you&apos;re working on — with the right context to move forward.
        </p>

        <svg
          aria-hidden="true"
          width="110"
          height="26"
          viewBox="0 0 110 26"
          className="hidden sm:block flex-shrink-0 text-warm-accent"
          fill="none"
        >
          <path
            d="M2 18C26 21 52 10 82 15"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeDasharray="3.5 3.5"
            strokeLinecap="round"
            opacity="0.75"
          />
          <g transform="translate(86, 3) rotate(-6)">
            <path
              d="M1 9L17 2L11.5 17L8.6 11.4L1 9Z"
              fill="var(--color-card-white, #FFFFFF)"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d="M8.6 11.4L17 2"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>

      {/* Inline New Thread Modal Drawer when toggled from sidebar */}
      {showCreateThread && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-2xl bg-card-white border border-card-border p-4 shadow-sm space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-charcoal">Start a new Thread</h3>
            <button
              type="button"
              onClick={() => setShowCreateThread(false)}
              className="p-1 rounded-full text-slate hover:bg-cream-fill cursor-pointer"
              aria-label="Cancel new thread"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Thread title (e.g. Energy Infrastructure Research)"
              className="rounded-xl border border-card-border bg-cream px-3 py-2 text-[13px] text-charcoal focus:outline-none focus:border-primary"
            />
            <input
              type="text"
              value={newPurpose}
              onChange={(e) => setNewPurpose(e.target.value)}
              placeholder="What is the purpose or guiding question?"
              className="rounded-xl border border-card-border bg-cream px-3 py-2 text-[13px] text-charcoal focus:outline-none focus:border-primary"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11.5px] font-medium text-slate mr-1">Focus:</span>
              {(['application', 'research', 'product', 'exploratory'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewType(t)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                    newType === t
                      ? 'bg-cream-fill text-charcoal border border-sage-accent/55'
                      : 'bg-[#E9EEE8] text-body hover:bg-cream-fill/80'
                  }`}
                >
                  {PURPOSE_LABELS[t]}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="px-4 py-1.5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
            >
              Create thread
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 pt-2">
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-14 rounded-2xl bg-card-white border border-card-border animate-pulse"
              />
            ))}
          </div>
          <div className="h-[420px] rounded-2xl bg-card-white border border-card-border animate-pulse" />
        </div>
      ) : threads.length === 0 || !selectedThread || !currentState ? (
        <div className="rounded-2xl bg-card-white border border-card-border px-6 py-14 text-center shadow-2xs">
          <MessageSquare className="w-8 h-8 text-sage-accent mx-auto mb-3" strokeWidth={1.6} />
          <h3 className="text-[16px] font-bold text-charcoal">
            {searchQuery.trim() ? 'No matching threads found' : 'No threads yet'}
          </h3>
          <p className="text-[13px] text-body mt-1 max-w-md mx-auto">
            {searchQuery.trim()
              ? 'Try another keyword or clear your search filter.'
              : 'Create a thread for a project, application, or research question — and connect captures whenever helpful.'}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowCreateThread(true)}
              className="px-4 py-2 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
            >
              Create a thread
            </button>
            <button
              type="button"
              onClick={onSwitchToCaptures}
              className="px-4 py-2 rounded-full bg-cream-fill text-charcoal text-xs font-semibold hover:bg-pale-teal/65 transition-colors cursor-pointer"
            >
              Browse Captures
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 lg:gap-7 items-start pt-1">
          {/* Left Sidebar Thread Switcher */}
          <aside aria-label="Your threads" className="w-full space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11.5px] font-semibold text-slate tabular-nums">
                {threads.length} {threads.length === 1 ? 'thread' : 'threads'}
              </span>
              <button
                type="button"
                onClick={() => setShowCreateThread((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New thread</span>
              </button>
            </div>

            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0 no-scrollbar lg:divide-y lg:divide-card-border/70">
              {threads.map((thread) => {
                const isSelected = thread.id === selectedThread.id;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => setSelectedThreadId(thread.id)}
                    className={`flex items-center gap-3 text-left px-3 py-2.5 transition-all cursor-pointer flex-shrink-0 min-w-[210px] lg:min-w-0 lg:w-full ${
                      isSelected
                        ? 'rounded-2xl bg-cream-fill border border-sage-accent/55 shadow-2xs'
                        : 'rounded-xl hover:bg-cream-fill/50 border border-transparent'
                    }`}
                  >
                    <ThreadIconBadge thread={thread} size="sm" />
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block text-[13.5px] leading-snug line-clamp-2 ${
                          isSelected ? 'font-bold text-charcoal' : 'font-semibold text-body'
                        }`}
                      >
                        {thread.title}
                      </span>
                      <span className="text-[11px] text-slate tabular-nums">
                        {PURPOSE_LABELS[thread.threadType]} · {thread.connectedCaptureIds.length}{' '}
                        {thread.connectedCaptureIds.length === 1 ? 'capture' : 'captures'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Thread Detail Workspace */}
          <section
            aria-label={selectedThread.title}
            className="min-w-0 lg:border-l lg:border-card-border lg:pl-7 space-y-4"
          >
            {/* Thread Detail Header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3.5 min-w-0">
                <ThreadIconBadge thread={selectedThread} size="lg" />
                <div className="min-w-0">
                  {editingMeta ? (
                    <form onSubmit={handleSaveMeta} className="space-y-2 max-w-xl">
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        placeholder="Thread title"
                        className="w-full rounded-lg border border-card-border bg-card-white px-2.5 py-1.5 text-[15px] font-bold text-charcoal focus:outline-none focus:border-primary"
                      />
                      <input
                        type="text"
                        value={draftDescription}
                        onChange={(e) => setDraftDescription(e.target.value)}
                        placeholder="Short goal or summary..."
                        className="w-full rounded-lg border border-card-border bg-card-white px-2.5 py-1 text-[13px] text-body focus:outline-none focus:border-primary"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="px-3 py-1 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMeta(false)}
                          className="px-3 py-1 rounded-lg border border-card-border text-xs font-medium text-body hover:bg-cream-fill/60 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-[19px] sm:text-[21px] font-bold text-charcoal leading-tight">
                          {selectedThread.title}
                        </h2>
                        <span className="text-[11.5px] font-medium text-slate">
                          · {PURPOSE_LABELS[selectedThread.threadType]}
                        </span>
                      </div>
                      <p className="text-[13px] sm:text-[13.5px] text-body mt-0.5 line-clamp-2 leading-relaxed">
                        {currentState.customDescription || selectedThread.purpose}
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* Status Selector + Overflow Menu */}
              <div className="flex items-center gap-2 flex-shrink-0 self-start">
                <div ref={statusMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setStatusMenuOpen((prev) => !prev)}
                    aria-expanded={statusMenuOpen}
                    aria-label="Thread status"
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${activeStatusConfig.pillBg} ${activeStatusConfig.pillText}`}
                  >
                    <span
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: activeStatusConfig.dotColor }}
                    />
                    <span>{activeStatusConfig.label}</span>
                    <ChevronDown className="w-3.5 h-3.5 opacity-80" />
                  </button>

                  {statusMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-full mt-1.5 w-44 rounded-xl bg-card-white border border-card-border shadow-lg py-1.5 z-40 animate-fade-in"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            commitState({ status: opt.id });
                            setStatusMenuOpen(false);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-charcoal hover:bg-cream-fill/70 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: opt.dotColor }}
                            />
                            <span>{opt.label}</span>
                          </span>
                          {currentState.status === opt.id && (
                            <Check className="w-3.5 h-3.5 text-primary" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div ref={overflowRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setOverflowOpen((prev) => !prev)}
                    aria-label="More thread actions"
                    aria-expanded={overflowOpen}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-body hover:bg-cream-fill transition-colors cursor-pointer"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {overflowOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-full mt-1.5 w-56 rounded-xl bg-card-white border border-card-border shadow-lg py-1.5 z-40 animate-fade-in"
                    >
                      {selectedThread.sessionId && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOverflowOpen(false);
                            onOpenChat(selectedThread.to);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-charcoal hover:bg-cream-fill/70 flex items-center gap-2 cursor-pointer"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5 text-primary" />
                          <span>Open conversation</span>
                        </button>
                      )}

                      {selectedThread.sourceUrl && (
                        <a
                          href={selectedThread.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          role="menuitem"
                          onClick={() => setOverflowOpen(false)}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-charcoal hover:bg-cream-fill/70 flex items-center gap-2"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-body" />
                          <span>Open source link</span>
                        </a>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOverflowOpen(false);
                          setDraftTitle(selectedThread.title);
                          setDraftDescription(
                            currentState.customDescription || selectedThread.purpose
                          );
                          setEditingMeta(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-charcoal hover:bg-cream-fill/70 flex items-center gap-2 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-body" />
                        <span>Edit title & purpose</span>
                      </button>

                      <div className="my-1 border-t border-card-border" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOverflowOpen(false);
                          onDeleteThread(selectedThread);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-[#B42318] hover:bg-[#FEF3F2] flex items-center gap-2 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Delete thread (keeps captures)</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Thread Sub-Tabs: Adaptive Journey | Captures (N) | Notes | Decisions | Next Steps */}
            <div
              role="tablist"
              aria-label="Thread sections"
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2"
            >
              {(
                [
                  { id: 'journey', label: journeyTabLabel, isJourney: true },
                  {
                    id: 'captures',
                    label: `Captures (${selectedThread.connectedCaptureIds.length})`,
                    icon: Folder,
                  },
                  {
                    id: 'notes',
                    label:
                      currentState.notes.length > 0
                        ? `Notes (${currentState.notes.length})`
                        : 'Notes',
                    icon: FileText,
                  },
                  {
                    id: 'decisions',
                    label:
                      currentState.decisions.length > 0
                        ? `Decisions (${currentState.decisions.length})`
                        : 'Decisions',
                    icon: CheckCircle2,
                  },
                  {
                    id: 'next_steps',
                    label:
                      currentState.nextSteps.length > 0
                        ? `Next Steps (${currentState.nextSteps.length})`
                        : 'Next Steps',
                    icon: ListTodo,
                  },
                ] as const
              ).map((tab) => {
                const active = subTab === tab.id;
                const Icon = 'icon' in tab ? tab.icon : undefined;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSubTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      active
                        ? 'rounded-t-xl rounded-b-xs bg-cream-fill text-charcoal font-semibold border-b-2 border-warm-accent'
                        : 'rounded-xl bg-card-white border border-card-border text-body font-medium hover:bg-cream-fill/60 shadow-2xs'
                    }`}
                  >
                    {'isJourney' in tab && tab.isJourney ? (
                      <svg
                        aria-hidden="true"
                        width="15"
                        height="15"
                        viewBox="0 0 16 16"
                        fill="none"
                        className="flex-shrink-0"
                      >
                        <path
                          d="M2 11C4.5 11 4.5 5 7 5C9.5 5 9.5 11 12 11C13.5 11 14 9 14.5 8"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                      </svg>
                    ) : (
                      Icon && <Icon className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} />
                    )}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Sub-Tab Content */}
            {subTab === 'journey' && retrievalBundle && (
              <JourneyCurveCanvas
                thread={selectedThread}
                linkedCaptures={retrievalBundle.captures}
                workspaceState={currentState}
                onToggleStep={handleToggleStep}
                onOpenChat={() => onOpenChat(selectedThread.to)}
              />
            )}

            {subTab === 'captures' && retrievalBundle && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate">
                    Opening a capture opens the original record; unlinking keeps the capture intact.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAttachCapture((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-cream-fill text-charcoal text-xs font-semibold hover:bg-pale-teal/65 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-primary" />
                    <span>Connect capture</span>
                  </button>
                </div>

                {showAttachCapture && (
                  <div className="rounded-2xl bg-card-white border border-card-border p-3.5 space-y-2">
                    <p className="text-xs font-semibold text-body">
                      Attach existing captures to {selectedThread.title}:
                    </p>
                    {unattachedCaptures.length === 0 ? (
                      <p className="text-xs text-slate">
                        All your captures are already connected here.
                      </p>
                    ) : (
                      <div className="max-h-44 overflow-y-auto space-y-1.5">
                        {unattachedCaptures.map((cap) => (
                          <button
                            key={cap.id}
                            type="button"
                            onClick={() => {
                              onAttachCaptureToThread(cap.id, selectedThread.id);
                              setShowAttachCapture(false);
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-cream border border-card-border hover:border-primary text-left flex items-center justify-between gap-2 text-xs cursor-pointer"
                          >
                            <span className="font-semibold text-charcoal truncate">
                              {cap.title}
                            </span>
                            <span className="text-[11px] text-slate capitalize flex-shrink-0">
                              {cap.captureType}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {retrievalBundle.captures.length === 0 ? (
                  <div className="rounded-2xl bg-card-white border border-card-border px-5 py-10 text-center">
                    <Folder className="w-7 h-7 text-sage-accent mx-auto mb-2" />
                    <p className="text-[14px] font-semibold text-charcoal">
                      No captures connected to this thread yet
                    </p>
                    <p className="text-[12.5px] text-body mt-1">
                      Connect existing captures above or browse your Captures timeline.
                    </p>
                  </div>
                ) : (
                  retrievalBundle.captures.map((cap) => {
                    const timelineItem = timelineItemsById.get(cap.id);
                    if (!timelineItem) return null;
                    return (
                      <div key={cap.id} className="space-y-1">
                        <CaptureTimelineCard
                          item={timelineItem}
                          isBookmarked={bookmarkedIds.has(cap.id)}
                          onOpen={() => onOpenCaptureDetail(cap.id)}
                          onOpenConversation={(entry) => onOpenChat(entry.to)}
                          onToggleBookmark={onToggleBookmark}
                          onArchive={onArchiveCapture}
                        />
                        <div className="flex justify-end pr-2">
                          <button
                            type="button"
                            onClick={() =>
                              onDetachCaptureFromThread(cap.id, selectedThread.id)
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate hover:text-[#B42318] cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>Remove from thread</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {subTab === 'notes' && (
              <div className="space-y-4 pt-1">
                <form
                  onSubmit={handleAddNote}
                  className="rounded-2xl bg-card-white border border-card-border p-4 shadow-2xs space-y-2.5"
                >
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note heading (optional)"
                    className="w-full bg-transparent text-[13.5px] font-semibold text-charcoal placeholder:text-slate focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Jot down context, findings, or takeaways for this thread..."
                    className="w-full resize-none bg-transparent text-[13px] text-body placeholder:text-slate focus:outline-none leading-relaxed"
                  />
                  <div className="flex justify-end pt-1 border-t border-card-border">
                    <button
                      type="submit"
                      disabled={!noteBody.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save note</span>
                    </button>
                  </div>
                </form>

                {currentState.notes.length === 0 ? (
                  <p className="text-[13px] text-slate px-1">
                    No notes saved for this thread yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {currentState.notes.map((n) => (
                      <article
                        key={n.id}
                        className="rounded-2xl bg-card-white border border-card-border px-4 py-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <h4 className="text-[14px] font-bold text-charcoal">{n.title}</h4>
                          <p className="text-[13px] text-body mt-1 whitespace-pre-wrap leading-relaxed">
                            {n.body}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(n.id)}
                          aria-label="Delete note"
                          className="p-1.5 rounded-lg text-slate hover:text-[#B42318] hover:bg-[#FEF3F2] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}

            {subTab === 'decisions' && (
              <div className="space-y-4 pt-1">
                <form
                  onSubmit={handleAddDecision}
                  className="rounded-2xl bg-card-white border border-card-border p-4 shadow-2xs space-y-2"
                >
                  <input
                    type="text"
                    value={decisionTitle}
                    onChange={(e) => setDecisionTitle(e.target.value)}
                    placeholder="Record a decision (e.g. Focus on Track A grant)"
                    className="w-full bg-transparent text-[13.5px] font-semibold text-charcoal placeholder:text-slate focus:outline-none"
                  />
                  <input
                    type="text"
                    value={decisionRationale}
                    onChange={(e) => setDecisionRationale(e.target.value)}
                    placeholder="Why this makes sense or conditions to revisit..."
                    className="w-full bg-transparent text-[12.5px] text-body placeholder:text-slate focus:outline-none"
                  />
                  <div className="flex justify-end pt-1.5 border-t border-card-border">
                    <button
                      type="submit"
                      disabled={!decisionTitle.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Log decision</span>
                    </button>
                  </div>
                </form>

                {currentState.decisions.length === 0 ? (
                  <p className="text-[13px] text-slate px-1">
                    No decisions recorded yet. Log choices and rationale as you evaluate options.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {currentState.decisions.map((d) => {
                      const badge =
                        d.outcome === 'decided'
                          ? 'bg-[#E5F3FC] text-[#004B9E]'
                          : d.outcome === 'revisit'
                            ? 'bg-[#FDF0E2] text-[#9E6122]'
                            : 'bg-[#E9F2FC] text-[#1D548C]';
                      return (
                        <article
                          key={d.id}
                          className="rounded-2xl bg-card-white border border-card-border px-4 py-3 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-[14px] font-bold text-charcoal">{d.title}</h4>
                              <button
                                type="button"
                                onClick={() => handleCycleDecisionOutcome(d.id)}
                                title="Click to change status"
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize cursor-pointer ${badge}`}
                              >
                                {d.outcome}
                              </button>
                            </div>
                            {d.rationale && (
                              <p className="text-[12.5px] text-body mt-1 leading-relaxed">
                                {d.rationale}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteDecision(d.id)}
                            aria-label="Delete decision"
                            className="p-1.5 rounded-lg text-slate hover:text-[#B42318] hover:bg-[#FEF3F2] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {subTab === 'next_steps' && (
              <div className="space-y-4 pt-1">
                <form
                  onSubmit={handleAddNextStep}
                  className="flex items-center gap-2 rounded-2xl bg-card-white border border-card-border px-3.5 py-2.5 shadow-2xs"
                >
                  <Plus className="w-4 h-4 text-primary flex-shrink-0" />
                  <input
                    type="text"
                    value={nextStepLabel}
                    onChange={(e) => setNextStepLabel(e.target.value)}
                    placeholder="Add a next step for this thread..."
                    className="flex-1 min-w-0 bg-transparent text-[13.5px] text-charcoal placeholder:text-slate focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!nextStepLabel.trim()}
                    className="px-3.5 py-1.5 rounded-full bg-cream-fill text-charcoal text-xs font-semibold disabled:opacity-45 hover:bg-pale-teal/65 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Add step
                  </button>
                </form>

                {currentState.nextSteps.length === 0 ? (
                  <div className="rounded-2xl bg-card-white border border-card-border px-5 py-8 text-center">
                    <Sparkles className="w-6 h-6 text-warm-accent mx-auto mb-2" />
                    <p className="text-[13.5px] font-semibold text-charcoal">
                      No next steps queued yet
                    </p>
                    <p className="text-[12.5px] text-body mt-1">
                      Add concrete tasks above as you move this thread forward.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-card-white border border-card-border divide-y divide-card-border">
                    {currentState.nextSteps.map((step) => (
                      <div
                        key={step.id}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleNextStep(step.id)}
                          className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 border transition-colors ${
                              step.completed
                                ? 'bg-primary border-primary text-white'
                                : 'bg-card-white border-slate'
                            }`}
                          >
                            {step.completed && <Check className="w-3 h-3" strokeWidth={2.75} />}
                          </span>
                          <span
                            className={`text-[13.5px] leading-snug ${
                              step.completed
                                ? 'line-through text-slate'
                                : 'text-charcoal font-medium'
                            }`}
                          >
                            {step.label}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteNextStep(step.id)}
                          aria-label="Remove step"
                          className="p-1.5 rounded-lg text-slate hover:text-[#B42318] hover:bg-[#FEF3F2] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Grounded Cross-Record Question Bar (retrieves across Captures, Notes, Decisions, Next Steps & Conversations) */}
            <div className="pt-2 border-t border-card-border space-y-2.5">
              <form
                onSubmit={handleAskAcrossThread}
                className="flex items-center gap-2 rounded-full bg-card-white border border-card-border px-4 py-2 shadow-2xs focus-within:border-primary/60"
              >
                <PaperAirplaneIcon className="w-4 h-4 text-warm-accent flex-shrink-0" />
                <input
                  type="text"
                  value={askQuestion}
                  onChange={(e) => setAskQuestion(e.target.value)}
                  placeholder={`Ask across ${selectedThread.title} (captures, notes, decisions)...`}
                  className="flex-1 min-w-0 bg-transparent text-[13px] text-charcoal placeholder:text-slate focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={askLoading || !askQuestion.trim()}
                  aria-label="Ask across thread context"
                  className="w-7 h-7 rounded-full bg-primary hover:bg-primary-hover text-white flex items-center justify-center disabled:opacity-40 transition-colors cursor-pointer flex-shrink-0"
                >
                  {askLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                </button>
              </form>

              {askAnswer && (
                <div className="rounded-2xl bg-card-white border border-card-border p-4 space-y-2.5">
                  <p className="text-[13px] text-charcoal leading-relaxed whitespace-pre-wrap">
                    {askAnswer.text}
                  </p>
                  {askAnswer.sources.length > 0 && (
                    <div className="pt-2 border-t border-card-border flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate mr-1">
                        Sources checked:
                      </span>
                      {askAnswer.sources.map((src, i) =>
                        src.captureId ? (
                          <button
                            key={`${src.captureId}-${i}`}
                            type="button"
                            onClick={() => onOpenCaptureDetail(src.captureId!)}
                            className="px-2 py-0.5 rounded-full bg-cream-fill/60 border border-card-border text-[11px] font-medium text-charcoal hover:border-primary cursor-pointer"
                          >
                            {src.label} ({src.kind})
                          </button>
                        ) : (
                          <span
                            key={`src-${i}`}
                            className="px-2 py-0.5 rounded-full bg-[#E9EEE8] text-[11px] text-body"
                          >
                            {src.label} ({src.kind})
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
