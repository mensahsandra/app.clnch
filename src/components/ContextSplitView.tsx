import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  X,
  MoreVertical,
  FileText,
  RotateCw,
  ExternalLink,
  Copy,
  Check,
  Share2,
  Download,
  Image as ImageIcon,
  Globe,
  ZoomIn,
  ZoomOut,
  MessageSquareQuote,
  Lightbulb,
  Briefcase,
  AlertCircle,
} from 'lucide-react';
import {
  type ActiveChatContext,
  type ContextOverflowAction,
  formatReadableDomain,
  getOverflowActionsForContext,
  resolveContextPillIdentity,
} from '../utils/activeContext';
import { sanitizeSafeHttpUrl } from '../../shared/opportunityMemory';

export interface ContextSplitViewProps {
  /** Active content shown in the upper context viewer. */
  context: ActiveChatContext | null;
  /** Whether the split-view is currently visible (upper viewer revealed above chat). */
  isOpen: boolean;
  /** Called when the user clicks the circular X button to dismiss split-view without deleting context. */
  onClose: () => void;
  /** Called when the user clicks the circular context document icon in the viewer toolbar. */
  onOpenContextDetails?: () => void;
  /** Renders the live existing CLNCH chat workspace (messages + composer) inside the lower surface. */
  children: ReactNode;
}

const SNAP_STOPS = [0.3, 0.5, 0.72] as const;
const MIN_RATIO = 0.2;
const MAX_RATIO = 0.82;
const DEFAULT_RATIO = 0.48;

function getContextTypeIcon(type: ActiveChatContext['type'], className = 'w-4 h-4') {
  switch (type) {
    case 'website':
      return <Globe className={className} />;
    case 'screenshot':
    case 'image':
      return <ImageIcon className={className} />;
    case 'social_post':
    case 'selected_text':
      return <MessageSquareQuote className={className} />;
    case 'opportunity':
      return <Briefcase className={className} />;
    case 'idea':
      return <Lightbulb className={className} />;
    case 'pdf':
    case 'document':
    case 'attachment':
    default:
      return <FileText className={className} />;
  }
}

function getOverflowActionIcon(id: ContextOverflowAction['id']) {
  const cls = 'w-4 h-4 text-white/85 flex-shrink-0';
  switch (id) {
    case 'open_external':
      return <Globe className={cls} />;
    case 'copy_link':
    case 'copy_text':
      return <Copy className={cls} />;
    case 'view_image':
      return <ImageIcon className={cls} />;
    case 'download':
      return <Download className={cls} />;
    case 'share':
      return <Share2 className={cls} />;
  }
}

/**
 * Vertically stacked, X-inspired split-view container.
 * Keeps both the active content viewer (upper region) and the existing CLNCH
 * conversation (lower curved panel) mounted so scroll positions, iframe state,
 * and message drafts are preserved across dismiss and restore cycles.
 */
