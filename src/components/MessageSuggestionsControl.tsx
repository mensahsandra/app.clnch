import {
  useState,
  useRef,
  useEffect,
  useId,
  useCallback,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Lightbulb,
  ChevronRight,
  CheckCircle2,
  Search,
  ShieldCheck,
  CalendarClock,
  Calculator,
  Compass,
  FileText,
  Mail,
  GitCompare,
} from 'lucide-react';
import type {
  ContextualSuggestionCategory,
  ContextualSuggestionItem,
  ContextualSuggestionsRequest,
  ContextualSuggestionsResponse,
} from '../types/intelligence';
import {
  formatSuggestionContextLabel,
  loadContextualSuggestions,
  type FallbackCapabilitiesHint,
} from '../utils/contextualSuggestions';

export interface MessageSuggestionsControlProps {
  messageId: string;
  requestPayload: ContextualSuggestionsRequest;
  capabilitiesHint?: FallbackCapabilitiesHint;
  disabled?: boolean;
  onSelectSuggestion: (suggestion: ContextualSuggestionItem) => void;
  fetchSuggestions?: (
    req: ContextualSuggestionsRequest,
    hint?: FallbackCapabilitiesHint,
    signal?: AbortSignal
  ) => Promise<ContextualSuggestionsResponse>;
}

function SuggestionCategoryIcon({ category }: { category: ContextualSuggestionCategory }) {
  const cls = 'w-3.5 h-3.5 text-primary/80 flex-shrink-0 mt-0.5';
  switch (category) {
    case 'verify':
      return <ShieldCheck className={cls} aria-hidden="true" />;
    case 'eligibility':
      return <CheckCircle2 className={cls} aria-hidden="true" />;
    case 'deadline':
      return <CalendarClock className={cls} aria-hidden="true" />;
    case 'financial':
      return <Calculator className={cls} aria-hidden="true" />;
    case 'discovery':
      return <Compass className={cls} aria-hidden="true" />;
    case 'compare':
      return <GitCompare className={cls} aria-hidden="true" />;
    case 'prepare':
      return <FileText className={cls} aria-hidden="true" />;
    case 'outreach':
      return <Mail className={cls} aria-hidden="true" />;
    case 'research':
    default:
      return <Search className={cls} aria-hidden="true" />;
  }
}

