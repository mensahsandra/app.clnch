import { useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  ArrowUpRight,
  GitBranch,
  Plus,
  Check,
  Sparkles,
  Bookmark,
  Archive,
  Clock,
  Globe,
  FileText,
  Image as ImageIcon,
  StickyNote,
  MessageSquare,
  Pencil,
} from 'lucide-react';
import type {
  CanonicalCapture,
  CanonicalThread,
  RelationshipSuggestion,
  ThreadPurposeType,
} from '../services/unifiedContextService';

interface CaptureDetailModalProps {
  capture: CanonicalCapture | null;
  allThreads: CanonicalThread[];
  suggestions: RelationshipSuggestion[];
  isBookmarked: boolean;
  onClose: () => void;
  onConnectThread: (captureId: string, threadId: string, reason?: string) => void;
  onUnlinkThread: (captureId: string, threadId: string) => void;
  onCreateThreadAndConnect: (params: {
    captureId: string;
    title: string;
    purpose: string;
    threadType: ThreadPurposeType;
  }) => void;
  onAcceptSuggestion: (captureId: string, suggestion: RelationshipSuggestion) => void;
  onDismissSuggestion: (captureId: string, threadId: string) => void;
  onUpdateUserReason: (captureId: string, reason: string) => void;
  onOpenThread: (threadId: string) => void;
  onOpenConversation: (capture: CanonicalCapture) => void;
  onToggleBookmark: (captureId: string) => void;
  onArchiveCapture: (capture: CanonicalCapture) => void;
}

const THREAD_TYPE_LABELS: Record<ThreadPurposeType, string> = {
  application: 'Application',
  research: 'Research',
  product: 'Product',
  exploratory: 'Exploratory',
};

function CaptureTypeIcon({ type }: { type: CanonicalCapture['captureType'] }) {
  if (type === 'screenshot') return <ImageIcon className="w-4 h-4 text-[#215B52]" />;
  if (type === 'document') return <FileText className="w-4 h-4 text-[#3F5C30]" />;
  if (type === 'note') return <StickyNote className="w-4 h-4 text-[#A26B13]" />;
  if (type === 'conversation') return <MessageSquare className="w-4 h-4 text-[#285366]" />;
  return <Globe className="w-4 h-4 text-[#D25F21]" />;
}