export default function ContextSplitView({
  context,
  isOpen,
  onClose,
  onOpenContextDetails,
  children,
}: ContextSplitViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const overflowRef = useRef<HTMLDivElement>(null);
  const pillDetailsRef = useRef<HTMLDivElement>(null);

  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_RATIO);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartYRef = useRef(0);
  const dragStartRatioRef = useRef(DEFAULT_RATIO);

  // Viewer internal state preserved per active context ID
  const [iframeVersion, setIframeVersion] = useState(0);
  const [iframeLoading, setIframeLoading] = useState(false);
  const [iframeFailed, setIframeFailed] = useState(false);
  const [imageZoom, setImageZoom] = useState<number>(1);
  const [imageLightboxOpen, setImageLightboxOpen] = useState(false);
  const [websiteDisplayMode, setWebsiteDisplayMode] = useState<'embed' | 'reader'>('embed');

  // Toolbar interactive menus
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [pillDetailsOpen, setPillDetailsOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const lastContextIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!context) return;
    if (lastContextIdRef.current !== context.id) {
      lastContextIdRef.current = context.id;
      setIframeVersion(0);
      setIframeFailed(false);
      setIframeLoading(Boolean(context.url && (context.type === 'website' || context.type === 'opportunity')));
      setWebsiteDisplayMode('embed');
      setImageZoom(1);
      setOverflowOpen(false);
      setPillDetailsOpen(false);
    }
  }, [context]);

  // Dismiss menus on outside pointer click or Escape
  useEffect(() => {
    if (!overflowOpen && !pillDetailsOpen && !imageLightboxOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (overflowOpen && overflowRef.current && target && !overflowRef.current.contains(target)) {
        setOverflowOpen(false);
      }
      if (pillDetailsOpen && pillDetailsRef.current && target && !pillDetailsRef.current.contains(target)) {
        setPillDetailsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOverflowOpen(false);
        setPillDetailsOpen(false);
        setImageLightboxOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [overflowOpen, pillDetailsOpen, imageLightboxOpen]);

  // Drag gesture handlers on the centred curved handle
  const handleDividerPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStartYRef.current = e.clientY;
    dragStartRatioRef.current = splitRatio;
    setIsDragging(true);
    setOverflowOpen(false);
    setPillDetailsOpen(false);
  };

  const handleDividerPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDragging || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.height <= 0) return;
    const deltaY = e.clientY - dragStartYRef.current;
    const nextRatio = Math.max(
      MIN_RATIO,
      Math.min(MAX_RATIO, dragStartRatioRef.current + deltaY / rect.height)
    );
    setSplitRatio(nextRatio);
  };

  const finishDrag = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    // Settle naturally into the closest comfortable stop
    setSplitRatio((current) => {
      let closest: number = SNAP_STOPS[1];
      let minDiff = Math.abs(current - closest);
      for (const stop of SNAP_STOPS) {
        const diff = Math.abs(current - stop);
        if (diff < minDiff) {
          minDiff = diff;
          closest = stop;
        }
      }
      return closest;
    });
  }, [isDragging]);

  const handleDividerKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSplitRatio((r) => Math.max(MIN_RATIO, r - 0.08));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSplitRatio((r) => Math.min(MAX_RATIO, r + 0.08));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSplitRatio(SNAP_STOPS[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSplitRatio(SNAP_STOPS[2]);
    }
  };

  const safeUrl = sanitizeSafeHttpUrl(context?.url);
  const canEmbedWebsite = Boolean(
    context && (context.type === 'website' || (context.type === 'opportunity' && safeUrl)) && safeUrl
  );
  const showRefreshButton = Boolean(canEmbedWebsite);

  const handleRefresh = () => {
    if (!canEmbedWebsite) return;
    setIframeFailed(false);
    setIframeLoading(true);
    setWebsiteDisplayMode('embed');
    setIframeVersion((v) => v + 1);
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const handleOverflowAction = async (action: ContextOverflowAction) => {
    if (!context) return;
    setOverflowOpen(false);
    switch (action.id) {
      case 'open_external': {
        const target = sanitizeSafeHttpUrl(context.url) || context.mediaUrl;
        if (target) {
          window.open(target, '_blank', 'noopener,noreferrer');
        }
        break;
      }
      case 'copy_link':
        if (safeUrl) await handleCopyText('copy_link', safeUrl);
        break;
      case 'copy_text': {
        const txt = context.textContent || context.opportunity?.description || context.userProvidedContext || '';
        if (txt) await handleCopyText('copy_text', txt);
        break;
      }
      case 'view_image':
        if (context.mediaUrl) setImageLightboxOpen(true);
        break;
      case 'download': {
        const dlUrl = context.mediaUrl || safeUrl;
        if (dlUrl) {
          const link = document.createElement('a');
          link.href = dlUrl;
          link.download = context.filename || 'clnch-attachment';
          link.rel = 'noopener noreferrer';
          document.body.appendChild(link);
          link.click();
          link.remove();
        }
        break;
      }
      case 'share': {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          try {
            await navigator.share({
              title: context.title || context.filename || 'Shared from CLNCH',
              text: context.userProvidedContext || context.textContent?.slice(0, 160),
              url: safeUrl || undefined,
            });
          } catch {
            // User dismissed share sheet
          }
        }
        break;
      }
    }
  };

  const pillIdentity = context ? resolveContextPillIdentity(context) : null;
  const overflowActions = context ? getOverflowActionsForContext(context) : [];
  const showingSplit = Boolean(isOpen && context);

  const renderViewerBody = () => {
    if (!context) return null;

    // 1. Website (or Opportunity with embedded source URL)
    if (canEmbedWebsite && safeUrl && websiteDisplayMode === 'embed') {
      return (
        <div className="relative w-full h-full bg-white overflow-hidden">
          {iframeLoading && !iframeFailed && (
            <div className="absolute top-0 inset-x-0 h-0.5 bg-primary/15 overflow-hidden z-10 pointer-events-none">
              <div className="h-full w-1/3 bg-primary animate-pulse" />
            </div>
          )}
          {iframeFailed ? (
            <div className="w-full h-full overflow-y-auto px-6 py-8 pb-20 bg-[#FBF9F4] flex flex-col items-center justify-center text-center gap-3">
              <AlertCircle className="w-7 h-7 text-slate/70" />
              <div className="max-w-sm space-y-1">
                <p className="text-sm font-semibold text-charcoal">
                  This site does not allow embedded viewing
                </p>
                <p className="text-xs text-slate leading-relaxed">
                  {formatReadableDomain(safeUrl)} blocks inline frames. Open it directly in your
                  browser, or keep reading its details right here.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-charcoal text-white text-xs font-semibold hover:bg-charcoal/90 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in browser</span>
                </a>
                {context.opportunity && (
                  <button
                    type="button"
                    onClick={() => setWebsiteDisplayMode('reader')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-card-border bg-card-white text-charcoal text-xs font-semibold hover:bg-cream-fill transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>View details</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <iframe
              key={`${context.id}-${iframeVersion}`}
              src={safeUrl}
              title={context.title || formatReadableDomain(safeUrl) || 'Shared website'}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={() => setIframeLoading(false)}
              onError={() => {
                setIframeLoading(false);
                setIframeFailed(true);
              }}
              className={`w-full h-full border-0 bg-white ${isDragging ? 'pointer-events-none' : ''}`}
            />
          )}
        </div>
      );
    }

    // 2. Screenshot / Image
    if (context.type === 'screenshot' || context.type === 'image') {
      return (
        <div className="relative w-full h-full bg-[#121514] overflow-auto overscroll-contain flex items-center justify-center p-3 pb-20">
          {context.mediaUrl ? (
            <>
              <img
                src={context.mediaUrl}
                alt={pillIdentity?.label || 'Shared image'}
                onClick={() => setImageZoom((z) => (z === 1 ? 1.75 : 1))}
                style={{ transform: `scale(${imageZoom})`, transformOrigin: 'center center' }}
                className="max-w-full max-h-full object-contain rounded-lg transition-transform duration-200 cursor-zoom-in select-none"
                draggable={false}
              />
              <button
                type="button"
                onClick={() => setImageZoom((z) => (z === 1 ? 1.75 : 1))}
                aria-label={imageZoom > 1 ? 'Zoom out' : 'Zoom in'}
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/65 text-white backdrop-blur-md border border-white/15 flex items-center justify-center hover:bg-black/80 transition-colors cursor-pointer"
              >
                {imageZoom > 1 ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
              </button>
            </>
          ) : (
            <div className="text-center text-white/70 text-xs flex flex-col items-center gap-2">
              <ImageIcon className="w-7 h-7 opacity-60" />
              <span>Image preview unavailable</span>
            </div>
          )}
        </div>
      );
    }

    // 3. PDF Viewer
    if (context.type === 'pdf') {
      const pdfSrc = context.mediaUrl || safeUrl;
      return (
        <div className="relative w-full h-full bg-[#1C201E] overflow-hidden">
          {pdfSrc ? (
            <iframe
              src={pdfSrc}
              title={context.filename || 'PDF document'}
              className={`w-full h-full border-0 bg-white ${isDragging ? 'pointer-events-none' : ''}`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-white/75 text-xs gap-2 p-6 pb-20 text-center">
              <FileText className="w-8 h-8 opacity-70" />
              <p className="font-medium text-white">{context.filename || 'PDF document'}</p>
              <p className="text-white/60">Preview unavailable in this browser.</p>
            </div>
          )}
        </div>
      );
    }

    // 4. Document
    if (context.type === 'document') {
      return (
        <div className="w-full h-full overflow-y-auto overscroll-contain bg-[#FBF9F4] px-5 sm:px-8 py-6 pb-20">
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="flex items-start gap-3 border-b border-card-border pb-3">
              <FileText className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-charcoal break-words">
                  {context.filename || context.title || 'Document'}
                </h3>
                {context.size ? (
                  <p className="text-xs text-slate mt-0.5">
                    {(context.size / 1024).toFixed(0)} KB
                  </p>
                ) : null}
              </div>
            </div>
            {context.textContent ? (
              <pre className="whitespace-pre-wrap font-sans text-sm text-charcoal/90 leading-relaxed">
                {context.textContent}
              </pre>
            ) : (
              <div className="text-xs text-slate space-y-3 py-4">
                <p>Inline preview isn&apos;t available for this file format.</p>
                {(context.mediaUrl || safeUrl) && (
                  <a
                    href={context.mediaUrl || safeUrl || undefined}
                    download={context.filename || 'document'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-charcoal text-white font-semibold hover:bg-charcoal/90 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Open or download document</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    // 5. Social Media Post
    if (context.type === 'social_post') {
      const safeMedia = sanitizeSafeHttpUrl(context.mediaUrl);
      return (
        <div className="w-full h-full overflow-y-auto overscroll-contain bg-[#FBF9F4] px-5 sm:px-8 py-6 pb-20">
          <div className="max-w-xl mx-auto rounded-2xl border border-card-border bg-card-white p-5 space-y-3 shadow-[0_2px_12px_rgba(23,59,53,0.05)]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-charcoal truncate">
                  {context.author || 'Social post'}
                </p>
                {safeUrl && (
                  <p className="text-xs text-slate truncate">{formatReadableDomain(safeUrl)}</p>
                )}
              </div>
              {safeUrl && (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline flex-shrink-0"
                >
                  <span>Original</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            {(context.textContent || context.title) && (
              <p className="text-sm text-charcoal leading-relaxed whitespace-pre-wrap">
                {context.textContent || context.title}
              </p>
            )}
            {safeMedia && (
              <img
                src={safeMedia}
                alt={context.title || 'Post media'}
                className="w-full max-h-72 object-cover rounded-xl border border-card-border"
                referrerPolicy="no-referrer"
              />
            )}
          </div>
        </div>
      );
    }

    // 6. Opportunity (or Website reader fallback)
    if (context.type === 'opportunity' || websiteDisplayMode === 'reader') {
      const opp = context.opportunity;
      const safeHero = sanitizeSafeHttpUrl(opp?.imageUrl || context.mediaUrl);
      return (
        <div className="w-full h-full overflow-y-auto overscroll-contain bg-[#FBF9F4] px-5 sm:px-8 py-6 pb-20">
          <div className="max-w-2xl mx-auto space-y-4">
            {safeHero && (
              <div className="rounded-xl overflow-hidden border border-card-border bg-cream">
                <img
                  src={safeHero}
                  alt={opp?.title || context.title || 'Opportunity'}
                  className="w-full max-h-52 object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            )}
            <div className="space-y-1">
              {opp?.org || context.author ? (
                <p className="text-xs font-medium uppercase tracking-wide text-primary">
                  {opp?.org || context.author}
                </p>
              ) : null}
              <h2 className="font-editorial text-2xl sm:text-[26px] leading-tight text-charcoal">
                {opp?.title || context.title || 'Saved opportunity'}
              </h2>
            </div>
            {(opp?.deadline || opp?.award_value || opp?.location) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate border-y border-card-border py-2.5">
                {opp.deadline && <span>Deadline: <strong className="font-semibold text-charcoal">{opp.deadline}</strong></span>}
                {opp.award_value && <span>Amount: <strong className="font-semibold text-charcoal">{opp.award_value}</strong></span>}
                {opp.location && <span>Location: <strong className="font-semibold text-charcoal">{opp.location}</strong></span>}
              </div>
            )}
            {(opp?.description || context.textContent) && (
              <p className="text-sm text-charcoal/90 leading-relaxed whitespace-pre-wrap">
                {opp?.description || context.textContent}
              </p>
            )}
            {opp?.requirements && opp.requirements.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate">
                  Requirements
                </p>
                <ul className="space-y-1 text-sm text-charcoal/90 list-disc pl-5">
                  {opp.requirements.map((req, idx) => (
                    <li key={idx}>{req}</li>
                  ))}
                </ul>
              </div>
            )}
            {safeUrl && websiteDisplayMode === 'reader' && (
              <button
                type="button"
                onClick={() => setWebsiteDisplayMode('embed')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Switch back to live site</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    // 7. Idea / Selected text / Generic attachment
    return (
      <div className="w-full h-full overflow-y-auto overscroll-contain bg-[#FBF9F4] px-5 sm:px-8 py-6 pb-20">
        <div className="max-w-2xl mx-auto space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate">
            {getContextTypeIcon(context.type, 'w-3.5 h-3.5 text-primary')}
            <span>{pillIdentity?.subtitle || 'Captured context'}</span>
          </div>
          {context.title && context.type === 'idea' && (
            <h3 className="font-editorial text-2xl text-charcoal leading-snug">{context.title}</h3>
          )}
          <p className="text-sm sm:text-[15px] text-charcoal leading-relaxed whitespace-pre-wrap">
            {context.textContent || context.userProvidedContext || pillIdentity?.fullText}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className="relative flex flex-col flex-1 min-w-0 h-full overflow-hidden bg-cream"
    >
      {/* Upper Region: Context Viewer (kept mounted when a context exists so iframes/scroll stay alive) */}
      {context && (
        <div
          aria-hidden={!showingSplit}
          style={showingSplit ? { height: `${splitRatio * 100}%` } : undefined}
          className={
            showingSplit
              ? `relative w-full flex-shrink-0 overflow-hidden bg-white ${
                  isDragging ? '' : 'transition-[height] duration-250 ease-out'
                }`
              : 'hidden'
          }
        >
          {renderViewerBody()}

          {/* X-inspired floating dark translucent toolbar positioned cleanly above the curved lower panel edge */}
          <div
            className="absolute inset-x-0 bottom-7 z-30 flex items-center justify-center px-3 sm:px-4 pointer-events-none"
            style={{ paddingLeft: 'max(0.75rem, env(safe-area-inset-left))', paddingRight: 'max(0.75rem, env(safe-area-inset-right))' }}
          >
            <div className="pointer-events-auto flex items-center gap-2 w-full max-w-md justify-center">
              {/* A. Close button (returns to full chat without deleting context or messages) */}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close context viewer"
                title="Back to chat"
                className="w-10 h-10 rounded-full bg-black/78 hover:bg-black/90 text-white backdrop-blur-md border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.28)] flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer"
              >
                <X className="w-[18px] h-[18px]" strokeWidth={2.2} />
              </button>

              {/* B. Dynamic Context URL/Content Pill + Overflow menu */}
              <div ref={pillDetailsRef} className="relative flex-1 min-w-0 max-w-[260px]">
                <div className="h-10 rounded-full bg-black/78 text-white backdrop-blur-md border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.28)] flex items-center pl-3.5 pr-1 gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setOverflowOpen(false);
                      setPillDetailsOpen((prev) => !prev);
                    }}
                    title={pillIdentity?.fullText}
                    aria-label={`Active context: ${pillIdentity?.fullText || 'Context'}`}
                    className="flex-1 min-w-0 text-left text-[13px] font-medium text-white/95 truncate cursor-pointer py-1.5 focus-visible:outline-none"
                  >
                    {pillIdentity?.label}
                  </button>

                  {overflowActions.length > 0 && (
                    <div ref={overflowRef} className="relative flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPillDetailsOpen(false);
                          setOverflowOpen((prev) => !prev);
                        }}
                        aria-label="More context options"
                        aria-haspopup="menu"
                        aria-expanded={overflowOpen}
                        className="w-8 h-8 rounded-full hover:bg-white/15 text-white/90 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {overflowOpen && (
                        <div
                          role="menu"
                          className="absolute right-0 bottom-full mb-2.5 w-48 rounded-2xl bg-[#1F2122]/92 text-white backdrop-blur-xl border border-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.38)] p-1.5 z-50 animate-fade-in"
                        >
                          {overflowActions.map((action) => (
                            <button
                              key={action.id}
                              type="button"
                              role="menuitem"
                              onClick={() => void handleOverflowAction(action)}
                              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-[13.5px] font-medium text-white/95 hover:bg-white/12 transition-colors cursor-pointer"
                            >
                              {copiedKey === action.id ? (
                                <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                              ) : (
                                getOverflowActionIcon(action.id)
                              )}
                              <span>{copiedKey === action.id ? 'Copied' : action.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Full underlying URL / title / description popover */}
                {pillDetailsOpen && pillIdentity && (
                  <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2.5 w-64 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#1F2122]/94 text-white backdrop-blur-xl border border-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.38)] px-3.5 py-3 z-50 animate-fade-in space-y-1">
                    {pillIdentity.subtitle && (
                      <p className="text-[11px] font-medium text-white/60 truncate">
                        {pillIdentity.subtitle}
                      </p>
                    )}
                    <p className="text-xs leading-relaxed text-white/95 break-words">
                      {pillIdentity.fullText}
                    </p>
                  </div>
                )}
              </div>

              {/* C. Context Document Icon (opens linked context drawer) */}
              {onOpenContextDetails && (
                <button
                  type="button"
                  onClick={onOpenContextDetails}
                  aria-label="Open context details"
                  title="Context details"
                  className="w-10 h-10 rounded-full bg-black/78 hover:bg-black/90 text-white backdrop-blur-md border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.28)] flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer"
                >
                  {getContextTypeIcon(context.type, 'w-[17px] h-[17px]')}
                </button>
              )}

              {/* D. Refresh/reload action (only for reloadable website content) */}
              {showRefreshButton && (
                <button
                  type="button"
                  onClick={handleRefresh}
                  aria-label="Reload page"
                  title="Reload"
                  className="w-10 h-10 rounded-full bg-black/78 hover:bg-black/90 text-white backdrop-blur-md border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.28)] flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer"
                >
                  <RotateCw
                    className={`w-[17px] h-[17px] ${iframeLoading ? 'animate-spin' : ''}`}
                    strokeWidth={2}
                  />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lower Region: Existing CLNCH Chat Workspace (curved upper corners + centred drag handle in split-view) */}
      <div
        className={`relative flex flex-col flex-1 min-h-0 min-w-0 bg-cream overflow-hidden ${
          showingSplit
            ? '-mt-5 z-20 rounded-t-[24px] shadow-[0_-10px_28px_rgba(17,24,20,0.16)] border-t border-card-border/70'
            : ''
        }`}
      >
        {showingSplit && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="horizontal"
            aria-label="Resize context viewer and conversation"
            onPointerDown={handleDividerPointerDown}
            onPointerMove={handleDividerPointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onKeyDown={handleDividerKeyDown}
            className="flex-shrink-0 w-full h-6 flex items-center justify-center cursor-row-resize touch-none select-none bg-cream rounded-t-[24px] z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/35 group"
          >
            <div
              className={`w-10 h-1 rounded-full transition-colors ${
                isDragging ? 'bg-charcoal/55' : 'bg-charcoal/25 group-hover:bg-charcoal/45'
              }`}
            />
          </div>
        )}

        {/* Always-mounted real CLNCH chat surface */}
        <div className="flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden relative">
          {children}
        </div>
      </div>

      {/* Full-size Image Lightbox when triggered from overflow menu */}
      {imageLightboxOpen && context?.mediaUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pillIdentity?.label || 'Image preview'}
          onClick={() => setImageLightboxOpen(false)}
          className="fixed inset-0 z-[130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setImageLightboxOpen(false)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={context.mediaUrl}
            alt={pillIdentity?.label || 'Image preview'}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
