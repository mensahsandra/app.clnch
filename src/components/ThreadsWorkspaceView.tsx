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
} from 'lucide-react';
import CaptureTimelineCard, { type TimelineCaptureItem } from './CaptureTimelineCard';
import type { ApplicationSession, InquiryStage, Opportunity } from '../types';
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
import { updateSessionStage, updateSessionTitle } from '../services/sessionService';

export interface ThreadWorkspaceItem {
  id: string;
  title: string;
  description: string;
  org?: string;
  category?: string;
  sourceUrl?: string;
  domain?: string;
  sessionId?: string;
  opportunityId?: string;
  stage?: InquiryStage;
  opportunityStatus?: string;
  requirements?: string[];
  updatedAtMs: number;
  to: string;
  linkedCaptures: TimelineCaptureItem[];
  monogram?: string;
  badgeStyle: 'maroon' | 'layers' | 'grad' | 'leaf' | 'briefcase' | 'compass';
}

type ThreadDetailSubTab = 'journey' | 'captures' | 'notes' | 'decisions' | 'next_steps';

interface ThreadsWorkspaceViewProps {
  userId?: string | null;
  threads: ThreadWorkspaceItem[];
  loading: boolean;
  searchQuery: string;
  bookmarkedIds: Set<string>;
  onOpenCapture: (item: TimelineCaptureItem) => void;
  onToggleBookmark: (id: string) => void;
  onArchiveCapture: (item: TimelineCaptureItem) => void;
  onOpenChat: (path: string) => void;
  onArchiveThread: (thread: ThreadWorkspaceItem) => void;
  onThreadRenamed?: (thread: ThreadWorkspaceItem, newTitle: string) => void;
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

function ThreadIconBadge({
  thread,
  size = 'sm',
}: {
  thread: ThreadWorkspaceItem;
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
  thread: ThreadWorkspaceItem;
  workspaceState: ThreadWorkspaceState;
  onToggleStep: (stepNumber: number) => void;
  onOpenChat: () => void;
}

function JourneyCurveCanvas({
  thread,
  workspaceState,
  onToggleStep,
  onOpenChat,
}: JourneyCurveCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stepCircleRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [svgSize, setSvgSize] = useState({ width: 700, height: 440 });
  const [points, setPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [isDesktop, setIsDesktop] = useState(true);

  const isApplicationLike = Boolean(
    thread.opportunityId ||
      /grant|fellowship|scholarship|application|accelerator|award|apply/i.test(
        `${thread.title} ${thread.category || ''}`
      )
  );

  const shortBadgeText = useMemo(() => {
    if (thread.monogram) return thread.monogram;
    const words = thread.title.split(/\s+/).filter(Boolean);
    if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
    return words
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
  }, [thread.monogram, thread.title]);

  const docCapture = thread.linkedCaptures.find((c) => c.captureType === 'document');
  const noteCapture = thread.linkedCaptures.find((c) => c.captureType === 'note');

  const steps = useMemo(
    () => [
      {
        num: 1,
        code: '01',
        title: 'Discover & Understand',
        desc: isApplicationLike
          ? `Learn about ${thread.org || thread.title}, focus areas and eligibility.`
          : 'Explore context, scope, and core questions around this thread.',
      },
      {
        num: 2,
        code: '02',
        title: 'Gather & Prepare',
        desc: isApplicationLike
          ? 'Collect requirements, examples and prepare application materials.'
          : 'Bring together key links, documents, and supporting notes.',
      },
      {
        num: 3,
        code: '03',
        title: isApplicationLike ? 'Apply' : 'Synthesize & Act',
        desc: isApplicationLike
          ? 'Complete and submit the application.'
          : 'Turn captured research into a clear decision or deliverable.',
      },
      {
        num: 4,
        code: '04',
        title: 'Follow Up',
        desc: 'Track status and respond if further information is needed.',
      },
    ],
    [isApplicationLike, thread.org, thread.title]
  );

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

  // Build sweeping organic S-curve path matching the reference screenshot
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
    <div ref={containerRef} className="relative pt-3 pb-6 min-h-[420px] select-none">
      {/* Continuous Dashed S-Curve SVG Layer */}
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
            stroke="#EA894E"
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
                fill="#FFFDF9"
                stroke="#EB6E2D"
                strokeWidth="1.55"
                strokeLinejoin="round"
              />
              <path
                d="M8.2 10.6L16 2"
                stroke="#EB6E2D"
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
                stroke="#EB6E2D"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <line
                x1="2"
                y1="10"
                x2="12"
                y2="11"
                stroke="#EB6E2D"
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

          // Match exact staggered desktop alignment from reference image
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
              {/* Left side decorative anchor on Step 02 (tilted PDF/Note tiles) and Step 04 (Bell tile) */}
              {idx === 1 && (
                <div
                  aria-hidden="true"
                  className="hidden md:flex items-center -ml-28 mr-1 flex-shrink-0 pointer-events-none"
                >
                  <div className="w-11 h-14 rounded-xl bg-[#FFFCF7] border border-[#EAE1D3] shadow-sm -rotate-6 flex flex-col items-center justify-center p-1.5">
                    <div className="w-6 h-1 rounded bg-[#E6DED0] mb-1" />
                    <span className="px-1.5 py-0.5 rounded bg-[#D92D20] text-white text-[8px] font-bold tracking-wider">
                      {docCapture?.fileType?.slice(0, 4) || 'PDF'}
                    </span>
                    <div className="w-6 h-1 rounded bg-[#EFE8DC] mt-1" />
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
                  className="hidden md:flex items-center justify-center w-14 h-14 -ml-20 mr-1 rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] shadow-sm flex-shrink-0 pointer-events-none"
                >
                  <Bell className="w-5 h-5 text-[#5C4641]" strokeWidth={1.65} />
                </div>
              )}

              {/* Step Pill/Card Surface */}
              <div
                className={`group flex-1 rounded-2xl border px-4 py-3.5 transition-all bg-[#FFFCF7]/95 backdrop-blur-xs ${
                  isActive
                    ? 'border-[#F2C3A3] shadow-[0_6px_18px_rgba(235,110,45,0.08)]'
                    : 'border-[#EDE4D7] shadow-[0_2px_10px_rgba(46,20,18,0.035)] hover:border-[#DEC9B3]'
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
                        ? 'bg-[#3C9A1E] text-white shadow-xs'
                        : isActive
                          ? 'bg-[#FFF7F1] border-[2.5px] border-[#EB6E2D] shadow-xs'
                          : 'bg-[#FFFCF7] border-[1.75px] border-[#8E7A74]/70 hover:border-[#EB6E2D]'
                    }`}
                  >
                    {isCompleted && <Check className="w-3.5 h-3.5" strokeWidth={2.75} />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-[14px] sm:text-[14.5px] font-bold text-[#2E1412] leading-snug">
                        <span className="text-[#8E7A74] font-semibold mr-2 tabular-nums">
                          {step.code}
                        </span>
                        {step.title}
                      </h4>
                      {isActive && (
                        <button
                          type="button"
                          onClick={onOpenChat}
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#D25F21] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>Continue</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <p className="text-[12.5px] text-[#6B5650] mt-0.5 leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                </div>
              </div>

              {/* Right side decorative anchor on Step 01 (Monogram + Card) and Step 03 (Laptop Check) */}
              {idx === 0 && (
                <div
                  aria-hidden="true"
                  className="hidden md:flex items-center ml-1 flex-shrink-0 pointer-events-none"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#181615] text-[#FFFDF9] font-bold text-[11px] flex items-center justify-center -rotate-6 shadow-md z-10">
                    {shortBadgeText}
                  </div>
                  <div className="w-14 h-12 -ml-2 rounded-xl bg-[#FFFCF7] border border-[#E4DBCC] shadow-sm rotate-6 p-1.5 flex flex-col justify-between overflow-hidden">
                    <div className="h-2.5 w-full rounded bg-[#DCE8F2]" />
                    <div className="space-y-1">
                      <div className="h-1 w-4/5 rounded bg-[#D7CFC1]" />
                      <div className="h-1 w-3/5 rounded bg-[#E7E0D4]" />
                    </div>
                  </div>
                </div>
              )}

              {idx === 2 && (
                <div
                  aria-hidden="true"
                  className="hidden md:flex flex-col items-center ml-1 flex-shrink-0 pointer-events-none -rotate-6"
                >
                  <div className="w-14 h-10 rounded-lg border-2 border-[#6B6661] bg-[#FFFCF7] flex items-center justify-center shadow-xs">
                    <Check className="w-4 h-4 text-[#4A443F]" strokeWidth={2} />
                  </div>
                  <div className="w-16 h-1.5 rounded-b bg-[#8A827A] mt-0.5" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function deriveThreadsFromRecords(
  sessions: ApplicationSession[],
  opportunities: Opportunity[],
  allCaptures: TimelineCaptureItem[],
  archivedIds: Set<string>
): ThreadWorkspaceItem[] {
  const oppById = new Map<string, Opportunity>(opportunities.map((o) => [o.id, o]));
  const consumedOppIds = new Set<string>();
  const results: ThreadWorkspaceItem[] = [];

  const pickBadgeStyle = (
    text: string,
    category?: string
  ): { style: ThreadWorkspaceItem['badgeStyle']; monogram?: string } => {
    const combined = `${text} ${category || ''}`.toLowerCase();
    if (/16vc|founder|vc|grant|seed|fellowship|yc/i.test(combined)) {
      const words = text.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/);
      const first = words[0] || '';
      const monogram =
        first.length <= 5 && first.length >= 2
          ? first.toUpperCase()
          : words
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() || '')
              .join('') || 'TH';
      return { style: 'maroon', monogram };
    }
    if (/stanford|university|college|school|academic|scholarship|admissions/i.test(combined)) {
      return { style: 'grad' };
    }
    if (/energy|climate|green|research|sustainab|bio|infra/i.test(combined)) {
      return { style: 'leaf' };
    }
    if (/job|career|internship|role|hiring|work/i.test(combined)) {
      return { style: 'briefcase' };
    }
    if (/grid|product|system|stack|app|project|lab/i.test(combined)) {
      return { style: 'layers' };
    }
    return { style: 'compass' };
  };

  for (const sess of sessions) {
    if (sess.status === 'archived') continue;
    if (archivedIds.has(`sess-${sess.id}`)) continue;

    const linkedOpp = sess.opportunity_id ? oppById.get(sess.opportunity_id) : undefined;
    if (linkedOpp) consumedOppIds.add(linkedOpp.id);

    const title = linkedOpp?.title || sess.opportunity_title || 'Untitled Thread';
    const description =
      linkedOpp?.description ||
      sess.inquiry_query ||
      sess.last_message_preview ||
      (sess.opportunity_org ? `Working thread with ${sess.opportunity_org}.` : 'Active pursuit and context.');
    const linkedCaptures = allCaptures.filter(
      (c) =>
        c.rawEntityId === sess.id ||
        (linkedOpp && c.rawEntityId === linkedOpp.id) ||
        (c.threadLabel && c.threadLabel.toLowerCase() === title.toLowerCase())
    );
    const badge = pickBadgeStyle(`${title} ${sess.opportunity_org || ''}`, linkedOpp?.category);
    const ts = Date.parse(sess.last_active_at || sess.created_at || '') || Date.now();

    results.push({
      id: `sess-${sess.id}`,
      title,
      description,
      org: linkedOpp?.org || sess.opportunity_org,
      category: linkedOpp?.category,
      sourceUrl: sess.opportunity_link || linkedOpp?.link,
      sessionId: sess.id,
      opportunityId: linkedOpp?.id,
      stage: sess.current_stage,
      opportunityStatus: linkedOpp?.status,
      requirements: linkedOpp?.requirements,
      updatedAtMs: ts,
      to: `/chat/${sess.id}`,
      linkedCaptures,
      monogram: badge.monogram,
      badgeStyle: badge.style,
    });
  }

  for (const opp of opportunities) {
    if (opp.archived || opp.status === 'archived') continue;
    if (consumedOppIds.has(opp.id)) continue;
    if (archivedIds.has(`opp-${opp.id}`)) continue;

    const badge = pickBadgeStyle(`${opp.title} ${opp.org || ''}`, opp.category);
    const linkedCaptures = allCaptures.filter(
      (c) =>
        c.rawEntityId === opp.id ||
        (c.threadLabel && c.threadLabel.toLowerCase() === opp.title.toLowerCase())
    );
    const ts = Date.parse(opp.createdAt || '') || Date.now();

    results.push({
      id: `opp-${opp.id}`,
      title: opp.title,
      description:
        opp.description ||
        (opp.org ? `Research, prepare and act on ${opp.org}.` : 'Saved pursuit and context.'),
      org: opp.org,
      category: opp.category,
      sourceUrl: opp.link || opp.application_url,
      opportunityId: opp.id,
      opportunityStatus: opp.status,
      requirements: opp.requirements,
      updatedAtMs: ts,
      to: `/found?q=${encodeURIComponent(opp.title)}`,
      linkedCaptures,
      monogram: badge.monogram,
      badgeStyle: badge.style,
    });
  }

  return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export default function ThreadsWorkspaceView({
  userId,
  threads,
  loading,
  searchQuery,
  bookmarkedIds,
  onOpenCapture,
  onToggleBookmark,
  onArchiveCapture,
  onOpenChat,
  onArchiveThread,
  onThreadRenamed,
  onSwitchToCaptures,
}: ThreadsWorkspaceViewProps) {
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<ThreadDetailSubTab>('journey');
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');

  // Form states for Notes, Decisions, Next Steps
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [decisionTitle, setDecisionTitle] = useState('');
  const [decisionRationale, setDecisionRationale] = useState('');
  const [nextStepLabel, setNextStepLabel] = useState('');

  const [workspaceMap, setWorkspaceMap] = useState<Record<string, ThreadWorkspaceState>>({});

  const statusMenuRef = useRef<HTMLDivElement>(null);
  const overflowRef = useRef<HTMLDivElement>(null);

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

  // Hydrate selected thread state cleanly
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

  useEffect(() => {
    setStatusMenuOpen(false);
    setOverflowOpen(false);
    setEditingMeta(false);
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

  const activeStatusConfig =
    STATUS_OPTIONS.find((s) => s.id === (currentState?.status || 'in_progress')) ||
    STATUS_OPTIONS[1];

  return (
    <div className="space-y-4">
      {/* Editorial Tagline + Dashed Paper Plane Flourish */}
      <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#EDE4D7]">
        <p className="font-editorial italic text-[14.5px] sm:text-[15.5px] text-[#3B211E] leading-snug">
          The pursuits, goals and questions you&apos;re working on — with the right context to move forward.
        </p>

        <svg
          aria-hidden="true"
          width="110"
          height="26"
          viewBox="0 0 110 26"
          className="hidden sm:block flex-shrink-0 text-[#EB6E2D]"
          fill="none"
        >
          <path
            d="M2 18C26 21 52 10 82 15"
            stroke="#EA894E"
            strokeWidth="1.4"
            strokeDasharray="3.5 3.5"
            strokeLinecap="round"
            opacity="0.75"
          />
          <g transform="translate(86, 3) rotate(-6)">
            <path
              d="M1 9L17 2L11.5 17L8.6 11.4L1 9Z"
              fill="#FFFDF9"
              stroke="#EB6E2D"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d="M8.6 11.4L17 2"
              stroke="#EB6E2D"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 pt-2">
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-14 rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] animate-pulse"
              />
            ))}
          </div>
          <div className="h-[420px] rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] animate-pulse" />
        </div>
      ) : threads.length === 0 || !selectedThread || !currentState ? (
        <div className="rounded-2xl bg-[#FFFCF7] border border-[#E7DEC9] px-6 py-14 text-center shadow-2xs">
          <MessageSquare className="w-8 h-8 text-[#8E7A74]/60 mx-auto mb-3" strokeWidth={1.6} />
          <h3 className="text-[16px] font-bold text-[#2E1412]">
            {searchQuery.trim() ? 'No matching threads found' : 'No threads yet'}
          </h3>
          <p className="text-[13px] text-[#6B5650] mt-1 max-w-md mx-auto">
            {searchQuery.trim()
              ? 'Try another keyword or clear your search filter.'
              : 'Every saved opportunity or conversation creates a thread you can track from discovery to follow-up.'}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onSwitchToCaptures}
              className="px-4 py-2 rounded-full bg-[#FCE7D6] text-[#C65214] text-xs font-semibold hover:bg-[#F8D8BF] transition-colors cursor-pointer"
            >
              Browse Captures
            </button>
            <button
              type="button"
              onClick={() => onOpenChat('/chat')}
              className="px-4 py-2 rounded-full bg-[#FFFCF7] border border-[#E5DDD0] text-[#2E1412] text-xs font-semibold hover:bg-[#F5EFE4] transition-colors cursor-pointer"
            >
              Start a conversation
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 lg:gap-7 items-start pt-1">
          {/* Left Sidebar Thread Switcher */}
          <aside aria-label="Your threads" className="w-full">
            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0 no-scrollbar lg:divide-y lg:divide-[#EFE6D8]/70">
              {threads.map((thread) => {
                const isSelected = thread.id === selectedThread.id;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => setSelectedThreadId(thread.id)}
                    className={`flex items-center gap-3 text-left px-3 py-2.5 transition-all cursor-pointer flex-shrink-0 min-w-[210px] lg:min-w-0 lg:w-full ${
                      isSelected
                        ? 'rounded-2xl bg-[#FCE7D6]/85 border border-[#F5D2B4]/75 shadow-[0_1px_6px_rgba(235,110,45,0.08)]'
                        : 'rounded-xl hover:bg-[#F5EFE4]/80 border border-transparent'
                    }`}
                  >
                    <ThreadIconBadge thread={thread} size="sm" />
                    <span
                      className={`text-[13.5px] leading-snug line-clamp-2 ${
                        isSelected ? 'font-bold text-[#2E1412]' : 'font-semibold text-[#3C2522]'
                      }`}
                    >
                      {thread.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Thread Detail Workspace */}
          <section
            aria-label={selectedThread.title}
            className="min-w-0 lg:border-l lg:border-[#EDE4D7] lg:pl-7"
          >
            {/* Thread Detail Header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4">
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
                        className="w-full rounded-lg border border-[#DECBB6] bg-[#FFFCF7] px-2.5 py-1.5 text-[15px] font-bold text-[#2E1412] focus:outline-none focus:border-[#EB6E2D]"
                      />
                      <input
                        type="text"
                        value={draftDescription}
                        onChange={(e) => setDraftDescription(e.target.value)}
                        placeholder="Short goal or summary..."
                        className="w-full rounded-lg border border-[#DECBB6] bg-[#FFFCF7] px-2.5 py-1 text-[13px] text-[#6B5650] focus:outline-none focus:border-[#EB6E2D]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="px-3 py-1 rounded-lg bg-[#EB6E2D] text-white text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMeta(false)}
                          className="px-3 py-1 rounded-lg border border-[#E5DDD0] text-xs font-medium text-[#5C4641] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <h2 className="text-[19px] sm:text-[21px] font-bold text-[#2E1412] leading-tight">
                        {selectedThread.title}
                      </h2>
                      <p className="text-[13px] sm:text-[13.5px] text-[#6B5650] mt-0.5 line-clamp-2 leading-relaxed">
                        {currentState.customDescription || selectedThread.description}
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
                      className="absolute right-0 top-full mt-1.5 w-44 rounded-xl bg-[#FFFCF7] border border-[#E6DDD0] shadow-lg py-1.5 z-40 animate-fade-in"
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
                          className="w-full px-3 py-2 text-left text-xs font-medium text-[#2E1412] hover:bg-[#F5EFE4] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: opt.dotColor }}
                            />
                            <span>{opt.label}</span>
                          </span>
                          {currentState.status === opt.id && (
                            <Check className="w-3.5 h-3.5 text-[#EB6E2D]" />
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
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[#5C4641] hover:bg-[#EFE6D8] transition-colors cursor-pointer"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {overflowOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-full mt-1.5 w-52 rounded-xl bg-[#FFFCF7] border border-[#E6DDD0] shadow-lg py-1.5 z-40 animate-fade-in"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOverflowOpen(false);
                          onOpenChat(selectedThread.to);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-[#2E1412] hover:bg-[#F5EFE4] flex items-center gap-2 cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#EB6E2D]" />
                        <span>Open conversation</span>
                      </button>

                      {selectedThread.sourceUrl && (
                        <a
                          href={selectedThread.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          role="menuitem"
                          onClick={() => setOverflowOpen(false)}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-[#2E1412] hover:bg-[#F5EFE4] flex items-center gap-2"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-[#5C4641]" />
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
                            currentState.customDescription || selectedThread.description
                          );
                          setEditingMeta(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-[#2E1412] hover:bg-[#F5EFE4] flex items-center gap-2 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#5C4641]" />
                        <span>Edit title & goal</span>
                      </button>

                      <div className="my-1 border-t border-[#EFE7DA]" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOverflowOpen(false);
                          onArchiveThread(selectedThread);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-[#9A3224] hover:bg-[#FCEEEA] flex items-center gap-2 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Archive thread</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Thread Sub-Tabs: Journey | Captures (N) | Notes | Decisions | Next Steps */}
            <div
              role="tablist"
              aria-label="Thread sections"
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2 mb-3"
            >
              {(
                [
                  { id: 'journey', label: 'Journey', isJourney: true },
                  {
                    id: 'captures',
                    label: `Captures (${selectedThread.linkedCaptures.length})`,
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
                        ? 'rounded-t-xl rounded-b-xs bg-[#FCE7D6]/85 text-[#D25F21] font-semibold border-b-2 border-[#EB6E2D]'
                        : 'rounded-xl bg-[#FFFCF7] border border-[#EAE1D3] text-[#2E1412] font-medium hover:bg-[#F5EFE4] shadow-[0_1px_2px_rgba(46,20,18,0.03)]'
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
            {subTab === 'journey' && (
              <JourneyCurveCanvas
                thread={selectedThread}
                workspaceState={currentState}
                onToggleStep={handleToggleStep}
                onOpenChat={() => onOpenChat(selectedThread.to)}
              />
            )}

            {subTab === 'captures' && (
              <div className="space-y-3 pt-1">
                {selectedThread.linkedCaptures.length === 0 ? (
                  <div className="rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] px-5 py-10 text-center">
                    <Folder className="w-7 h-7 text-[#8E7A74]/70 mx-auto mb-2" />
                    <p className="text-[14px] font-semibold text-[#2E1412]">
                      No captures linked to this thread yet
                    </p>
                    <p className="text-[12.5px] text-[#6B5650] mt-1">
                      Open the conversation or capture links, documents, and notes from the + button.
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenChat(selectedThread.to)}
                      className="mt-3 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#FCE7D6] text-[#C65214] text-xs font-semibold hover:bg-[#F8D8BF] transition-colors cursor-pointer"
                    >
                      <span>Open thread chat</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  selectedThread.linkedCaptures.map((item) => (
                    <CaptureTimelineCard
                      key={item.id}
                      item={item}
                      isBookmarked={bookmarkedIds.has(item.id)}
                      onOpen={onOpenCapture}
                      onToggleBookmark={onToggleBookmark}
                      onArchive={onArchiveCapture}
                    />
                  ))
                )}
              </div>
            )}

            {subTab === 'notes' && (
              <div className="space-y-4 pt-1">
                <form
                  onSubmit={handleAddNote}
                  className="rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] p-4 shadow-[0_1px_6px_rgba(46,20,18,0.03)] space-y-2.5"
                >
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note heading (optional)"
                    className="w-full bg-transparent text-[13.5px] font-semibold text-[#2E1412] placeholder:text-[#9A857E] focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Jot down context, eligibility notes, or takeaways for this thread..."
                    className="w-full resize-none bg-transparent text-[13px] text-[#4A3531] placeholder:text-[#9A857E] focus:outline-none leading-relaxed"
                  />
                  <div className="flex justify-end pt-1 border-t border-[#F2EAE0]">
                    <button
                      type="submit"
                      disabled={!noteBody.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#EB6E2D] text-white text-xs font-semibold disabled:opacity-45 hover:bg-[#D85F20] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save note</span>
                    </button>
                  </div>
                </form>

                {currentState.notes.length === 0 ? (
                  <p className="text-[13px] text-[#7D6660] px-1">
                    No notes saved for this thread yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {currentState.notes.map((n) => (
                      <article
                        key={n.id}
                        className="rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] px-4 py-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <h4 className="text-[14px] font-bold text-[#2E1412]">{n.title}</h4>
                          <p className="text-[13px] text-[#5C4641] mt-1 whitespace-pre-wrap leading-relaxed">
                            {n.body}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(n.id)}
                          aria-label="Delete note"
                          className="p-1.5 rounded-lg text-[#8E7A74] hover:text-[#9A3224] hover:bg-[#FCEEEA] transition-colors cursor-pointer"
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
                  className="rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] p-4 shadow-[0_1px_6px_rgba(46,20,18,0.03)] space-y-2"
                >
                  <input
                    type="text"
                    value={decisionTitle}
                    onChange={(e) => setDecisionTitle(e.target.value)}
                    placeholder="Record a decision (e.g. Target Fellowship Track A)"
                    className="w-full bg-transparent text-[13.5px] font-semibold text-[#2E1412] placeholder:text-[#9A857E] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={decisionRationale}
                    onChange={(e) => setDecisionRationale(e.target.value)}
                    placeholder="Why this makes sense or conditions to revisit..."
                    className="w-full bg-transparent text-[12.5px] text-[#5C4641] placeholder:text-[#9A857E] focus:outline-none"
                  />
                  <div className="flex justify-end pt-1.5 border-t border-[#F2EAE0]">
                    <button
                      type="submit"
                      disabled={!decisionTitle.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#EB6E2D] text-white text-xs font-semibold disabled:opacity-45 hover:bg-[#D85F20] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Log decision</span>
                    </button>
                  </div>
                </form>

                {currentState.decisions.length === 0 ? (
                  <p className="text-[13px] text-[#7D6660] px-1">
                    No decisions recorded yet. Log choices and rationale as you evaluate options.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {currentState.decisions.map((d) => {
                      const badge =
                        d.outcome === 'decided'
                          ? 'bg-[#E8F5EB] text-[#215E31]'
                          : d.outcome === 'revisit'
                            ? 'bg-[#FBF0D9] text-[#8B4B12]'
                            : 'bg-[#E9F2FC] text-[#1D548C]';
                      return (
                        <article
                          key={d.id}
                          className="rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] px-4 py-3 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-[14px] font-bold text-[#2E1412]">{d.title}</h4>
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
                              <p className="text-[12.5px] text-[#6B5650] mt-1 leading-relaxed">
                                {d.rationale}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteDecision(d.id)}
                            aria-label="Delete decision"
                            className="p-1.5 rounded-lg text-[#8E7A74] hover:text-[#9A3224] hover:bg-[#FCEEEA] transition-colors cursor-pointer"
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
                  className="flex items-center gap-2 rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] px-3.5 py-2.5 shadow-[0_1px_6px_rgba(46,20,18,0.03)]"
                >
                  <Plus className="w-4 h-4 text-[#EB6E2D] flex-shrink-0" />
                  <input
                    type="text"
                    value={nextStepLabel}
                    onChange={(e) => setNextStepLabel(e.target.value)}
                    placeholder="Add a next step for this thread..."
                    className="flex-1 min-w-0 bg-transparent text-[13.5px] text-[#2E1412] placeholder:text-[#9A857E] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!nextStepLabel.trim()}
                    className="px-3.5 py-1.5 rounded-full bg-[#FCE7D6] text-[#C65214] text-xs font-semibold disabled:opacity-45 hover:bg-[#F7D7BC] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Add step
                  </button>
                </form>

                {currentState.nextSteps.length === 0 ? (
                  <div className="rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] px-5 py-8 text-center">
                    <Sparkles className="w-6 h-6 text-[#EB6E2D]/70 mx-auto mb-2" />
                    <p className="text-[13.5px] font-semibold text-[#2E1412]">
                      No next steps queued yet
                    </p>
                    <p className="text-[12.5px] text-[#6B5650] mt-1">
                      Add concrete tasks above or continue in chat to draft an action plan.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#FFFCF7] border border-[#EAE1D3] divide-y divide-[#F2EAE0]">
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
                                ? 'bg-[#3C9A1E] border-[#3C9A1E] text-white'
                                : 'bg-[#FFFCF7] border-[#9A857E]'
                            }`}
                          >
                            {step.completed && <Check className="w-3 h-3" strokeWidth={2.75} />}
                          </span>
                          <span
                            className={`text-[13.5px] leading-snug ${
                              step.completed
                                ? 'line-through text-[#9A857E]'
                                : 'text-[#2E1412] font-medium'
                            }`}
                          >
                            {step.label}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteNextStep(step.id)}
                          aria-label="Remove step"
                          className="p-1.5 rounded-lg text-[#8E7A74] hover:text-[#9A3224] hover:bg-[#FCEEEA] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