export default function CaptureDetailModal({
  capture,
  allThreads,
  suggestions,
  isBookmarked,
  onClose,
  onConnectThread,
  onUnlinkThread,
  onCreateThreadAndConnect,
  onAcceptSuggestion,
  onDismissSuggestion,
  onUpdateUserReason,
  onOpenThread,
  onOpenConversation,
  onToggleBookmark,
  onArchiveCapture,
}: CaptureDetailModalProps) {
  const [editingReason, setEditingReason] = useState(false);
  const [reasonDraft, setReasonDraft] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const [showNewThreadForm, setShowNewThreadForm] = useState(false);
  const [newThreadTitle, setNewThreadTitle] = useState('');
  const [newThreadPurpose, setNewThreadPurpose] = useState('');
  const [newThreadType, setNewThreadType] = useState<ThreadPurposeType>('exploratory');

  useEffect(() => {
    if (!capture) return;
    setReasonDraft(capture.userReason || '');
    setEditingReason(false);
    setShowPicker(false);
    setShowNewThreadForm(false);
    setNewThreadTitle('');
    setNewThreadPurpose('');
    setNewThreadType('exploratory');
  }, [capture?.id]);

  useEffect(() => {
    if (!capture) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [capture, onClose]);

  if (!capture) return null;

  const threadById = new Map<string, CanonicalThread>(allThreads.map((t) => [t.id, t]));
  const connectedThreads = capture.connectedThreadIds
    .map((tid) => threadById.get(tid))
    .filter((t): t is CanonicalThread => Boolean(t));

  const unconnectedThreads = allThreads.filter(
    (t) => !capture.connectedThreadIds.includes(t.id)
  );

  const formattedDateTime = new Date(capture.timestampMs).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const handleSaveReason = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateUserReason(capture.id, reasonDraft);
    setEditingReason(false);
  };

  const handleCreateThread = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newThreadTitle.trim()) return;
    onCreateThreadAndConnect({
      captureId: capture.id,
      title: newThreadTitle.trim(),
      purpose: newThreadPurpose.trim(),
      threadType: newThreadType,
    });
    setNewThreadTitle('');
    setNewThreadPurpose('');
    setShowNewThreadForm(false);
    setShowPicker(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/40 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={capture.title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-cream border border-card-border shadow-2xl p-5 sm:p-7 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Provenance Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate mb-1.5">
              <span className="inline-flex items-center gap-1.5 font-semibold text-body capitalize">
                <CaptureTypeIcon type={capture.captureType} />
                {capture.captureType}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3.5 h-3.5" />
                {formattedDateTime}
              </span>
              <span aria-hidden="true">·</span>
              <span>{capture.domain || capture.sourceLabel}</span>
            </div>
            <h2 className="text-[20px] sm:text-[22px] font-bold text-charcoal leading-snug">
              {capture.title}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => onToggleBookmark(capture.id)}
              aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark capture'}
              className="w-9 h-9 rounded-full bg-card-white border border-card-border flex items-center justify-center text-body hover:bg-cream-fill cursor-pointer"
            >
              <Bookmark
                className={`w-4 h-4 ${isBookmarked ? 'fill-warm-accent text-warm-accent' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close capture details"
              className="w-9 h-9 rounded-full bg-card-white border border-card-border flex items-center justify-center text-body hover:bg-cream-fill cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Original Source & Thumbnail Preview */}
        {(capture.thumbnailUrl || capture.sourceUrl || capture.fileName || capture.rawContent) && (
          <div className="rounded-2xl bg-card-white border border-card-border p-4 space-y-3">
            {capture.thumbnailUrl && (
              <div className="rounded-xl overflow-hidden border border-card-border max-h-56 bg-[#E9EEE8]">
                <img
                  src={capture.thumbnailUrl}
                  alt={capture.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {capture.fileName && (
              <div className="flex items-center justify-between text-xs text-body bg-[#E9EEE8] rounded-xl px-3 py-2">
                <span className="font-semibold truncate">{capture.fileName}</span>
                <span className="text-slate flex-shrink-0">
                  {[capture.fileType, capture.fileSize].filter(Boolean).join(' · ')}
                </span>
              </div>
            )}

            {capture.rawContent && (
              <div>
                <p className="text-[11.5px] font-semibold text-slate mb-1">
                  Captured content
                </p>
                <p className="text-[13.5px] text-charcoal leading-relaxed whitespace-pre-wrap">
                  {capture.rawContent}
                </p>
              </div>
            )}

            {capture.sourceUrl && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs text-slate truncate">{capture.sourceUrl}</span>
                <a
                  href={capture.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
                >
                  <span>Visit source</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        )}

        {/* User Reason vs AI Interpretation (strictly distinguished) */}
        <div className="space-y-3">
          <div className="rounded-2xl bg-card-white border border-card-border p-4">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-bold text-charcoal">Why you saved this</span>
              {!editingReason && (
                <button
                  type="button"
                  onClick={() => setEditingReason(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate hover:text-primary cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{capture.userReason ? 'Edit' : 'Add reason'}</span>
                </button>
              )}
            </div>

            {editingReason ? (
              <form onSubmit={handleSaveReason} className="space-y-2">
                <textarea
                  rows={2}
                  value={reasonDraft}
                  onChange={(e) => setReasonDraft(e.target.value)}
                  placeholder="Why does this matter or how might you use it?"
                  className="w-full rounded-xl border border-card-border bg-cream px-3 py-2 text-[13px] text-charcoal focus:outline-none focus:border-primary"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReasonDraft(capture.userReason || '');
                      setEditingReason(false);
                    }}
                    className="px-3 py-1 rounded-full border border-card-border text-xs font-medium text-body hover:bg-cream-fill/60 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer"
                  >
                    Save reason
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-[13.5px] text-body leading-relaxed">
                {capture.userReason || (
                  <span className="text-slate italic">
                    No personal reason recorded yet.
                  </span>
                )}
              </p>
            )}
          </div>

          {capture.aiInterpretation && (
            <div className="rounded-2xl bg-[#E9EEE8]/75 border border-card-border p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-charcoal mb-1">
                <Sparkles className="w-3.5 h-3.5 text-warm-accent" />
                <span>AI interpretation</span>
                <span className="text-[11px] font-normal text-slate">
                  · Derived from source (unconfirmed context)
                </span>
              </div>
              <p className="text-[13px] text-body leading-relaxed">
                {capture.aiInterpretation}
              </p>
            </div>
          )}
        </div>

        {/* Connected Threads Section (Required Section 4) */}
        <section
          aria-label="Connected Threads"
          className="rounded-2xl bg-card-white border border-card-border p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-[14.5px] font-bold text-charcoal flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-primary" />
                <span>Connected Threads</span>
              </h3>
              <p className="text-xs text-slate mt-0.5">
                Connect this capture to one or more threads without duplicating it.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowPicker((prev) => !prev);
                  setShowNewThreadForm(false);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-cream-fill text-charcoal text-xs font-semibold hover:bg-pale-teal/65 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-primary" />
                <span>Connect thread</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowNewThreadForm((prev) => !prev);
                  setShowPicker(false);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-card-white border border-card-border text-charcoal text-xs font-semibold hover:bg-cream-fill/60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New thread</span>
              </button>
            </div>
          </div>

          {connectedThreads.length === 0 ? (
            <p className="text-xs text-slate py-1">
              Not connected to any thread yet. This capture stays safely preserved on its own.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {connectedThreads.map((thr) => (
                <div
                  key={thr.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-cream border border-card-border pl-3 pr-1.5 py-1 text-xs font-semibold text-charcoal"
                >
                  <button
                    type="button"
                    onClick={() => onOpenThread(thr.id)}
                    className="hover:text-primary transition-colors cursor-pointer truncate max-w-[200px]"
                    title="Open in Threads workspace"
                  >
                    {thr.title}
                  </button>
                  <span className="text-[10.5px] font-normal text-slate">
                    · {THREAD_TYPE_LABELS[thr.threadType]}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUnlinkThread(capture.id, thr.id)}
                    aria-label={`Remove connection to ${thr.title}`}
                    title="Remove connection (keeps capture)"
                    className="w-5 h-5 rounded-full flex items-center justify-center text-slate hover:bg-[#FEF3F2] hover:text-[#B42318] transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Existing Thread Selector (Multi-link without navigating away) */}
          {showPicker && (
            <div className="rounded-xl bg-cream border border-card-border p-3 space-y-2">
              <p className="text-xs font-semibold text-body">
                Select threads to connect:
              </p>
              {unconnectedThreads.length === 0 ? (
                <p className="text-xs text-slate">
                  Already connected to all existing threads, or create a new thread.
                </p>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {unconnectedThreads.map((thr) => (
                    <button
                      key={thr.id}
                      type="button"
                      onClick={() =>
                        onConnectThread(capture.id, thr.id, 'Connected by user from Capture detail')
                      }
                      className="w-full px-3 py-2 rounded-lg bg-card-white border border-card-border hover:border-primary text-left flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
                    >
                      <span className="font-semibold text-charcoal truncate">
                        {thr.title}
                      </span>
                      <span className="text-[11px] text-slate flex-shrink-0">
                        {THREAD_TYPE_LABELS[thr.threadType]}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Create New Thread from Capture (stays in Captures workspace!) */}
          {showNewThreadForm && (
            <form
              onSubmit={handleCreateThread}
              className="rounded-xl bg-cream border border-card-border p-3.5 space-y-2.5"
            >
              <p className="text-xs font-bold text-charcoal">
                Create a new Thread connected to this Capture
              </p>
              <input
                type="text"
                value={newThreadTitle}
                onChange={(e) => setNewThreadTitle(e.target.value)}
                placeholder="Thread name (e.g. Energy Infrastructure Research)"
                className="w-full rounded-lg border border-card-border bg-card-white px-3 py-1.5 text-xs text-charcoal focus:outline-none focus:border-primary"
              />
              <input
                type="text"
                value={newThreadPurpose}
                onChange={(e) => setNewThreadPurpose(e.target.value)}
                placeholder="What is the goal or question of this thread?"
                className="w-full rounded-lg border border-card-border bg-card-white px-3 py-1.5 text-xs text-charcoal focus:outline-none focus:border-primary"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(['application', 'research', 'product', 'exploratory'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNewThreadType(t)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                        newThreadType === t
                          ? 'bg-cream-fill text-charcoal border border-sage-accent/55'
                          : 'bg-card-white border border-card-border text-body'
                      }`}
                    >
                      {THREAD_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewThreadForm(false)}
                    className="px-2.5 py-1 text-xs text-slate cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newThreadTitle.trim()}
                    className="px-3.5 py-1 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    Create & Connect
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>

        {/* Intelligent Relationship Suggestions (Explainable, approval-gated) */}
        {suggestions.length > 0 && (
          <section
            aria-label="Suggested thread connections"
            className="rounded-2xl bg-cream-fill/55 border border-pale-teal p-4 space-y-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-charcoal">
              <Sparkles className="w-3.5 h-3.5 text-warm-accent" />
              <span>Suggested Threads</span>
            </div>
            <div className="space-y-2">
              {suggestions.map((sug) => (
                <div
                  key={sug.threadId}
                  className="rounded-xl bg-card-white border border-card-border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-charcoal">
                      May relate to {sug.threadTitle}
                    </p>
                    <p className="text-[11.5px] text-body mt-0.5">{sug.reason}</p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => onAcceptSuggestion(capture.id, sug)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-primary hover:bg-primary-hover text-white text-[11.5px] font-semibold cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      <span>Connect</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissSuggestion(capture.id, sug.threadId)}
                      className="px-2.5 py-1 rounded-full border border-card-border text-[11.5px] font-medium text-body hover:bg-cream-fill/60 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-card-border">
          <button
            type="button"
            onClick={() => {
              onArchiveCapture(capture);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[#B42318] hover:bg-[#FEF3F2] transition-colors cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archive capture</span>
          </button>

          {capture.sessionId && (
            <button
              type="button"
              onClick={() => onOpenConversation(capture)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <span>Open conversation</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
