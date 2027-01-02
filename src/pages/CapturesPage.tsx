import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  X,
  Link2,
  Image as ImageIcon,
  FileText,
  StickyNote,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Scan,
  Share2,
  Folder,
} from 'lucide-react';
import { useOpportunities } from '../context/OpportunitiesContext';
import { useMemory } from '../context/MemoryContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../services/supabase';
import { updateSessionStatus } from '../services/sessionService';
import {
  archiveLocalCaptureId,
  getBookmarkedCaptureIds,
  searchCaptureTranscriptMatches,
  toggleBookmarkedCaptureId,
  type CaptureMediaType,
} from '../services/captureService';
import {
  buildUnifiedContextGraph,
  computeThreadSuggestionsForCapture,
  createThreadRecord,
  deleteThreadWithoutDeletingCaptures,
  dismissThreadSuggestion,
  linkCaptureToThread,
  saveCaptureReasonOverride,
  searchAcrossThreadsAndCaptures,
  unlinkCaptureFromThread,
  type CanonicalCapture,
  type CanonicalThread,
  type RelationshipSuggestion,
  type ThreadPurposeType,
} from '../services/unifiedContextService';
import WindingCaptureTrail from '../components/WindingCaptureTrail';
import CaptureTimelineCard, {
  type ConnectedThreadSummary,
  type TimelineCaptureItem,
} from '../components/CaptureTimelineCard';
import ThreadsWorkspaceView from '../components/ThreadsWorkspaceView';
import CaptureDetailModal from '../components/CaptureDetailModal';
import OpportunityTrackerPage from './OpportunityTrackerPage';
import OpportunityExtractCard from '../components/OpportunityExtractCard';
import type { ApplicationSession } from '../types';

type FilterTabId = 'all' | 'links' | 'screenshots' | 'documents' | 'notes' | 'conversations';

interface FilterChipConfig {
  id: FilterTabId;
  label: string;
  icon?: typeof Link2;
}

const FILTER_CHIPS: FilterChipConfig[] = [
  { id: 'all', label: 'All' },
  { id: 'links', label: 'Links', icon: Link2 },
  { id: 'screenshots', label: 'Screenshots', icon: ImageIcon },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'conversations', label: 'Conversations', icon: MessageSquare },
];

