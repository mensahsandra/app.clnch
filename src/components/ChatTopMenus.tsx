import {
  useState,
  useRef,
  useEffect,
  useMemo,
  type RefObject,
} from 'react';
import {
  Plus,
  MessageSquare,
  ChevronDown,
  ChevronRight,
  Pencil,
  Pin,
  Lock,
  Unlock,
  Share,
  X,
  Trash2,
  FolderInput,
  MoreHorizontal,
  FolderOpen,
  Compass,
  ListChecks,
  Target,
  Check,
  Loader2,
  Flag,
  Unlink,
} from 'lucide-react';
import type { ApplicationSession } from '../types';
import type { CanonicalThread } from '../services/unifiedContextService';
import type { StoredGoal } from '../services/goalService';

export type WorkspaceDrawerTab = 'context' | 'artifacts' | 'checklist';

export interface ChatTopMenusProps {
  sessions: ApplicationSession[];
  activeSessionId: string | null;
  chatTitle: string;
  isNewChatMode: boolean;
  isEditingTitle: boolean;
  editingTitleValue: string;
  titleInputRef: RefObject<HTMLInputElement | null>;
  onEditingTitleChange: (val: string) => void;
  onStartEditingTitle: () => void;
  onCommitTitle: () => void;
  onCancelEditingTitle: () => void;
  pinnedIds: string[];
  lockedIds: string[];
  currentProjectId?: string;
  projects: CanonicalThread[];
  onNewChat: () => void;
  onSelectSession: (sessionId: string) => void;
  onTogglePin: () => void;
  onToggleLock: () => void;
  onShare: () => void;
  onCloseChat: () => void;
  onRequestDelete: () => void;
  onMoveToProject: (project: CanonicalThread) => void;
  onCreateProjectAndMove: (title: string) => void;
  shareCopied: boolean;
  showArtifacts: boolean;
  activeDrawerTab?: WorkspaceDrawerTab;
  artifactsCount: number;
  checklistProgressLabel?: string;
  onToggleArtifacts: () => void;
  onOpenDrawerTab?: (tab: WorkspaceDrawerTab) => void;
  isOpportunityContext?: boolean;
  assessing?: boolean;
  hasAssessment?: boolean;
  fitRatingLabel?: string;
  onAssessFit?: () => void;
  activeGoals?: StoredGoal[];
  linkedGoal?: StoredGoal | null;
  classificationLabel?: string;
  onLinkToGoal?: (goal: StoredGoal) => void;
  onUnlinkGoal?: () => void;
}

function ChatHistoryMarqueeRow({
  session,
  isActive,
  isPinned,
  isLocked,
  onSelect,
}: {
  session: ApplicationSession;
  isActive: boolean;
  isPinned: boolean;
  isLocked: boolean;
  onSelect: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  const measureOverflow = () => {
    const container = containerRef.current;
    const textEl = measureRef.current;
    if (!container || !textEl) return;
    const diff = textEl.scrollWidth - container.clientWidth;
    setOverflowPx(diff > 4 ? diff : 0);
  };

  useEffect(() => {
    measureOverflow();
  }, [session.opportunity_title]);

  const title = session.opportunity_title || 'Untitled chat';
  const durationSec = overflowPx > 0 ? Math.max(2.6, (overflowPx + 40) / 36) : 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      onMouseEnter={measureOverflow}
      onFocus={measureOverflow}
      title={title}
      className={`chat-history-item group/item w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-[13px] transition-colors cursor-pointer ${
        isActive
          ? 'bg-burnt-orange/12 text-charcoal font-semibold'
          : 'text-charcoal/85 hover:bg-cream-fill hover:text-charcoal font-medium'
      }`}
    >
      {(isPinned || isLocked) && (
        <span className="flex items-center gap-0.5 flex-shrink-0">
          {isPinned && <Pin className="w-3 h-3 text-burnt-orange fill-burnt-orange" />}
          {isLocked && <Lock className="w-3 h-3 text-slate/70" />}
        </span>
      )}

      <div ref={containerRef} className="relative flex-1 min-w-0 overflow-hidden whitespace-nowrap">
        {/* Invisible single-line ruler to compute true text width */}
        <span
          ref={measureRef}
          aria-hidden="true"
          className="absolute invisible pointer-events-none whitespace-nowrap"
        >
          {title}
        </span>

        {overflowPx > 0 ? (
          <span
            className="inline-block whitespace-nowrap chat-title-marquee-active"
            style={
              {
                '--marquee-offset': `-${overflowPx + 10}px`,
                '--marquee-duration': `${durationSec.toFixed(2)}s`,
              } as Record<string, string>
            }
          >
            {title}
          </span>
        ) : (
          <span className="block truncate">{title}</span>
        )}
      </div>
    </button>
  );
}

