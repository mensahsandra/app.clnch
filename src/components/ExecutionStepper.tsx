import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  ChevronRight,
  Check,
  AlertTriangle,
  X,
  ExternalLink,
  Play,
  Pause,
  RotateCcw,
  StepForward,
} from 'lucide-react';
import { AssistantAvatar } from './PaperAirplaneIcon';
import type {
  AgentStepStatus,
  ExecutionScenario,
  ExecutionStep,
} from '../types/executionStepper';

const BRAILLE_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;

export function formatStepDuration(ms: number, status: AgentStepStatus): string {
  if (status === 'queued' && ms <= 0) return 'Queued';
  if (status === 'skipped' && ms <= 0) return 'Skipped';
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 1 && ms > 0) return '<1s';
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function getStatusLabel(status: AgentStepStatus): string {
  switch (status) {
    case 'running':
      return 'Running';
    case 'completed':
      return 'Completed';
    case 'needs_review':
      return 'Needs review';
    case 'failed':
      return 'Failed';
    case 'skipped':
      return 'Skipped';
    default:
      return 'Queued';
  }
}

export function BrailleSpinner({ className = '' }: { className?: string }) {
  const [frameIndex, setFrameIndex] = useState(0);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % BRAILLE_FRAMES.length);
    }, 90);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center w-4 h-4 font-mono text-[13px] leading-none text-primary select-none ${className}`}
    >
      {BRAILLE_FRAMES[frameIndex]}
    </span>
  );
}

export function StepStatusIndicator({ status }: { status: AgentStepStatus }) {
  switch (status) {
    case 'running':
      return <BrailleSpinner />;
    case 'completed':
      return (
        <span
          aria-label="Completed"
          className="inline-flex items-center justify-center w-4 h-4 text-primary flex-shrink-0"
        >
          <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />
        </span>
      );
    case 'needs_review':
      return (
        <span
          aria-label="Needs review"
          className="inline-flex items-center justify-center w-4 h-4 text-warm-accent flex-shrink-0"
        >
          <AlertTriangle className="w-3.5 h-3.5" strokeWidth={2.2} aria-hidden="true" />
        </span>
      );
    case 'failed':
      return (
        <span
          aria-label="Failed"
          className="inline-flex items-center justify-center w-4 h-4 text-error flex-shrink-0"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />
        </span>
      );
    case 'skipped':
      return (
        <span
          aria-label="Skipped"
          className="inline-flex items-center justify-center w-4 h-4 font-mono text-[13px] leading-none text-slate flex-shrink-0"
        >
          —
        </span>
      );
    case 'queued':
    default:
      return (
        <span
          aria-label="Queued"
          className="inline-flex items-center justify-center w-4 h-4 font-mono text-[12px] leading-none text-slate/70 flex-shrink-0"
        >
          ○
        </span>
      );
  }
}

export interface AgentStepRowProps {
  key?: string | number;
  step: ExecutionStep;
  depth?: number;
  expandedIds?: Set<string>;
  onToggleExpand?: (id: string) => void;
  defaultExpanded?: boolean;
}

export function AgentStepRow({
  step,
  depth = 0,
  expandedIds,
  onToggleExpand,
  defaultExpanded = false,
}: AgentStepRowProps) {
  const [localExpanded, setLocalExpanded] = useState(defaultExpanded);
  const [rawOpen, setRawOpen] = useState(false);

  const isExpanded = expandedIds ? expandedIds.has(step.id) : localExpanded;
  const toggle = () => {
    if (onToggleExpand) {
      onToggleExpand(step.id);
    } else {
      setLocalExpanded((prev) => !prev);
    }
  };

  // Live ticking seconds when status === 'running'
  const [liveExtraMs, setLiveExtraMs] = useState(0);
  useEffect(() => {
    if (step.status !== 'running') {
      setLiveExtraMs(0);
      return;
    }
    const tickStart = Date.now();
    const timer = window.setInterval(() => {
      setLiveExtraMs(Date.now() - tickStart);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step.status, step.id]);

  const effectiveDurationMs = step.durationMs + (step.status === 'running' ? liveExtraMs : 0);
  const durationLabel = formatStepDuration(effectiveDurationMs, step.status);
  const hasChildren = Boolean(step.children && step.children.length > 0);
  const hasDetails = Boolean(step.details);
  const isExpandable = hasDetails || hasChildren;

  const formattedRawTrace = useMemo(() => {
    if (!step.details?.rawTrace) return '';
    if (typeof step.details.rawTrace === 'string') return step.details.rawTrace;
    try {
      return JSON.stringify(step.details.rawTrace, null, 2);
    } catch {
      return String(step.details.rawTrace);
    }
  }, [step.details?.rawTrace]);

  const labelToneClass =
    step.status === 'queued' || step.status === 'skipped'
      ? 'text-slate'
      : step.status === 'failed'
        ? 'text-error'
        : 'text-charcoal';

  return (
    <div className={depth === 0 ? 'border-b border-card-border/75 last:border-b-0' : ''}>
      {/* Quiet Collapsed Trigger Row (strictly 4 elements: status, verb-first label, duration, chevron) */}
      <button
        type="button"
        onClick={isExpandable ? toggle : undefined}
        aria-expanded={isExpandable ? isExpanded : undefined}
        disabled={!isExpandable}
        className={`w-full flex items-center justify-between gap-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-lg ${
          depth === 0 ? 'px-3.5 py-2.5' : 'px-2.5 py-2'
        } ${
          isExpandable
            ? 'hover:bg-cream/85 cursor-pointer'
            : 'cursor-default'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <StepStatusIndicator status={step.status} />
          <span className={`text-[13px] font-medium truncate leading-snug ${labelToneClass}`}>
            {step.label}
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-shrink-0">
          <span
            className={`font-mono tabular-nums text-[11.5px] whitespace-nowrap ${
              step.status === 'running'
                ? 'text-primary font-medium'
                : step.status === 'needs_review'
                  ? 'text-warm-accent font-medium'
                  : 'text-slate'
            }`}
          >
            {durationLabel}
          </span>
          <ChevronRight
            aria-hidden="true"
            className={`w-3.5 h-3.5 text-slate transition-transform duration-150 motion-reduce:transition-none ${
              isExpanded ? 'rotate-90 text-charcoal' : ''
            } ${!isExpandable ? 'opacity-25' : ''}`}
          />
        </div>
      </button>

      {/* Expanded Log Drawer + Nested Child Sub-steps */}
      {isExpanded && isExpandable && (
        <div className={`${depth === 0 ? 'pl-9 pr-3.5 pb-3.5' : 'pl-7 pr-2.5 pb-3'} space-y-3`}>
          {step.details && (
            <div className="pt-1.5 border-t border-card-border/70 space-y-3 text-xs">
              {/* 1. Metadata bar (unboxed inline typography with dot separators) */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate">
                <span
                  className={`font-semibold ${
                    step.status === 'needs_review'
                      ? 'text-warm-accent'
                      : step.status === 'failed'
                        ? 'text-error'
                        : step.status === 'running' || step.status === 'completed'
                          ? 'text-primary'
                          : 'text-slate'
                  }`}
                >
                  {getStatusLabel(step.status)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-body font-medium">{step.details.toolOrModel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{step.details.timestamp}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{durationLabel}</span>
              </div>

              {/* 2. Summary */}
              <p className="text-[12.5px] text-body leading-relaxed">
                {step.details.summary}
              </p>

              {/* 3. Evidence & Grounding */}
              {((step.details.sources && step.details.sources.length > 0) ||
                (step.details.extractedFields && step.details.extractedFields.length > 0) ||
                (step.details.conflictsOrMissing && step.details.conflictsOrMissing.length > 0)) && (
                <div className="pt-2.5 border-t border-card-border/60 space-y-2.5">
                  <h4 className="text-[11px] font-semibold text-charcoal tracking-wide">
                    Evidence &amp; Grounding
                  </h4>

                  {step.details.sources && step.details.sources.length > 0 && (
                    <ul className="space-y-1">
                      {step.details.sources.map((src, idx) => (
                        <li key={idx} className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
                          {src.url ? (
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              <span>{src.label}</span>
                              <ExternalLink className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="font-medium text-charcoal">{src.label}</span>
                          )}
                          {src.note && (
                            <span className="text-[11.5px] text-slate">· {src.note}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {step.details.extractedFields && step.details.extractedFields.length > 0 && (
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 bg-cream/65 rounded-lg px-3 py-2 border border-card-border/70">
                      {step.details.extractedFields.map((field, idx) => (
                        <div key={idx} className="flex items-baseline justify-between gap-2 min-w-0">
                          <dt className="text-[11px] text-slate truncate">{field.label}</dt>
                          <dd className="text-[11.5px] font-medium text-charcoal text-right truncate">
                            {field.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {step.details.conflictsOrMissing && step.details.conflictsOrMissing.length > 0 && (
                    <div className="rounded-lg border border-warm-accent/35 bg-warm-accent/8 px-3 py-2 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-charcoal">
                        <AlertTriangle className="w-3.5 h-3.5 text-warm-accent flex-shrink-0" aria-hidden="true" />
                        <span>Conflicts or missing details</span>
                      </div>
                      <ul className="space-y-1 pl-5 list-disc text-[12px] text-body">
                        {step.details.conflictsOrMissing.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* 4. Confidence & Gaps */}
              {(step.details.confidenceNote ||
                (step.details.gapsToWatch && step.details.gapsToWatch.length > 0)) && (
                <div className="pt-2.5 border-t border-card-border/60 space-y-1.5">
                  <h4 className="text-[11px] font-semibold text-charcoal tracking-wide">
                    Confidence &amp; Gaps
                  </h4>
                  {step.details.confidenceNote && (
                    <p className="text-[12px] text-body leading-relaxed">
                      {step.details.confidenceNote}
                    </p>
                  )}
                  {step.details.gapsToWatch && step.details.gapsToWatch.length > 0 && (
                    <ul className="space-y-1 pl-4 list-disc text-[12px] text-slate">
                      {step.details.gapsToWatch.map((gap, idx) => (
                        <li key={idx}>{gap}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* 5. Raw Trace (Nested Toggle) */}
              {formattedRawTrace && (
                <div className="pt-2 border-t border-card-border/60">
                  <button
                    type="button"
                    onClick={() => setRawOpen((v) => !v)}
                    aria-expanded={rawOpen}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate hover:text-charcoal transition-colors cursor-pointer"
                  >
                    <ChevronRight
                      aria-hidden="true"
                      className={`w-3 h-3 transition-transform duration-150 ${
                        rawOpen ? 'rotate-90' : ''
                      }`}
                    />
                    <span>{rawOpen ? 'Hide raw trace' : 'Raw trace'}</span>
                  </button>
                  {rawOpen && (
                    <pre className="mt-2 p-2.5 rounded-lg bg-cream border border-card-border/80 text-[11px] font-mono text-body overflow-x-auto leading-relaxed">
                      {formattedRawTrace}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Nested Child Sub-steps with 1px vertical timeline track */}
          {hasChildren && (
            <div className="pt-1">
              <div className="border-l border-card-border ml-1.5 pl-3 space-y-0.5">
                {step.children!.map((child) => (
                  <AgentStepRow
                    key={child.id}
                    step={child}
                    depth={depth + 1}
                    expandedIds={expandedIds}
                    onToggleExpand={onToggleExpand}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface ExecutionStepperProps {
  key?: string | number;
  /** Direct steps array (used when rendering live session or routine steps) */
  steps?: ExecutionStep[];
  /** Optional interactive scenarios for testing state transitions & simulation */
  scenarios?: ExecutionScenario[];
  /** Show live simulation controls (queued -> running -> completed/needs_review) */
  enableSimulation?: boolean;
  /** Optional heading above the feed */
  title?: string;
  /** Optional subtitle below the heading */
  subtitle?: string;
  /** External streaming coordination for the assistant paper airplane avatar */
  isStreaming?: boolean;
  /** Compact framing for side drawers or inline chat panels */
  compact?: boolean;
  className?: string;
}

interface FlatStepRef {
  id: string;
  targetStatus: AgentStepStatus;
  targetDurationMs: number;
}

function flattenTargetRefs(steps: ExecutionStep[]): FlatStepRef[] {
  const refs: FlatStepRef[] = [];
  for (const s of steps) {
    if (s.children && s.children.length > 0) {
      for (const child of s.children) {
        refs.push({
          id: child.id,
          targetStatus: child.status,
          targetDurationMs: child.durationMs,
        });
      }
    }
    refs.push({
      id: s.id,
      targetStatus: s.status,
      targetDurationMs: s.durationMs,
    });
  }
  return refs;
}

function mapSimulationStepState(
  steps: ExecutionStep[],
  simPhaseById: Map<string, { status: AgentStepStatus; durationMs: number }>
): ExecutionStep[] {
  return steps.map((step) => {
    const mappedChildren = step.children
      ? mapSimulationStepState(step.children, simPhaseById)
      : undefined;
    const override = simPhaseById.get(step.id);
    if (!override) {
      return mappedChildren ? { ...step, children: mappedChildren } : step;
    }

    let derivedStatus = override.status;
    if (mappedChildren && mappedChildren.length > 0) {
      const anyRunning = mappedChildren.some((c) => c.status === 'running');
      const allQueued = mappedChildren.every((c) => c.status === 'queued');
      if (anyRunning && override.status === 'queued') {
        derivedStatus = 'running';
      } else if (!allQueued && override.status === 'queued') {
        derivedStatus = 'running';
      }
    }

    return {
      ...step,
      status: derivedStatus,
      durationMs: override.durationMs,
      children: mappedChildren,
    };
  });
}

export default function ExecutionStepper({
  steps: propSteps,
  scenarios,
  enableSimulation = false,
  title = 'Cly Activity Feed',
  subtitle,
  isStreaming,
  compact = false,
  className = '',
}: ExecutionStepperProps) {
  const [activeScenarioId, setActiveScenarioId] = useState<string>(
    scenarios?.[0]?.id || ''
  );
  const activeScenario = useMemo(
    () => scenarios?.find((s) => s.id === activeScenarioId) || scenarios?.[0] || null,
    [scenarios, activeScenarioId]
  );

  const baseSteps = useMemo(
    () => propSteps ?? activeScenario?.steps ?? [],
    [propSteps, activeScenario]
  );

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allExpandableIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (list: ExecutionStep[]) => {
      for (const s of list) {
        if (s.details || (s.children && s.children.length > 0)) ids.push(s.id);
        if (s.children) walk(s.children);
      }
    };
    walk(baseSteps);
    return ids;
  }, [baseSteps]);

  const areAllExpanded =
    allExpandableIds.length > 0 && allExpandableIds.every((id) => expandedIds.has(id));

  const handleToggleAll = () => {
    if (areAllExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(allExpandableIds));
    }
  };

  // Simulation engine (queued -> running -> final status)
  const flatTargets = useMemo(() => flattenTargetRefs(baseSteps), [baseSteps]);
  const [isSimActive, setIsSimActive] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simCursor, setSimCursor] = useState(0); // index in flatTargets currently running
  const [simDoneCount, setSimDoneCount] = useState(0);
  const simTimerRef = useRef<number | null>(null);

  const [manualAvatarStreaming, setManualAvatarStreaming] = useState<boolean | null>(null);

  const resetSimulation = useCallback(
    (startImmediately = false) => {
      if (simTimerRef.current) {
        window.clearTimeout(simTimerRef.current);
        simTimerRef.current = null;
      }
      setManualAvatarStreaming(null);
      if (!startImmediately) {
        setIsSimActive(false);
        setSimPlaying(false);
        setSimCursor(0);
        setSimDoneCount(0);
        return;
      }
      setIsSimActive(true);
      setSimPlaying(true);
      setSimCursor(0);
      setSimDoneCount(0);
    },
    []
  );

  // Reset simulation cleanly when switching scenario
  useEffect(() => {
    resetSimulation(false);
  }, [activeScenarioId, resetSimulation]);

  const advanceSimulationStep = useCallback(() => {
    setSimDoneCount((prevDone) => {
      const nextDone = Math.min(flatTargets.length, prevDone + 1);
      if (nextDone >= flatTargets.length) {
        setSimPlaying(false);
        setSimCursor(flatTargets.length);
      } else {
        setSimCursor(nextDone);
      }
      return nextDone;
    });
  }, [flatTargets.length]);

  useEffect(() => {
    if (!isSimActive || !simPlaying) return;
    if (simDoneCount >= flatTargets.length) {
      setSimPlaying(false);
      return;
    }
    simTimerRef.current = window.setTimeout(() => {
      advanceSimulationStep();
    }, 2400);
    return () => {
      if (simTimerRef.current) {
        window.clearTimeout(simTimerRef.current);
        simTimerRef.current = null;
      }
    };
  }, [isSimActive, simPlaying, simDoneCount, flatTargets.length, advanceSimulationStep]);

  const renderedSteps = useMemo(() => {
    if (!isSimActive) return baseSteps;
    const phaseMap = new Map<string, { status: AgentStepStatus; durationMs: number }>();
    flatTargets.forEach((item, idx) => {
      if (idx < simDoneCount) {
        phaseMap.set(item.id, {
          status: item.targetStatus,
          durationMs: item.targetDurationMs,
        });
      } else if (idx === simCursor && simDoneCount < flatTargets.length) {
        phaseMap.set(item.id, {
          status: 'running',
          durationMs: 1_000,
        });
      } else {
        phaseMap.set(item.id, {
          status: 'queued',
          durationMs: 0,
        });
      }
    });
    return mapSimulationStepState(baseSteps, phaseMap);
  }, [isSimActive, baseSteps, flatTargets, simDoneCount, simCursor]);

  const summaryCounts = useMemo(() => {
    let running = 0;
    let needsReview = 0;
    let completed = 0;
    let total = 0;
    for (const s of renderedSteps) {
      total += 1;
      if (s.status === 'running') running += 1;
      else if (s.status === 'needs_review') needsReview += 1;
      else if (s.status === 'completed') completed += 1;
    }
    return { running, needsReview, completed, total };
  }, [renderedSteps]);

  const effectiveSubtitle = subtitle || activeScenario?.subtitle;
  const simStreamingActive =
    manualAvatarStreaming ?? Boolean(isStreaming || (isSimActive && simPlaying && simDoneCount < flatTargets.length));

  return (
    <section
      aria-label={title}
      className={`rounded-2xl border border-card-border bg-card-white overflow-hidden ${className}`}
    >
      {/* Clean Header Bar */}
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-card-border/80 ${
          compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {(enableSimulation || isStreaming !== undefined) && (
              <AssistantAvatar isStreaming={simStreamingActive} size="sm" />
            )}
            <h3 className={`${compact ? 'text-xs' : 'text-[13.5px]'} font-semibold text-charcoal`}>
              {title}
            </h3>
            {summaryCounts.total > 0 && (
              <span className="text-[11.5px] text-slate tabular-nums">
                · {summaryCounts.completed}/{summaryCounts.total} done
                {summaryCounts.running > 0 ? ` · ${summaryCounts.running} running` : ''}
                {summaryCounts.needsReview > 0 ? ` · ${summaryCounts.needsReview} review` : ''}
              </span>
            )}
          </div>
          {effectiveSubtitle && !compact && (
            <p className="text-xs text-slate mt-0.5 truncate">{effectiveSubtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
          {enableSimulation && (
            <>
              <button
                type="button"
                onClick={() => setManualAvatarStreaming((prev) => !(prev ?? simStreamingActive))}
                title="Toggle streaming vs. settled assistant avatar state"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-card-border bg-card-white hover:bg-cream text-[11.5px] font-medium text-body transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{simStreamingActive ? 'Avatar: streaming' : 'Avatar: settled'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isSimActive) {
                    resetSimulation(true);
                  } else if (simDoneCount >= flatTargets.length) {
                    resetSimulation(true);
                  } else {
                    setSimPlaying((p) => !p);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-card-border bg-cream/70 hover:bg-cream-fill text-[11.5px] font-medium text-charcoal transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {simPlaying ? (
                  <>
                    <Pause className="w-3 h-3 text-primary" aria-hidden="true" />
                    <span>Pause sim</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 text-primary" aria-hidden="true" />
                    <span>
                      {isSimActive && simDoneCount < flatTargets.length
                        ? 'Resume sim'
                        : 'Simulate run'}
                    </span>
                  </>
                )}
              </button>

              {isSimActive && simDoneCount < flatTargets.length && (
                <button
                  type="button"
                  onClick={advanceSimulationStep}
                  title="Advance one step"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-card-border bg-card-white hover:bg-cream text-[11.5px] font-medium text-body transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <StepForward className="w-3 h-3" aria-hidden="true" />
                  <span>Step</span>
                </button>
              )}

              {isSimActive && (
                <button
                  type="button"
                  onClick={() => resetSimulation(false)}
                  title="Show completed snapshot"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-card-border bg-card-white hover:bg-cream text-[11.5px] font-medium text-slate hover:text-charcoal transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </>
          )}

          {allExpandableIds.length > 0 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-slate hover:text-charcoal hover:bg-cream/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {areAllExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}
        </div>
      </div>

      {/* Optional Scenario Switcher (segmented control, no pill clutter) */}
      {scenarios && scenarios.length > 1 && (
        <div className="flex items-center gap-1 px-3.5 py-2 border-b border-card-border/75 bg-cream/45 overflow-x-auto no-scrollbar">
          {scenarios.map((scen) => {
            const active = scen.id === activeScenario?.id;
            return (
              <button
                key={scen.id}
                type="button"
                onClick={() => setActiveScenarioId(scen.id)}
                className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-card-white text-charcoal shadow-2xs border border-card-border'
                    : 'text-slate hover:text-charcoal'
                }`}
              >
                {scen.title}
              </button>
            );
          })}
        </div>
      )}

      {/* Steps Feed */}
      {renderedSteps.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-slate">
          No workflow steps recorded yet.
        </div>
      ) : (
        <div className={compact ? 'py-0.5' : 'py-1'}>
          {renderedSteps.map((step) => (
            <AgentStepRow
              key={step.id}
              step={step}
              expandedIds={expandedIds}
              onToggleExpand={toggleExpand}
            />
          ))}
        </div>
      )}
    </section>
  );
}