function toDateKey(tsMs: number): string {
  const d = new Date(tsMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toMonthKey(tsMs: number): string {
  const d = new Date(tsMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function parseMonthKey(monthKey: string): { year: number; monthIndex: number } {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const monthIndex = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1));
  return { year, monthIndex };
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const shifted = new Date(year, monthIndex + delta, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthHeading(monthKey: string): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  return new Date(year, monthIndex, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

function formatDateGroupHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatShortDateChip(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatTimeLabel(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function filterMatchesType(filter: FilterTabId, captureType: CaptureMediaType): boolean {
  if (filter === 'all') return true;
  if (filter === 'links') return captureType === 'link';
  if (filter === 'screenshots') return captureType === 'screenshot';
  if (filter === 'documents') return captureType === 'document';
  if (filter === 'notes') return captureType === 'note';
  if (filter === 'conversations') return captureType === 'conversation';
  return true;
}

export default function CapturesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { opportunities, updateOpportunity } = useOpportunities();
  const { imports } = useMemory();

  const [sessions, setSessions] = useState<ApplicationSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [workspaceTab, setWorkspaceTab] = useState<'captures' | 'opportunities' | 'threads'>(() => {
    const tab = searchParams.get('tab');
    if (tab === 'threads') return 'threads';
    if (tab === 'opportunities') return 'opportunities';
    return 'captures';
  });
  const [focusedThreadId, setFocusedThreadId] = useState<string | null>(() =>
    searchParams.get('thread')
  );
  const [selectedCaptureId, setSelectedCaptureId] = useState<string | null>(() =>
    searchParams.get('item')
  );
  const [graphRevision, setGraphRevision] = useState(0);

  const [filter, setFilter] = useState<FilterTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [transcriptSessionMatches, setTranscriptSessionMatches] = useState<Set<string>>(
    () => new Set()
  );

  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() =>
    getBookmarkedCaptureIds(user?.id)
  );

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() =>
    toMonthKey(Date.now())
  );
  const [monthInitialized, setMonthInitialized] = useState(false);
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [activeDateKey, setActiveDateKey] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const calendarRef = useRef<HTMLDivElement>(null);
  const dateGroupRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    setBookmarkedIds(getBookmarkedCaptureIds(user?.id));
    setGraphRevision((prev) => prev + 1);
  }, [user?.id]);

  // Keep query params synchronized cleanly without colliding with FastCapture's ?capture= handler
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const threadParam = searchParams.get('thread');
    const itemParam = searchParams.get('item');
    setWorkspaceTab(tabParam === 'threads' ? 'threads' : 'captures');
    if (threadParam) setFocusedThreadId(threadParam);
    if (itemParam) setSelectedCaptureId(itemParam);
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    async function loadSessions() {
      try {
        const { data } = await supabase
          .from('application_sessions')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(120);
        if (active && Array.isArray(data)) {
          setSessions(data as ApplicationSession[]);
        }
      } catch (err) {
        console.warn('Failed to load captured sessions:', err);
      } finally {
        if (active) setLoadingSessions(false);
      }
    }
    loadSessions();
    return () => {
      active = false;
    };
  }, []);

  // Backend transcript search when the user describes something remembered from a capture
  useEffect(() => {
    const clean = searchQuery.trim();
    if (clean.length < 2) {
      setTranscriptSessionMatches(new Set());
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const matched = await searchCaptureTranscriptMatches(clean);
      if (!cancelled) {
        setTranscriptSessionMatches(matched);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  useEffect(() => {
    if (!calendarOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [calendarOpen]);

  // Unified Context Graph: Canonical Captures + Canonical Threads + M:N capture_threads
  const contextGraph = useMemo(
    () =>
      buildUnifiedContextGraph({
        userId: user?.id,
        sessions,
        opportunities,
        imports,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.id, sessions, opportunities, imports, graphRevision]
  );

  const threadById = useMemo(
    () => new Map<string, CanonicalThread>(contextGraph.threads.map((t) => [t.id, t])),
    [contextGraph.threads]
  );

  const captureById = useMemo(
    () => new Map<string, CanonicalCapture>(contextGraph.captures.map((c) => [c.id, c])),
    [contextGraph.captures]
  );

  // Convert canonical captures into timeline card items with live connected Thread summaries
  const timelineItemsById = useMemo(() => {
    const map = new Map<string, TimelineCaptureItem>();
    for (const cap of contextGraph.captures) {
      const connectedThreads: ConnectedThreadSummary[] = cap.connectedThreadIds
        .map((tid) => threadById.get(tid))
        .filter((t): t is CanonicalThread => Boolean(t))
        .map((t) => ({
          id: t.id,
          title: t.title,
          badgeStyle: t.badgeStyle,
        }));

      map.set(cap.id, {
        id: cap.id,
        captureType: cap.captureType,
        title: cap.title,
        description: cap.description,
        reason: cap.userReason,
        aiInterpretation: cap.aiInterpretation,
        rawContent: cap.rawContent,
        sourceLabel: cap.sourceLabel,
        sourceUrl: cap.sourceUrl,
        domain: cap.domain,
        thumbnailUrl: cap.thumbnailUrl,
        fileName: cap.fileName,
        fileType: cap.fileType,
        fileSize: cap.fileSize,
        connectedThreads,
        providerLabel: cap.providerLabel,
        timestampMs: cap.timestampMs,
        timeLabel: formatTimeLabel(cap.timestampMs),
        to: cap.to,
        nodeColor: cap.nodeColor,
        sourceEntity: cap.sourceEntity,
        rawEntityId: cap.rawEntityId,
        sessionId: cap.sessionId,
        opportunityId: cap.opportunityId,
      });
    }
    return map;
  }, [contextGraph.captures, threadById]);

  // Cross-record grounded search across Captures, Threads, Notes, Decisions, Next Steps, and Transcripts
  const searchResults = useMemo(
    () =>
      searchAcrossThreadsAndCaptures({
        query: searchQuery,
        threads: contextGraph.threads,
        captures: contextGraph.captures,
        userId: user?.id,
        transcriptSessionMatches,
      }),
    [searchQuery, contextGraph.threads, contextGraph.captures, user?.id, transcriptSessionMatches]
  );

  // Filter matched captures by capture type chip
  const searchedAndTypeFiltered = useMemo(() => {
    const result: TimelineCaptureItem[] = [];
    for (const cap of searchResults.matchedCaptures) {
      if (!filterMatchesType(filter, cap.captureType)) continue;
      const item = timelineItemsById.get(cap.id);
      if (item) result.push(item);
    }
    return result;
  }, [searchResults.matchedCaptures, filter, timelineItemsById]);

  // Available months ordered newest-first from actual capture timestamps
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const item of searchedAndTypeFiltered) {
      set.add(toMonthKey(item.timestampMs));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [searchedAndTypeFiltered]);

  // Initialize selected month to the most recent real capture's month once loaded
  useEffect(() => {
    if (!monthInitialized && !loadingSessions) {
      if (availableMonths.length > 0) {
        setSelectedMonthKey(availableMonths[0]);
      }
      setMonthInitialized(true);
    }
  }, [monthInitialized, loadingSessions, availableMonths]);

  // If filter/search leaves the selected month empty while other months match, auto-jump cleanly
  useEffect(() => {
    if (
      availableMonths.length > 0 &&
      !availableMonths.includes(selectedMonthKey) &&
      !showAllMonths
    ) {
      setSelectedMonthKey(availableMonths[0]);
      setActiveDateKey(null);
    }
  }, [availableMonths, selectedMonthKey, showAllMonths]);

  const monthItems = useMemo(() => {
    if (showAllMonths || searchQuery.trim().length > 0) {
      return searchedAndTypeFiltered;
    }
    return searchedAndTypeFiltered.filter(
      (item) => toMonthKey(item.timestampMs) === selectedMonthKey
    );
  }, [searchedAndTypeFiltered, showAllMonths, searchQuery, selectedMonthKey]);

  // Date groups sorted newest first
  const dateGroups = useMemo(() => {
    const map = new Map<string, TimelineCaptureItem[]>();
    for (const item of monthItems) {
      const key = toDateKey(item.timestampMs);
      const arr = map.get(key);
      if (arr) {
        arr.push(item);
      } else {
        map.set(key, [item]);
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([dateKey, entries]) => ({
        dateKey,
        heading: formatDateGroupHeading(dateKey),
        entries,
      }));
  }, [monthItems]);

  // Date chips visible along the timeline navigator for the active month
  const monthDateChips = useMemo(() => {
    const set = new Set<string>();
    for (const item of searchedAndTypeFiltered) {
      if (toMonthKey(item.timestampMs) === selectedMonthKey) {
        set.add(toDateKey(item.timestampMs));
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [searchedAndTypeFiltered, selectedMonthKey]);

  const allCaptureDateSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of searchedAndTypeFiltered) {
      set.add(toDateKey(item.timestampMs));
    }
    return set;
  }, [searchedAndTypeFiltered]);

  const nodeColors = useMemo(
    () => dateGroups.flatMap((group) => group.entries.map((entry) => entry.nodeColor)),
    [dateGroups]
  );

  const layoutKey = useMemo(
    () =>
      `${filter}|${searchQuery}|${selectedMonthKey}|${showAllMonths}|${graphRevision}|${dateGroups
        .map((g) => `${g.dateKey}:${g.entries.length}`)
        .join(',')}`,
    [filter, searchQuery, selectedMonthKey, showAllMonths, graphRevision, dateGroups]
  );

  const bumpGraph = useCallback(() => {
    setGraphRevision((prev) => prev + 1);
  }, []);

  const handleToggleBookmark = useCallback(
    (captureId: string) => {
      setBookmarkedIds(toggleBookmarkedCaptureId(user?.id, captureId));
    },
    [user?.id]
  );

  const handleArchiveCapture = useCallback(
    async (item: Pick<TimelineCaptureItem, 'id' | 'sourceEntity' | 'rawEntityId'>) => {
      archiveLocalCaptureId(user?.id, item.id);
      bumpGraph();
      if (item.sourceEntity === 'session') {
        setSessions((prev) => prev.filter((s) => s.id !== item.rawEntityId));
        await updateSessionStatus(item.rawEntityId, 'archived');
      } else if (item.sourceEntity === 'opportunity') {
        updateOpportunity(item.rawEntityId, { archived: true, status: 'archived' });
        if (user) {
          await supabase
            .from('opportunities')
            .update({ status: 'archived' })
            .eq('id', item.rawEntityId);
        }
      }
    },
    [user, updateOpportunity, bumpGraph]
  );

  // Connecting/unlinking & Thread creation without duplicating Captures
  const handleConnectThread = useCallback(
    (captureId: string, threadId: string, reason?: string) => {
      linkCaptureToThread(user?.id, captureId, threadId, {
        linkReason: reason,
        linkedBy: 'user',
      });
      bumpGraph();
    },
    [user?.id, bumpGraph]
  );

  const handleUnlinkThread = useCallback(
    (captureId: string, threadId: string) => {
      unlinkCaptureFromThread(user?.id, captureId, threadId);
      bumpGraph();
    },
    [user?.id, bumpGraph]
  );

  const handleCreateThread = useCallback(
    (params: {
      title: string;
      purpose: string;
      threadType: ThreadPurposeType;
      initialCaptureId?: string;
    }) => {
      const created = createThreadRecord(user?.id, params);
      bumpGraph();
      return created;
    },
    [user?.id, bumpGraph]
  );

  const handleCreateThreadAndConnect = useCallback(
    (params: {
      captureId: string;
      title: string;
      purpose: string;
      threadType: ThreadPurposeType;
    }) => {
      createThreadRecord(user?.id, {
        title: params.title,
        purpose: params.purpose,
        threadType: params.threadType,
        initialCaptureId: params.captureId,
      });
      bumpGraph();
    },
    [user?.id, bumpGraph]
  );

  const handleAcceptSuggestion = useCallback(
    (captureId: string, suggestion: RelationshipSuggestion) => {
      linkCaptureToThread(user?.id, captureId, suggestion.threadId, {
        linkReason: suggestion.reason,
        linkedBy: 'suggestion_accepted',
      });
      bumpGraph();
    },
    [user?.id, bumpGraph]
  );

  const handleDismissSuggestion = useCallback(
    (captureId: string, threadId: string) => {
      dismissThreadSuggestion(user?.id, captureId, threadId);
      bumpGraph();
    },
    [user?.id, bumpGraph]
  );

  const handleUpdateUserReason = useCallback(
    (captureId: string, reason: string) => {
      saveCaptureReasonOverride(user?.id, captureId, reason);
      bumpGraph();
    },
    [user?.id, bumpGraph]
  );

  // Deleting a Thread deletes ONLY the Thread and its capture_threads links; all Captures remain intact!
  const handleDeleteThread = useCallback(
    (thread: CanonicalThread) => {
      deleteThreadWithoutDeletingCaptures(user?.id, thread.id);
      bumpGraph();
    },
    [user?.id, bumpGraph]
  );

  const handleThreadRenamed = useCallback(
    (thread: CanonicalThread, newTitle: string) => {
      if (thread.sessionId) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === thread.sessionId ? { ...s, opportunity_title: newTitle } : s
          )
        );
      }
      if (thread.opportunityId) {
        updateOpportunity(thread.opportunityId, { title: newTitle });
      }
      bumpGraph();
    },
    [updateOpportunity, bumpGraph]
  );

  const handlePrevMonth = () => {
    setShowAllMonths(false);
    setActiveDateKey(null);
    const idx = availableMonths.indexOf(selectedMonthKey);
    if (idx >= 0 && idx < availableMonths.length - 1) {
      setSelectedMonthKey(availableMonths[idx + 1]);
    } else {
      setSelectedMonthKey((prev) => shiftMonthKey(prev, -1));
    }
  };

  const handleNextMonth = () => {
    setShowAllMonths(false);
    setActiveDateKey(null);
    const idx = availableMonths.indexOf(selectedMonthKey);
    if (idx > 0) {
      setSelectedMonthKey(availableMonths[idx - 1]);
    } else {
      setSelectedMonthKey((prev) => shiftMonthKey(prev, 1));
    }
  };

  const handleSelectDateChip = (dateKey: string) => {
    setShowAllMonths(false);
    setSelectedMonthKey(dateKey.slice(0, 7));
    setActiveDateKey((prev) => (prev === dateKey ? null : dateKey));
    window.requestAnimationFrame(() => {
      const target = dateGroupRefs.current[dateKey];
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const switchWorkspaceTab = (nextTab: 'captures' | 'opportunities' | 'threads') => {
    setWorkspaceTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'captures') {
      nextParams.delete('tab');
      nextParams.delete('thread');
    } else {
      nextParams.set('tab', nextTab);
      if (nextTab !== 'threads') nextParams.delete('thread');
    }
    setSearchParams(nextParams, { replace: true });
  };

  // Calendar grid for the selected month popover
  const calendarDays = useMemo(() => {
    const { year, monthIndex } = parseMonthKey(selectedMonthKey);
    const firstWeekday = new Date(year, monthIndex, 1).getDay();
    const totalDays = new Date(year, monthIndex + 1, 0).getDate();
    const cells: Array<{ day: number; dateKey: string } | null> = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
    for (let day = 1; day <= totalDays; day += 1) {
      const mStr = String(monthIndex + 1).padStart(2, '0');
      const dStr = String(day).padStart(2, '0');
      cells.push({ day, dateKey: `${year}-${mStr}-${dStr}` });
    }
    return cells;
  }, [selectedMonthKey]);

  const effectiveActiveDate = activeDateKey || monthDateChips[monthDateChips.length - 1] || null;

  const selectedCapture = selectedCaptureId ? captureById.get(selectedCaptureId) || null : null;
  const selectedCaptureSuggestions = useMemo(() => {
    if (!selectedCapture) return [];
    return computeThreadSuggestionsForCapture({
      userId: user?.id,
      capture: selectedCapture,
      threads: contextGraph.threads,
      allCaptures: contextGraph.captures,
    });
  }, [user?.id, selectedCapture, contextGraph.threads, contextGraph.captures]);

  return (
    <div className="flex-1 h-full overflow-y-auto bg-cream">
      <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-7">
        {/* Shared Top Bar: Captures | Threads on left, inline rounded Search bar on right */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-3.5">
          <div
            role="tablist"
            aria-label="Capture workspace views"
            className="flex items-center gap-2.5 flex-shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={workspaceTab === 'captures'}
              onClick={() => switchWorkspaceTab('captures')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceTab === 'captures'
                  ? 'rounded-xl bg-cream-fill text-charcoal font-semibold border border-sage-accent/45 shadow-2xs'
                  : 'rounded-xl bg-card-white border border-card-border text-body font-medium hover:bg-cream-fill/60 shadow-2xs'
              }`}
            >
              <Folder className={`w-4 h-4 flex-shrink-0 ${workspaceTab === 'captures' ? 'text-primary' : ''}`} strokeWidth={1.85} />
              <span>Captures</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={workspaceTab === 'opportunities'}
              onClick={() => switchWorkspaceTab('opportunities')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceTab === 'opportunities'
                  ? 'rounded-xl bg-cream-fill text-charcoal font-semibold border border-sage-accent/45 shadow-2xs'
                  : 'rounded-xl bg-card-white border border-card-border text-body font-medium hover:bg-cream-fill/60 shadow-2xs'
              }`}
            >
              <Share2 className={`w-4 h-4 flex-shrink-0 ${workspaceTab === 'opportunities' ? 'text-primary' : ''}`} strokeWidth={1.85} />
              <span>Opportunities</span>
            </button>
          </div>

          <div className="w-full md:max-w-[440px]">
            <div className="flex items-center gap-2.5 w-full rounded-full bg-card-white border border-card-border px-4 py-2.5 shadow-2xs focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 transition-all">
              <Search className="w-4 h-4 text-slate flex-shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  workspaceTab === 'threads'
                    ? 'Find a thread, goal or project...'
                    : workspaceTab === 'opportunities'
                    ? 'Search opportunities...'
                    : 'Find a capture, or describe what you remember...'
                }
                aria-label={
                  workspaceTab === 'threads'
                    ? 'Find a thread, goal or project'
                    : 'Find a capture, or describe what you remember'
                }
                className="flex-1 min-w-0 bg-transparent text-[13.5px] sm:text-[14px] text-charcoal placeholder:text-slate focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="p-1 rounded-full text-slate hover:text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {workspaceTab === 'opportunities' ? (
          <OpportunityTrackerPage embedded />
        ) : workspaceTab === 'threads' ? (
          <>
            <p className="mb-3 rounded-lg border border-card-border bg-card-white px-3 py-2 text-sm text-slate">
              Threads are deprecated in this workspace. Existing thread data is still here and was not deleted.
              <button type="button" className="ml-2 text-primary" onClick={() => switchWorkspaceTab('opportunities')}>
                Open Opportunities
              </button>
            </p>
          <ThreadsWorkspaceView
            userId={user?.id}
            threads={searchResults.matchedThreads}
            allCaptures={contextGraph.captures}
            timelineItemsById={timelineItemsById}
            sessions={sessions}
            initialSelectedThreadId={focusedThreadId}
            loading={loadingSessions}
            searchQuery={searchQuery}
            bookmarkedIds={bookmarkedIds}
            onOpenCaptureDetail={(captureId) => setSelectedCaptureId(captureId)}
            onAttachCaptureToThread={(captureId, threadId) =>
              handleConnectThread(captureId, threadId, 'Attached inside Thread')
            }
            onDetachCaptureFromThread={handleUnlinkThread}
            onCreateThread={handleCreateThread}
            onToggleBookmark={handleToggleBookmark}
            onArchiveCapture={handleArchiveCapture}
            onOpenChat={(path) => navigate(path)}
            onDeleteThread={handleDeleteThread}
            onThreadRenamed={handleThreadRenamed}
            onSwitchToCaptures={() => switchWorkspaceTab('captures')}
          />
          </>
        ) : (
          <>
            <OpportunityExtractCard />
            {/* Editorial Tagline + Dashed Paper Plane Flourish */}
            <div className="flex items-center justify-between gap-4 pb-3.5">
              <p className="font-editorial italic text-[14.5px] sm:text-[15.5px] text-charcoal leading-snug">
                Everything you&apos;ve brought in, and everything that&apos;s unfolding.
              </p>

              <svg
                aria-hidden="true"
                width="140"
                height="28"
                viewBox="0 0 140 28"
                className="hidden sm:block flex-shrink-0 text-warm-accent"
                fill="none"
              >
                <path
                  d="M2 22C34 24 64 11 108 16"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeDasharray="3.5 3.5"
                  strokeLinecap="round"
                  opacity="0.75"
                />
                <g transform="translate(114, 4) rotate(-6)">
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

            {/* Filter Chips */}
            <div
              role="tablist"
              aria-label="Filter captures by type"
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 mb-3.5"
            >
              {FILTER_CHIPS.map((chip) => {
                const Icon = chip.icon;
                const active = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(chip.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] whitespace-nowrap flex-shrink-0 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-cream-fill border-sage-accent/55 text-charcoal font-semibold'
                        : 'bg-card-white border-card-border text-body hover:bg-cream-fill/60 font-medium shadow-2xs'
                    }`}
                  >
                    {Icon && <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${active ? 'text-primary' : ''}`} strokeWidth={1.75} />}
                    <span>{chip.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Soft Editorial Month-Based Timeline Navigator Band */}
            <section
              aria-label="Timeline navigation"
              className="relative mb-6 rounded-2xl bg-[#E9EEE8]/75 border border-card-border px-3 sm:px-4 py-2.5"
            >
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Previous month"
                  title="Previous month"
                  className="w-8 h-8 rounded-full bg-card-white border border-card-border flex items-center justify-center text-body hover:bg-cream-fill hover:border-sage-accent transition-colors flex-shrink-0 cursor-pointer shadow-2xs"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div className="flex-1 min-w-0 flex flex-col items-center">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[14.5px] sm:text-[15.5px] font-bold text-charcoal">
                      {showAllMonths || searchQuery.trim().length > 0
                        ? 'All captures'
                        : formatMonthHeading(selectedMonthKey)}
                    </h2>
                    {availableMonths.length > 1 && !searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowAllMonths((prev) => !prev);
                          setActiveDateKey(null);
                        }}
                        className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        {showAllMonths ? 'By month' : `All (${searchedAndTypeFiltered.length})`}
                      </button>
                    )}
                  </div>

                  {/* Date strip driven by real capture dates in the active month */}
                  {monthDateChips.length > 0 && !showAllMonths && !searchQuery.trim() && (
                    <div className="mt-2 pt-2 border-t border-card-border/80 w-full flex items-center justify-center gap-2 sm:gap-5 overflow-x-auto no-scrollbar px-1">
                      {monthDateChips.map((dateKey) => {
                        const isSelected = effectiveActiveDate === dateKey;
                        return (
                          <button
                            key={dateKey}
                            type="button"
                            onClick={() => handleSelectDateChip(dateKey)}
                            className={`px-3 py-0.5 rounded-full text-[12px] whitespace-nowrap transition-colors cursor-pointer ${
                              isSelected
                                ? 'border border-primary bg-card-white text-charcoal font-semibold shadow-2xs'
                                : 'text-body hover:text-charcoal font-medium'
                            }`}
                          >
                            {formatShortDateChip(dateKey)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    aria-label="Next month"
                    title="Next month"
                    className="w-8 h-8 rounded-full bg-card-white border border-card-border flex items-center justify-center text-body hover:bg-cream-fill hover:border-sage-accent transition-colors cursor-pointer shadow-2xs"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <div ref={calendarRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setCalendarOpen((prev) => !prev)}
                      aria-label="Select date from calendar"
                      aria-expanded={calendarOpen}
                      title="Select date"
                      className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer shadow-2xs ${
                        calendarOpen
                          ? 'bg-cream-fill border-primary text-primary'
                          : 'bg-card-white border-card-border text-body hover:bg-cream-fill'
                      }`}
                    >
                      <CalendarIcon className="w-4 h-4" strokeWidth={1.75} />
                    </button>

                    {calendarOpen && (
                      <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl bg-card-white border border-card-border shadow-xl p-3.5 z-50 animate-fade-in">
                        <div className="flex items-center justify-between mb-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedMonthKey((prev) => shiftMonthKey(prev, -1))
                            }
                            aria-label="Calendar previous month"
                            className="p-1 rounded-lg hover:bg-cream-fill text-body cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <span className="text-xs font-bold text-charcoal">
                            {formatMonthHeading(selectedMonthKey)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedMonthKey((prev) => shiftMonthKey(prev, 1))
                            }
                            aria-label="Calendar next month"
                            className="p-1 rounded-lg hover:bg-cream-fill text-body cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate mb-1">
                          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
                            <span key={idx}>{d}</span>
                          ))}
                        </div>

                        <div className="grid grid-cols-7 gap-1">
                          {calendarDays.map((cell, idx) => {
                            if (!cell) return <span key={`empty-${idx}`} className="h-7" />;
                            const hasCaptures = allCaptureDateSet.has(cell.dateKey);
                            const isSelected = activeDateKey === cell.dateKey;
                            return (
                              <button
                                key={cell.dateKey}
                                type="button"
                                onClick={() => {
                                  setCalendarOpen(false);
                                  handleSelectDateChip(cell.dateKey);
                                }}
                                className={`relative h-7 rounded-lg text-[11px] font-medium flex items-center justify-center transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-primary text-white font-semibold'
                                    : hasCaptures
                                      ? 'bg-cream-fill text-charcoal font-semibold hover:bg-pale-teal/60'
                                      : 'text-body hover:bg-cream-fill/60'
                                }`}
                              >
                                {cell.day}
                                {hasCaptures && !isSelected && (
                                  <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-warm-accent" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Main Winding Capture Timeline */}
            {loadingSessions ? (
              <div className="pl-[28px] sm:pl-[54px] space-y-3.5">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-[110px] rounded-[18px] bg-card-white border border-card-border animate-pulse"
                  />
                ))}
              </div>
            ) : dateGroups.length === 0 ? (
              <div className="rounded-2xl bg-card-white border border-card-border px-6 py-12 text-center shadow-2xs">
                <Scan className="w-8 h-8 text-sage-accent mx-auto mb-3" strokeWidth={1.6} />
                <h3 className="text-[15.5px] font-bold text-charcoal">
                  {searchQuery.trim() || filter !== 'all'
                    ? 'No matching captures found'
                    : 'No captures in this month'}
                </h3>
                <p className="text-[13px] text-body mt-1 max-w-md mx-auto">
                  {searchQuery.trim() || filter !== 'all'
                    ? 'Try clearing your search or switching capture filters.'
                    : availableMonths.length > 0
                      ? 'Select another month above or view all captures across dates.'
                      : 'Use the + button anytime to save a link, screenshot, document, note, or conversation.'}
                </p>
                {(searchQuery.trim() ||
                  filter !== 'all' ||
                  (!showAllMonths && availableMonths.length > 0)) && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {(searchQuery.trim() || filter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setFilter('all');
                        }}
                        className="px-4 py-1.5 rounded-full bg-cream-fill text-charcoal text-xs font-semibold hover:bg-pale-teal/60 transition-colors cursor-pointer"
                      >
                        Reset filters
                      </button>
                    )}
                    {!showAllMonths && availableMonths.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllMonths(true)}
                        className="px-4 py-1.5 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
                      >
                        Show all {searchedAndTypeFiltered.length} captures
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <WindingCaptureTrail
                nodeColors={nodeColors}
                layoutKey={layoutKey}
                showTopPlane={false}
              >
                {dateGroups.map((group) => (
                  <section
                    key={group.dateKey}
                    ref={(el) => {
                      dateGroupRefs.current[group.dateKey] = el;
                    }}
                    aria-label={group.heading}
                    className="scroll-mt-6"
                  >
                    <div className="inline-flex items-baseline gap-2.5 mb-3 rounded-xl bg-[#E9EEE8] px-3.5 py-1.5 border border-card-border">
                      <h3 className="text-[15.5px] sm:text-[16.5px] font-bold text-charcoal">
                        {group.heading}
                      </h3>
                      <span className="text-[12.5px] text-slate font-medium">
                        {group.entries.length}{' '}
                        {group.entries.length === 1 ? 'capture' : 'captures'}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {group.entries.map((item) => (
                        <CaptureTimelineCard
                          key={item.id}
                          item={item}
                          isBookmarked={bookmarkedIds.has(item.id)}
                          onOpen={(entry) => setSelectedCaptureId(entry.id)}
                          onOpenConversation={(entry) => navigate(entry.to)}
                          onToggleBookmark={handleToggleBookmark}
                          onArchive={handleArchiveCapture}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </WindingCaptureTrail>
            )}
          </>
        )}
      </div>

      {/* Canonical Capture Inspector & M:N Thread Connection Modal */}
      <CaptureDetailModal
        capture={selectedCapture}
        allThreads={contextGraph.threads}
        suggestions={selectedCaptureSuggestions}
        isBookmarked={selectedCapture ? bookmarkedIds.has(selectedCapture.id) : false}
        onClose={() => setSelectedCaptureId(null)}
        onConnectThread={handleConnectThread}
        onUnlinkThread={handleUnlinkThread}
        onCreateThreadAndConnect={handleCreateThreadAndConnect}
        onAcceptSuggestion={handleAcceptSuggestion}
        onDismissSuggestion={handleDismissSuggestion}
        onUpdateUserReason={handleUpdateUserReason}
        onOpenThread={(threadId) => {
          setSelectedCaptureId(null);
          setFocusedThreadId(threadId);
          switchWorkspaceTab('threads');
        }}
        onOpenConversation={(cap) => {
          setSelectedCaptureId(null);
          navigate(cap.to);
        }}
        onToggleBookmark={handleToggleBookmark}
        onArchiveCapture={handleArchiveCapture}
      />
    </div>
  );
}