export default function ChatTopMenus({
  sessions,
  activeSessionId,
  chatTitle,
  isNewChatMode,
  isEditingTitle,
  editingTitleValue,
  titleInputRef,
  onEditingTitleChange,
  onStartEditingTitle,
  onCommitTitle,
  onCancelEditingTitle,
  pinnedIds,
  lockedIds,
  currentProjectId,
  projects,
  onNewChat,
  onSelectSession,
  onTogglePin,
  onToggleLock,
  onShare,
  onCloseChat,
  onRequestDelete,
  onMoveToProject,
  onCreateProjectAndMove,
  shareCopied,
  showArtifacts,
  activeDrawerTab = 'context',
  artifactsCount,
  checklistProgressLabel,
  onToggleArtifacts,
  onOpenDrawerTab,
  isOpportunityContext,
  assessing,
  hasAssessment,
  fitRatingLabel,
  onAssessFit,
  activeGoals = [],
  linkedGoal = null,
  classificationLabel,
  onLinkToGoal,
  onUnlinkGoal,
}: ChatTopMenusProps) {
  const [sandwichOpen, setSandwichOpen] = useState(false);
  const [chatsExpanded, setChatsExpanded] = useState(false);
  const [titleMenuOpen, setTitleMenuOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [goalMenuOpen, setGoalMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const sandwichRef = useRef<HTMLDivElement>(null);
  const titleMenuRef = useRef<HTMLDivElement>(null);
  const goalMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const isPinned = Boolean(activeSessionId && pinnedIds.includes(activeSessionId));
  const isLocked = Boolean(activeSessionId && lockedIds.includes(activeSessionId));

  // Sorted chat history: pinned first, then most recent
  const sortedSessions = useMemo(() => {
    return [...sessions]
      .filter((s) => s.status !== 'archived')
      .sort((a, b) => {
        const ap = pinnedIds.includes(a.id);
        const bp = pinnedIds.includes(b.id);
        if (ap && !bp) return -1;
        if (!ap && bp) return 1;
        return new Date(b.last_active_at).getTime() - new Date(a.last_active_at).getTime();
      });
  }, [sessions, pinnedIds]);

  // Close goal dropdown when switching conversations or starting a new chat
  useEffect(() => {
    setGoalMenuOpen(false);
  }, [activeSessionId, isNewChatMode]);

  // Close menus on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (sandwichRef.current && !sandwichRef.current.contains(target)) {
        setSandwichOpen(false);
        setChatsExpanded(false);
      }
      if (titleMenuRef.current && !titleMenuRef.current.contains(target)) {
        setTitleMenuOpen(false);
        setProjectMenuOpen(false);
      }
      if (goalMenuRef.current && !goalMenuRef.current.contains(target)) {
        setGoalMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, []);

  // Keyboard shortcuts when title menu is open (R = Rename, P = Pin, A = Close/Archive, Escape = close menus)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSandwichOpen(false);
        setChatsExpanded(false);
        setTitleMenuOpen(false);
        setProjectMenuOpen(false);
        setGoalMenuOpen(false);
        setMoreMenuOpen(false);
        return;
      }

      if (!titleMenuOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const lower = e.key.toLowerCase();
      if (lower === 'r' && activeSessionId && !isLocked) {
        e.preventDefault();
        setTitleMenuOpen(false);
        onStartEditingTitle();
      } else if (lower === 'p' && activeSessionId) {
        e.preventDefault();
        onTogglePin();
        setTitleMenuOpen(false);
      } else if (lower === 'a' && activeSessionId) {
        e.preventDefault();
        setTitleMenuOpen(false);
        onCloseChat();
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    titleMenuOpen,
    activeSessionId,
    isLocked,
    onStartEditingTitle,
    onTogglePin,
    onCloseChat,
  ]);

  const handleCreateProject = () => {
    const clean = newProjectTitle.trim();
    if (!clean) return;
    onCreateProjectAndMove(clean);
    setNewProjectTitle('');
    setProjectMenuOpen(false);
    setTitleMenuOpen(false);
  };

  const showGoalControls =
    !isNewChatMode &&
    Boolean(activeSessionId) &&
    Boolean(linkedGoal || activeGoals.length > 0) &&
    Boolean(onLinkToGoal || onUnlinkGoal);

  return (
    <header className="h-[60px] flex items-center justify-between gap-2 sm:gap-3 px-4 sm:px-6 flex-shrink-0 relative z-30">
      {/* Top-Left: Two-Line Sandwich Menu + Title Pill Dropdown */}
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
        {/* Two-line Sandwich Button */}
        <div className="relative shrink-0" ref={sandwichRef}>
          <button
            type="button"
            onClick={() => {
              setSandwichOpen((prev) => {
                const next = !prev;
                if (!next) setChatsExpanded(false);
                return next;
              });
              setTitleMenuOpen(false);
              setGoalMenuOpen(false);
              setMoreMenuOpen(false);
            }}
            aria-label="Open chat navigation menu"
            aria-expanded={sandwichOpen}
            className="h-9 w-11 rounded-full bg-cream-fill/95 border border-card-border shadow-[0_1px_4px_rgba(34,26,18,0.05)] flex items-center justify-center text-charcoal hover:bg-card-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange"
          >
            <svg
              className="w-4 h-3.5"
              viewBox="0 0 18 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <line x1="2" y1="4.5" x2="16" y2="4.5" />
              <line x1="2" y1="9.5" x2="16" y2="9.5" />
            </svg>
          </button>

          {sandwichOpen && (
            <div
              className={`absolute left-0 top-full mt-2 rounded-2xl bg-card-white border border-card-border shadow-[0_14px_38px_rgba(25,18,12,0.13)] py-2 px-1.5 z-50 transition-all duration-150 origin-top-left animate-fade-in ${
                chatsExpanded ? 'w-64' : 'w-48'
              }`}
            >
              {/* New chat */}
              <button
                type="button"
                onClick={() => {
                  setSandwichOpen(false);
                  setChatsExpanded(false);
                  onNewChat();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill transition-colors text-left cursor-pointer"
              >
                <Plus className="w-4 h-4 text-charcoal/80" />
                <span>New chat</span>
              </button>

              {/* Dashed separator */}
              <div className="my-1.5 mx-2.5 border-t border-dashed border-card-border" />

              {/* Chats trigger */}
              <button
                type="button"
                onClick={() => setChatsExpanded((v) => !v)}
                aria-expanded={chatsExpanded}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition-colors text-left cursor-pointer ${
                  chatsExpanded
                    ? 'bg-cream-fill text-charcoal'
                    : 'text-charcoal hover:bg-cream-fill'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <MessageSquare className="w-4 h-4 text-charcoal/80" />
                  <span>Chats</span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate/70 transition-transform duration-150 ${
                    chatsExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Extended downward menu: short dashed line + chat history */}
              {chatsExpanded && (
                <div className="pt-1.5 pb-0.5 animate-fade-in">
                  {/* Short dashed line */}
                  <div className="my-1.5 flex justify-center" aria-hidden="true">
                    <div className="w-12 border-t-[1.5px] border-dashed border-slate/45" />
                  </div>

                  {/* Scrollable chat history */}
                  <div className="max-h-64 overflow-y-auto scrollbar-thin px-0.5 space-y-0.5">
                    {sortedSessions.length === 0 ? (
                      <p className="px-3 py-3 text-xs text-slate/70 text-center">
                        No saved chats yet.
                      </p>
                    ) : (
                      sortedSessions.map((sess) => {
                        const isActive = !isNewChatMode && sess.id === activeSessionId;
                        return (
                          <div key={sess.id}>
                            <ChatHistoryMarqueeRow
                              session={sess}
                              isActive={isActive}
                              isPinned={pinnedIds.includes(sess.id)}
                              isLocked={lockedIds.includes(sess.id)}
                              onSelect={() => {
                                setSandwichOpen(false);
                                setChatsExpanded(false);
                                onSelectSession(sess.id);
                              }}
                            />
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Heading / Title Pill with Downward Arrow */}
        <div className="relative min-w-0" ref={titleMenuRef}>
          {isEditingTitle ? (
            <div className="h-9 rounded-full bg-card-white border border-burnt-orange/50 shadow-xs px-3.5 flex items-center gap-1.5 min-w-[200px] sm:min-w-[260px]">
              <input
                ref={titleInputRef}
                value={editingTitleValue}
                onChange={(e) => onEditingTitleChange(e.target.value)}
                onBlur={onCommitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onCommitTitle();
                  if (e.key === 'Escape') onCancelEditingTitle();
                }}
                autoFocus
                className="w-full bg-transparent text-[13px] font-semibold text-charcoal focus:outline-none"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleMenuOpen((v) => !v);
                setProjectMenuOpen(false);
                setSandwichOpen(false);
                setChatsExpanded(false);
                setGoalMenuOpen(false);
                setMoreMenuOpen(false);
              }}
              aria-expanded={titleMenuOpen}
              className="h-9 w-full max-w-[180px] sm:max-w-[230px] lg:max-w-[320px] rounded-full bg-cream-fill/95 border border-card-border shadow-[0_1px_4px_rgba(34,26,18,0.05)] px-3.5 flex items-center gap-2 text-[13px] font-semibold text-charcoal hover:bg-card-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange"
            >
              {isLocked && <Lock className="w-3.5 h-3.5 text-slate flex-shrink-0" />}
              <span className="truncate">{isNewChatMode ? 'New chat' : chatTitle}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-charcoal/70 flex-shrink-0 transition-transform duration-150 ${
                  titleMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}

          {/* Title Dropdown Menu (Rename, Pin, Lock, Share, Close, Delete, Move to project >) */}
          {titleMenuOpen && !isEditingTitle && (
            <div className="absolute left-0 top-full mt-2 w-60 rounded-2xl bg-card-white border border-card-border shadow-[0_14px_40px_rgba(25,18,12,0.14)] py-1.5 px-1.5 z-50 animate-fade-in">
              <button
                type="button"
                disabled={!activeSessionId || isLocked}
                title={isLocked ? 'Unlock chat to rename' : undefined}
                onClick={() => {
                  setTitleMenuOpen(false);
                  onStartEditingTitle();
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Pencil className="w-4 h-4 text-charcoal/75" />
                  <span>Rename</span>
                </span>
                <span className="text-[11px] font-medium text-slate/60">R</span>
              </button>

              <button
                type="button"
                disabled={!activeSessionId}
                onClick={() => {
                  onTogglePin();
                  setTitleMenuOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Pin
                    className={`w-4 h-4 ${
                      isPinned ? 'text-burnt-orange fill-burnt-orange' : 'text-charcoal/75'
                    }`}
                  />
                  <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                </span>
                <span className="text-[11px] font-medium text-slate/60">P</span>
              </button>

              <button
                type="button"
                disabled={!activeSessionId}
                onClick={() => {
                  onToggleLock();
                  setTitleMenuOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  {isLocked ? (
                    <Unlock className="w-4 h-4 text-burnt-orange" />
                  ) : (
                    <Lock className="w-4 h-4 text-charcoal/75" />
                  )}
                  <span>{isLocked ? 'Unlock' : 'Lock'}</span>
                </span>
              </button>

              <button
                type="button"
                disabled={!activeSessionId}
                onClick={() => {
                  onShare();
                  setTitleMenuOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Share className="w-4 h-4 text-charcoal/75" />
                  <span>{shareCopied ? 'Link copied' : 'Share'}</span>
                </span>
              </button>

              <button
                type="button"
                disabled={!activeSessionId}
                onClick={() => {
                  setTitleMenuOpen(false);
                  onCloseChat();
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <X className="w-4 h-4 text-charcoal/75" />
                  <span>Close</span>
                </span>
                <span className="text-[11px] font-medium text-slate/60">A</span>
              </button>

              <button
                type="button"
                disabled={!activeSessionId || isLocked}
                title={isLocked ? 'Unlock chat to delete' : undefined}
                onClick={() => {
                  setTitleMenuOpen(false);
                  onRequestDelete();
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 className="w-4 h-4" />
                  <span>Delete</span>
                </span>
              </button>

              <div className="my-1.5 mx-2.5 border-t border-card-border/75" />

              {/* Move to project submenu */}
              <div className="relative">
                <button
                  type="button"
                  disabled={!activeSessionId}
                  onClick={() => setProjectMenuOpen((v) => !v)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                    projectMenuOpen
                      ? 'bg-cream-fill text-charcoal'
                      : 'text-charcoal hover:bg-cream-fill'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <FolderInput className="w-4 h-4 text-charcoal/75" />
                    <span>Move to project</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate/70" />
                </button>

                {projectMenuOpen && (
                  <div className="sm:absolute sm:left-full sm:bottom-0 sm:ml-2 mt-1 sm:mt-0 w-full sm:w-56 rounded-2xl bg-card-white border border-card-border shadow-[0_14px_40px_rgba(25,18,12,0.14)] p-1.5 z-50 animate-fade-in">
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-slate">
                      Projects & Threads
                    </div>
                    <div className="max-h-48 overflow-y-auto scrollbar-thin space-y-0.5">
                      {projects.length === 0 ? (
                        <p className="px-2.5 py-2 text-xs text-slate/70">No projects yet.</p>
                      ) : (
                        projects.map((proj) => {
                          const selected = proj.id === currentProjectId;
                          return (
                            <button
                              key={proj.id}
                              type="button"
                              onClick={() => {
                                onMoveToProject(proj);
                                setProjectMenuOpen(false);
                                setTitleMenuOpen(false);
                              }}
                              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium text-charcoal hover:bg-cream-fill text-left cursor-pointer"
                            >
                              <span className="truncate">{proj.title}</span>
                              {selected && (
                                <Check className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                    <div className="mt-1.5 pt-1.5 border-t border-card-border/70 flex items-center gap-1 px-1">
                      <input
                        type="text"
                        value={newProjectTitle}
                        onChange={(e) => setNewProjectTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateProject();
                          }
                        }}
                        placeholder="New project name…"
                        className="flex-1 min-w-0 bg-cream border border-card-border rounded-lg px-2 py-1 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:border-burnt-orange"
                      />
                      <button
                        type="button"
                        onClick={handleCreateProject}
                        disabled={!newProjectTitle.trim()}
                        className="px-2 py-1 rounded-lg bg-burnt-orange text-white text-xs font-semibold hover:bg-burnt-orange/90 disabled:opacity-40 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Top-Right: Goal Selector, Fit Badge, Pin, Share, and More (...) */}
      <div className="flex items-center gap-1.5 shrink-0">
        {showGoalControls && (
          <div className="relative hidden sm:block shrink-0" ref={goalMenuRef}>
            <button
              type="button"
              onClick={() => {
                setGoalMenuOpen((v) => !v);
                setSandwichOpen(false);
                setChatsExpanded(false);
                setTitleMenuOpen(false);
                setMoreMenuOpen(false);
              }}
              aria-expanded={goalMenuOpen}
              aria-haspopup="menu"
              title={
                linkedGoal
                  ? `Linked to goal: ${linkedGoal.title}`
                  : classificationLabel
                    ? `Unlinked · Detected as ${classificationLabel}`
                    : 'Link to a goal'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                linkedGoal
                  ? 'bg-[#DCECE5]/80 text-[#173B35] border border-[#B9D5D0] hover:bg-[#DCECE5]'
                  : 'bg-cream-fill text-charcoal/80 hover:text-charcoal hover:bg-card-white border border-card-border'
              }`}
            >
              <Flag
                className={`w-3.5 h-3.5 shrink-0 ${
                  linkedGoal ? 'text-[#244B3F]' : 'text-slate'
                }`}
                aria-hidden="true"
              />
              <span className="truncate max-w-[110px] md:max-w-[165px]">
                {linkedGoal ? linkedGoal.title : 'Unlinked'}
              </span>
              <ChevronDown
                className={`w-3 h-3 shrink-0 opacity-70 transition-transform duration-150 ${
                  goalMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {goalMenuOpen && (
              <div
                role="menu"
                aria-label="Goal linking options"
                className="absolute right-0 top-full mt-2 w-64 rounded-2xl bg-card-white border border-card-border shadow-[0_14px_40px_rgba(25,18,12,0.14)] py-1.5 px-1.5 z-50 animate-fade-in"
              >
                <div className="px-2.5 pt-1 pb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate">
                    {linkedGoal ? 'Switch goal' : 'Link to goal'}
                  </span>
                  {!linkedGoal && classificationLabel && (
                    <span className="text-[10.5px] font-medium text-slate/80 truncate">
                      {classificationLabel}
                    </span>
                  )}
                </div>

                <div className="max-h-52 overflow-y-auto scrollbar-thin space-y-0.5">
                  {activeGoals.length === 0 ? (
                    <p className="px-2.5 py-2 text-xs text-slate/80">
                      No active goals yet.
                    </p>
                  ) : (
                    activeGoals.map((goal) => {
                      const selected = linkedGoal?.id === goal.id;
                      return (
                        <button
                          key={goal.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onLinkToGoal?.(goal);
                            setGoalMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs text-left transition-colors cursor-pointer ${
                            selected
                              ? 'bg-cream-fill text-charcoal font-semibold'
                              : 'font-medium text-charcoal/85 hover:bg-cream-fill'
                          }`}
                        >
                          <span className="truncate">{goal.title}</span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>

                {linkedGoal && onUnlinkGoal && (
                  <>
                    <div className="my-1.5 mx-2 border-t border-card-border/75" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onUnlinkGoal();
                        setGoalMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate hover:text-charcoal hover:bg-cream-fill transition-colors text-left cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Unlink from goal</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {isOpportunityContext && onAssessFit && (
          <button
            type="button"
            onClick={onAssessFit}
            disabled={assessing}
            title="Assess eligibility & fit with CLNCH"
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              hasAssessment
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-cream-fill text-charcoal hover:bg-card-white border border-card-border'
            } disabled:opacity-50`}
          >
            {assessing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-burnt-orange" />
                <span>Assessing…</span>
              </>
            ) : (
              <>
                <Target className="w-3.5 h-3.5 text-burnt-orange" />
                <span>{fitRatingLabel || 'Assess Fit'}</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          disabled={!activeSessionId}
          onClick={onTogglePin}
          title={isPinned ? 'Unpin chat' : 'Pin chat'}
          aria-label={isPinned ? 'Unpin chat' : 'Pin chat'}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
            isPinned
              ? 'text-burnt-orange bg-burnt-orange/10 hover:bg-burnt-orange/15'
              : 'text-charcoal/75 hover:text-charcoal hover:bg-cream-fill'
          }`}
        >
          <Pin className={`w-4 h-4 ${isPinned ? 'fill-burnt-orange' : ''}`} />
        </button>

        <button
          type="button"
          disabled={!activeSessionId}
          onClick={onShare}
          title={shareCopied ? 'Link copied' : 'Share chat'}
          aria-label="Share chat"
          className="w-9 h-9 rounded-full flex items-center justify-center text-charcoal/75 hover:text-charcoal hover:bg-cream-fill transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed relative"
        >
          {shareCopied ? (
            <Check className="w-4 h-4 text-emerald-600" />
          ) : (
            <Share className="w-4 h-4" />
          )}
        </button>

        <div className="relative" ref={moreMenuRef}>
          <button
            type="button"
            onClick={() => {
              setMoreMenuOpen((v) => !v);
              setSandwichOpen(false);
              setTitleMenuOpen(false);
              setGoalMenuOpen(false);
            }}
            title="Workspace Context"
            aria-label="Workspace Context options"
            aria-expanded={moreMenuOpen}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              moreMenuOpen || showArtifacts
                ? 'bg-cream-fill text-charcoal'
                : 'text-charcoal/75 hover:text-charcoal hover:bg-cream-fill'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {moreMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl bg-card-white border border-card-border shadow-[0_14px_40px_rgba(25,18,12,0.14)] py-1.5 px-1.5 z-50 animate-fade-in">
              <div className="px-3 pt-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate/75">
                Workspace Context
              </div>
              <div className="my-1 mx-2 border-t border-card-border/70" />

              <button
                type="button"
                onClick={() => {
                  if (onOpenDrawerTab) {
                    onOpenDrawerTab('context');
                  } else {
                    onToggleArtifacts();
                  }
                  setMoreMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                  showArtifacts && activeDrawerTab === 'context'
                    ? 'bg-cream-fill text-charcoal font-semibold'
                    : 'text-charcoal hover:bg-cream-fill'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Compass className="w-4 h-4 text-burnt-orange" />
                  <span>Workspace Context</span>
                </span>
                {showArtifacts && activeDrawerTab === 'context' && (
                  <Check className="w-3.5 h-3.5 text-[#164A33]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onOpenDrawerTab) {
                    onOpenDrawerTab('artifacts');
                  } else {
                    onToggleArtifacts();
                  }
                  setMoreMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                  showArtifacts && activeDrawerTab === 'artifacts'
                    ? 'bg-cream-fill text-charcoal font-semibold'
                    : 'text-charcoal hover:bg-cream-fill'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <FolderOpen className="w-4 h-4 text-charcoal/75" />
                  <span>Artifacts</span>
                </span>
                {artifactsCount > 0 && (
                  <span className="text-[11px] font-semibold text-burnt-orange tabular-nums">
                    {artifactsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onOpenDrawerTab) {
                    onOpenDrawerTab('checklist');
                  } else {
                    onToggleArtifacts();
                  }
                  setMoreMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                  showArtifacts && activeDrawerTab === 'checklist'
                    ? 'bg-cream-fill text-charcoal font-semibold'
                    : 'text-charcoal hover:bg-cream-fill'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <ListChecks className="w-4 h-4 text-[#164A33]" />
                  <span>Checklist</span>
                </span>
                {checklistProgressLabel && (
                  <span
                    className={`text-[11px] font-semibold tabular-nums ${
                      checklistProgressLabel === 'Complete'
                        ? 'text-[#164A33]'
                        : 'text-burnt-orange'
                    }`}
                  >
                    {checklistProgressLabel}
                  </span>
                )}
              </button>

              {(showGoalControls || (isOpportunityContext && onAssessFit)) && (
                <div className="sm:hidden">
                  <div className="my-1 mx-2 border-t border-card-border/70" />
                  {isOpportunityContext && onAssessFit && (
                    <button
                      type="button"
                      onClick={() => {
                        onAssessFit();
                        setMoreMenuOpen(false);
                      }}
                      disabled={assessing}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
                    >
                      <Target className="w-4 h-4 text-burnt-orange" />
                      <span>{fitRatingLabel || 'Assess Fit'}</span>
                    </button>
                  )}

                  {showGoalControls && (
                    <div className="pt-1">
                      <div className="px-3 pt-1 pb-1 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate/80">
                          {linkedGoal ? 'Goal' : 'Link to goal'}
                        </span>
                        <span className="text-[11px] font-medium text-primary truncate max-w-[110px]">
                          {linkedGoal ? linkedGoal.title : 'Unlinked'}
                        </span>
                      </div>
                      <div className="max-h-36 overflow-y-auto scrollbar-thin space-y-0.5">
                        {activeGoals.map((goal) => {
                          const selected = linkedGoal?.id === goal.id;
                          return (
                            <button
                              key={goal.id}
                              type="button"
                              onClick={() => {
                                onLinkToGoal?.(goal);
                                setMoreMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-xs text-left transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-cream-fill text-charcoal font-semibold'
                                  : 'font-medium text-charcoal/85 hover:bg-cream-fill'
                              }`}
                            >
                              <span className="truncate">{goal.title}</span>
                              {selected && (
                                <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                      {linkedGoal && onUnlinkGoal && (
                        <button
                          type="button"
                          onClick={() => {
                            onUnlinkGoal();
                            setMoreMenuOpen(false);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 mt-0.5 rounded-xl text-xs font-medium text-slate hover:text-charcoal hover:bg-cream-fill transition-colors text-left cursor-pointer"
                        >
                          <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Unlink from goal</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
