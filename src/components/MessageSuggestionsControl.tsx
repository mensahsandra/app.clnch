import {
  useState,
  useRef,
  useEffect,
  useId,
  useCallback,
  useMemo,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Lightbulb,
  CheckCircle2,
  Search,
  ShieldCheck,
  CalendarClock,
  Calculator,
  Compass,
  FileText,
  Mail,
  GitCompare,
  Target,
  ExternalLink,
  RefreshCw,
  Loader2,
  Wrench,
} from 'lucide-react';
import type {
  ContextualSuggestionCategory,
  ContextualSuggestionItem,
  ContextualSuggestionsRequest,
  ContextualSuggestionsResponse,
} from '../types/intelligence';
import type { ContextualAction } from '../utils/contextualActions';
import {
  loadContextualSuggestions,
  type FallbackCapabilitiesHint,
} from '../utils/contextualSuggestions';

export interface MessageSuggestionsControlProps {
  messageId: string;
  requestPayload: ContextualSuggestionsRequest;
  capabilitiesHint?: FallbackCapabilitiesHint;
  disabled?: boolean;
  contextualActions?: ContextualAction[];
  onContextualAction?: (action: ContextualAction) => void;
  loadingActionId?: string | null;
  onRefinePrompt?: () => void;
  onSelectSuggestion: (suggestion: ContextualSuggestionItem) => void;
  align?: 'left' | 'right';
  fetchSuggestions?: (
    req: ContextualSuggestionsRequest,
    hint?: FallbackCapabilitiesHint,
    signal?: AbortSignal
  ) => Promise<ContextualSuggestionsResponse>;
}

interface MenuEntry {
  key: string;
  label: string;
  description?: string;
  icon: ReactNode;
  trailing?: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}

interface MenuGroup {
  id: string;
  title: string;
  items: MenuEntry[];
}

function SuggestionIcon({ category }: { category: ContextualSuggestionCategory }) {
  switch (category) {
    case 'verify':
      return <ShieldCheck className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />;
    case 'eligibility':
      return <CheckCircle2 className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />;
    case 'deadline':
      return <CalendarClock className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />;
    case 'financial':
      return <Calculator className="w-3.5 h-3.5 text-slate flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
    case 'discovery':
      return <Compass className="w-3.5 h-3.5 text-slate flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
    case 'compare':
      return <GitCompare className="w-3.5 h-3.5 text-slate flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
    case 'prepare':
      return <Wrench className="w-3.5 h-3.5 text-primary/80 flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
    case 'outreach':
      return <Mail className="w-3.5 h-3.5 text-primary/80 flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
    case 'research':
    default:
      return <Search className="w-3.5 h-3.5 text-slate flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
  }
}

function ActionIcon({ action, isLoading }: { action: ContextualAction; isLoading: boolean }) {
  if (isLoading) {
    return <Loader2 className="w-3.5 h-3.5 text-primary animate-spin flex-shrink-0" aria-hidden="true" />;
  }
  switch (action.type) {
    case 'assess':
      return <Target className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />;
    case 'prepare':
      return <FileText className="w-3.5 h-3.5 text-primary/80 flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
    case 'open_url':
      return <ExternalLink className="w-3.5 h-3.5 text-slate flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />;
    case 'status_change':
      return <ShieldCheck className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />;
    case 'ask_query':
    default:
      return <Lightbulb className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />;
  }
}

function normalizeLabelKey(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, ' ');
}