export default function MessageSuggestionsControl({
  messageId,
  requestPayload,
  capabilitiesHint,
  disabled = false,
  onSelectSuggestion,
  fetchSuggestions = loadContextualSuggestions,
}: MessageSuggestionsControlProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isTooltipVisible, setIsTooltipVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [data, setData] = useState<ContextualSuggestionsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const cacheKeyRef = useRef<string>('');

  const menuId = useId();
  const tooltipId = useId();

  // Compute deterministic cache key from current state so updates re-evaluate when popover opens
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

  // Close on outside click/tap or Escape
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        closePopover(false);
      }
    };

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePopover(true);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [isOpen, closePopover]);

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

    // Decide upward vs downward placement from trigger bounding box to avoid viewport clipping
    if (typeof window !== 'undefined' && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUpward(spaceBelow < 280 && rect.top > 240);
    }

    setIsTooltipVisible(false);
    setIsOpen(true);
    void loadOnOpen();
  };

  // Move focus cleanly to first item once suggestions finish loading inside open menu
  useEffect(() => {
    if (!isOpen || isLoading) return;
    if (data && data.suggestions.length > 0) {
      const first = itemRefs.current[0];
      if (first && document.activeElement === triggerRef.current) {
        first.focus();
      }
    }
  }, [isOpen, isLoading, data]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
    if (items.length === 0) return;

    const currentIndex = items.findIndex((el) => el === document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
      items[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
      items[prev]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePopover(true);
    }
  };

  const handleSelectItem = (suggestion: ContextualSuggestionItem) => {
    if (disabled) return;
    closePopover(false);
    onSelectSuggestion(suggestion);
  };

  const suggestions = data?.suggestions || [];
  const contextLabel = formatSuggestionContextLabel(data?.contextKind);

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
        aria-label="Explore suggestions"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-describedby={!isOpen && isTooltipVisible ? tooltipId : undefined}
        data-testid="contextual-suggestions-trigger"
        className={`min-h-[36px] min-w-[36px] sm:min-h-[26px] sm:min-w-[26px] inline-flex items-center justify-center rounded-md transition-colors transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${
          isOpen
            ? 'opacity-100 bg-cream-fill text-primary'
            : 'opacity-80 sm:opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 text-slate/75 hover:text-primary hover:bg-cream-fill/70'
        }`}
      >
        <Lightbulb className="w-3.5 h-3.5" strokeWidth={1.9} aria-hidden="true" />
      </button>

      {/* Compact hover/focus tooltip */}
      {!isOpen && isTooltipVisible && (
        <div
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 z-40 whitespace-nowrap rounded-md bg-charcoal px-2 py-1 text-[11px] font-medium text-card-white shadow-sm"
        >
          Explore suggestions
        </div>
      )}

      {/* Contextual suggestions popover */}
      {isOpen && (
        <div
          id={menuId}
          role="menu"
          aria-label="Explore suggestions"
          onKeyDown={handleMenuKeyDown}
          data-testid="contextual-suggestions-popover"
          className={`absolute left-0 ${
            openUpward ? 'bottom-full mb-2' : 'top-full mt-2'
          } w-80 max-w-[calc(100vw-2.5rem)] rounded-xl border border-card-border bg-card-white p-1.5 shadow-[0_12px_32px_rgba(23,59,53,0.12)] z-40 animate-fade-in`}
        >
          <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-card-border/70 mb-1">
            <span className="text-[11px] font-semibold text-slate">
              Suggestions · {contextLabel}
            </span>
          </div>

          {isLoading ? (
            <div className="space-y-1.5 p-1.5" aria-busy="true" aria-label="Loading suggestions">
              <div className="h-9 rounded-lg bg-cream-fill/55 animate-pulse" />
              <div className="h-9 rounded-lg bg-cream-fill/45 animate-pulse" />
              <div className="h-9 rounded-lg bg-cream-fill/35 animate-pulse" />
            </div>
          ) : loadError ? (
            <p className="px-2.5 py-2 text-xs text-slate leading-relaxed">{loadError}</p>
          ) : suggestions.length === 0 ? (
            <p className="px-2.5 py-2.5 text-xs text-slate leading-relaxed">
              No supported next actions are currently available for this step. Connect search or AI reasoning in Settings to unlock suggestions.
            </p>
          ) : (
            <div className="space-y-0.5 max-h-[280px] overflow-y-auto">
              {suggestions.map((suggestion, idx) => (
                <button
                  key={suggestion.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="menuitem"
                  disabled={disabled}
                  onClick={() => handleSelectItem(suggestion)}
                  className="w-full min-h-[40px] flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer hover:bg-cream-fill/65 focus-visible:bg-cream-fill/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-50 disabled:cursor-not-allowed group/sug"
                >
                  <SuggestionCategoryIcon category={suggestion.category} />
                  <div className="flex-1 min-w-0">
                    <span className="block text-[12.5px] font-medium text-charcoal leading-snug">
                      {suggestion.label}
                    </span>
                    {suggestion.description && (
                      <span className="block text-[11px] text-slate leading-snug mt-0.5">
                        {suggestion.description}
                      </span>
                    )}
                    {suggestion.requiresApproval && (
                      <span className="block text-[10.5px] font-medium text-warm-accent mt-0.5">
                        Prepares draft for approval
                      </span>
                    )}
                  </div>
                  <ChevronRight
                    className="w-3.5 h-3.5 text-slate/50 group-hover/sug:text-primary group-focus-visible/sug:text-primary flex-shrink-0 mt-0.5 transition-colors"
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