export default function MessageSuggestionsControl({
  messageId,
  requestPayload,
  capabilitiesHint,
  disabled = false,
  contextualActions,
  onContextualAction,
  loadingActionId,
  onRefinePrompt,
  onSelectSuggestion,
  align = 'left',
  fetchSuggestions = loadContextualSuggestions,
}: MessageSuggestionsControlProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isTooltipVisible, setIsTooltipVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [data, setData] = useState<ContextualSuggestionsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const cacheKeyRef = useRef<string>('');

  const menuId = useId();
  const tooltipId = useId();

  const stateSignature = JSON.stringify({
    messageId,
    msgCount: requestPayload.messages.length,
    oppId: requestPayload.opportunityContext?.id,
    oppTitle: requestPayload.opportunityContext?.title,
    cat: requestPayload.contentUnderstanding?.category,
    hasAssessment: Boolean(requestPayload.assessment),
    artifactsCount: requestPayload.artifacts?.length ?? 0,
    hasPrepared: Boolean(requestPayload.preparedAction),
    includeProfile: requestPayload.includeProfileContext,
    taskMode: requestPayload.taskMode,
  });

  const closePopover = useCallback((restoreFocus: boolean) => {
    setIsOpen(false);
    setIsTooltipVisible(false);
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const computeMenuPosition = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = Math.min(288, window.innerWidth - 24);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 280 && spaceAbove > spaceBelow;

    let left = align === 'right' ? rect.right - menuWidth : rect.left;
    left = Math.max(12, Math.min(left, window.innerWidth - menuWidth - 12));

    if (openUp) {
      setMenuPosition({
        left,
        bottom: window.innerHeight - rect.top + 6,
        maxHeight: Math.max(180, Math.min(340, spaceAbove - 8)),
      });
    } else {
      setMenuPosition({
        left,
        top: rect.bottom + 6,
        maxHeight: Math.max(180, Math.min(340, spaceBelow - 8)),
      });
    }
  }, [align]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      const inTrigger = containerRef.current && target && containerRef.current.contains(target);
      const inPopover = popoverRef.current && target && popoverRef.current.contains(target);
      if (!inTrigger && !inPopover) {
        closePopover(false);
      }
    };

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePopover(true);
      }
    };

    const handleReposition = () => computeMenuPosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleWindowKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, closePopover, computeMenuPosition]);

  const loadOnOpen = useCallback(async () => {
    if (cacheKeyRef.current === stateSignature && data) {
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    const controller = new AbortController();
    try {
      const result = await fetchSuggestions(requestPayload, capabilitiesHint, controller.signal);
      cacheKeyRef.current = stateSignature;
      setData(result);
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setLoadError('Unable to load suggestions right now.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [stateSignature, data, fetchSuggestions, requestPayload, capabilitiesHint]);

  const handleToggleOpen = () => {
    if (isOpen) {
      closePopover(false);
      return;
    }

    computeMenuPosition();
    setIsTooltipVisible(false);
    setActiveIndex(0);
    setIsOpen(true);
    void loadOnOpen();
  };

  const groups = useMemo<MenuGroup[]>(() => {
    const seenLabels = new Set<string>();
    const quickItems: MenuEntry[] = [];
    const prepareItems: MenuEntry[] = [];
    const exploreItems: MenuEntry[] = [];
    const refineItems: MenuEntry[] = [];

    const addUnique = (target: MenuEntry[], entry: MenuEntry) => {
      const norm = normalizeLabelKey(entry.label);
      if (seenLabels.has(norm)) return;
      seenLabels.add(norm);
      target.push(entry);
    };

    // 1. Immediate contextual actions from this chat/opportunity context
    if (contextualActions && contextualActions.length > 0 && onContextualAction) {
      for (const action of contextualActions) {
        const isActionLoading = loadingActionId === action.id;
        const entry: MenuEntry = {
          key: `ctx-${action.id}`,
          label: action.label,
          description: action.description,
          icon: <ActionIcon action={action} isLoading={isActionLoading} />,
          disabled: disabled || isActionLoading,
          onSelect: () => {
            if (disabled || isActionLoading) return;
            closePopover(false);
            onContextualAction(action);
          },
        };
        if (action.type === 'prepare') {
          addUnique(prepareItems, entry);
        } else if (action.type === 'open_url') {
          addUnique(exploreItems, entry);
        } else {
          addUnique(quickItems, entry);
        }
      }
    }

    // 2. Context-aware suggestions returned by the suggestion engine
    for (const suggestion of data?.suggestions || []) {
      const entry: MenuEntry = {
        key: `sug-${suggestion.id}`,
        label: suggestion.label,
        description: suggestion.requiresApproval
          ? `${suggestion.description ? `${suggestion.description} · ` : ''}Prepares draft for approval`
          : suggestion.description,
        icon: <SuggestionIcon category={suggestion.category} />,
        disabled,
        onSelect: () => {
          if (disabled) return;
          closePopover(false);
          onSelectSuggestion(suggestion);
        },
      };

      if (
        suggestion.category === 'verify' ||
        suggestion.category === 'eligibility' ||
        suggestion.category === 'deadline'
      ) {
        addUnique(quickItems, entry);
      } else if (suggestion.category === 'prepare' || suggestion.category === 'outreach') {
        addUnique(prepareItems, entry);
      } else {
        addUnique(exploreItems, entry);
      }
    }

    // 3. Rewrite / Refine action
    if (onRefinePrompt) {
      addUnique(refineItems, {
        key: 'refine-prompt',
        label: 'Refine prompt',
        description: 'Ask CLNCH to refine or deepen this response',
        icon: <RefreshCw className="w-3.5 h-3.5 text-slate flex-shrink-0" strokeWidth={1.85} aria-hidden="true" />,
        disabled,
        onSelect: () => {
          if (disabled) return;
          closePopover(false);
          onRefinePrompt();
        },
      });
    }

    const result: MenuGroup[] = [];
    if (quickItems.length > 0) result.push({ id: 'quick', title: 'Quick Actions', items: quickItems });
    if (exploreItems.length > 0) result.push({ id: 'explore', title: 'Explore', items: exploreItems });
    if (prepareItems.length > 0) result.push({ id: 'prepare', title: 'Draft & Prepare', items: prepareItems });
    if (refineItems.length > 0) result.push({ id: 'refine', title: 'Refine', items: refineItems });
    return result;
  }, [
    contextualActions,
    onContextualAction,
    loadingActionId,
    data,
    disabled,
    closePopover,
    onSelectSuggestion,
    onRefinePrompt,
  ]);

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Keep activeIndex in bounds as async items arrive
  useEffect(() => {
    if (activeIndex >= flatItems.length) {
      setActiveIndex(0);
    }
  }, [flatItems.length, activeIndex]);

  // Focus first item when menu opens or finishes loading
  useEffect(() => {
    if (!isOpen || flatItems.length === 0) return;
    if (document.activeElement === triggerRef.current) {
      itemRefs.current[0]?.focus();
      setActiveIndex(0);
    }
  }, [isOpen, flatItems.length]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const count = flatItems.length;
    if (count === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (activeIndex + 1) % count;
      setActiveIndex(next);
      itemRefs.current[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = (activeIndex - 1 + count) % count;
      setActiveIndex(prev);
      itemRefs.current[prev]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      itemRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      const last = count - 1;
      setActiveIndex(last);
      itemRefs.current[last]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePopover(true);
    }
  };

  let runningIndex = 0;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggleOpen}
        onMouseEnter={() => {
          if (!isOpen) setIsTooltipVisible(true);
        }}
        onMouseLeave={() => setIsTooltipVisible(false)}
        onFocus={() => {
          if (!isOpen) setIsTooltipVisible(true);
        }}
        onBlur={() => setIsTooltipVisible(false)}
        aria-label="Quick actions"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-describedby={!isOpen && isTooltipVisible ? tooltipId : undefined}
        data-testid="contextual-suggestions-trigger"
        className={`min-h-[32px] min-w-[32px] sm:min-h-[26px] sm:min-w-[26px] inline-flex items-center justify-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 ${
          isOpen
            ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-500/50'
            : 'text-amber-600/80 hover:text-amber-700 hover:bg-cream-fill/80'
        }`}
      >
        <Lightbulb className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
      </button>

      {/* Compact hover/focus tooltip */}
      {!isOpen && isTooltipVisible && (
        <div
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 z-40 whitespace-nowrap rounded-md bg-charcoal px-2 py-1 text-[11px] font-medium text-card-white shadow-sm"
        >
          Actions
        </div>
      )}

      {/* Compact grouped action popover modeled on the reference lightbulb quick-action menu */}
      {isOpen &&
        menuPosition &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            id={menuId}
            role="menu"
            aria-label="Quick actions"
            onKeyDown={handleMenuKeyDown}
            data-testid="contextual-suggestions-popover"
            style={{
              left: `${menuPosition.left}px`,
              ...(menuPosition.top !== undefined
                ? { top: `${menuPosition.top}px` }
                : { bottom: `${menuPosition.bottom ?? 12}px` }),
              maxHeight: `${menuPosition.maxHeight}px`,
            }}
            className="fixed w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-primary/25 bg-card-white p-1.5 shadow-[0_14px_36px_rgba(23,59,53,0.16)] z-[120] overflow-y-auto animate-fade-in"
          >
            {groups.length > 0 && (
              <div className="space-y-1">
                {groups.map((group) => (
                  <div key={group.id} role="group" aria-label={group.title}>
                    <div className="px-2 pt-1.5 pb-1 text-[11px] font-semibold text-slate select-none">
                      {group.title}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((entry) => {
                        const itemIdx = runningIndex++;
                        const isActive = itemIdx === activeIndex;
                        return (
                          <button
                            key={entry.key}
                            ref={(el) => {
                              itemRefs.current[itemIdx] = el;
                            }}
                            type="button"
                            role="menuitem"
                            disabled={entry.disabled}
                            title={entry.description || entry.label}
                            onMouseEnter={() => setActiveIndex(itemIdx)}
                            onFocus={() => setActiveIndex(itemIdx)}
                            onClick={entry.onSelect}
                            className={`w-full min-h-[34px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-[13px] font-medium leading-snug transition-colors cursor-pointer focus-visible:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${
                              isActive
                                ? 'bg-cream-fill/85 text-charcoal ring-1 ring-amber-500/70'
                                : 'text-charcoal/90 hover:bg-cream-fill/55'
                            }`}
                          >
                            {entry.icon}
                            <span className="flex-1 min-w-0 truncate">{entry.label}</span>
                            {entry.trailing}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isLoading && (
              <div
                className={`space-y-1 px-1.5 ${groups.length > 0 ? 'pt-1.5 mt-1 border-t border-card-border/60' : 'py-1'}`}
                aria-busy="true"
                aria-label="Loading more actions"
              >
                <div className="h-7 rounded-md bg-cream-fill/50 animate-pulse" />
                <div className="h-7 rounded-md bg-cream-fill/35 animate-pulse" />
              </div>
            )}

            {!isLoading && loadError && groups.length === 0 && (
              <p className="px-2.5 py-2 text-xs text-slate leading-relaxed">{loadError}</p>
            )}

            {!isLoading && !loadError && groups.length === 0 && (
              <p className="px-2.5 py-2 text-xs text-slate leading-relaxed">
                No quick actions available for this response yet.
              </p>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
