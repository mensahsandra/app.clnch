import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  Inbox,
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
  getArchivedCaptureIds,
  getBookmarkedCaptureIds,
  getStoredCaptureMetaMap,
  inferDomainFromUrl,
  searchCaptureTranscriptMatches,
  toggleBookmarkedCaptureId,
  type CaptureMediaType,
} from '../services/captureService';
import WindingCaptureTrail, { type TrailNodeColor } from '../components/WindingCaptureTrail';
import CaptureTimelineCard, { type TimelineCaptureItem } from '../components/CaptureTimelineCard';
import ThreadsWorkspaceView, {
  deriveThreadsFromRecords,
  type ThreadWorkspaceItem,
} from '../components/ThreadsWorkspaceView';
import type { ApplicationSession, Opportunity } from '../types';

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

const NODE_COLORS_BY_TYPE: Record<CaptureMediaType, TrailNodeColor> = {
  link: 'orange',
  document: 'blue',
  note: 'violet',
  screenshot: 'teal',
  conversation: 'blue',
};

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
    month: 'short',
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

function formatCategoryBadge(raw?: string): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim();
  if (!clean) return undefined;
  return clean.charAt(0).toUpperCase() + clean.slice(1).replace(/_/g, ' ');
}

function parseTimestampMs(raw?: string, fallback?: number): number {
  if (raw) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback ?? Date.now();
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
  const { user } = useAuth();
  const { opportunities, updateOpportunity } = useOpportunities();
  const { imports } = useMemory();

  const [sessions, setSessions] = useState<ApplicationSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [workspaceTab, setWorkspaceTab] = useState<'captures' | 'threads'>('captures');
  const [filter, setFilter] = useState<FilterTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [transcriptSessionMatches, setTranscriptSessionMatches] = useState<Set<string>>(
    () => new Set()
  );

  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() =>
    getBookmarkedCaptureIds(user?.id)
  );
  const [archivedIds, setArchivedIds] = useState<Set<string>>(() =>
    getArchivedCaptureIds(user?.id)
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
    setArchivedIds(getArchivedCaptureIds(user?.id));
  }, [user?.id]);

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

  const storedMetaMap = useMemo(() => getStoredCaptureMetaMap(user?.id), [user?.id, sessions]);

  // Build unified chronological capture list from real records
  const allItems = useMemo((): TimelineCaptureItem[] => {
    const oppById = new Map<string, Opportunity>(
      opportunities.map((opp) => [opp.id, opp])
    );
    const consumedOppIds = new Set<string>();
    const items: TimelineCaptureItem[] = [];

    for (const sess of sessions) {
      if (sess.status === 'archived') continue;
      const itemId = `sess-${sess.id}`;
      if (archivedIds.has(itemId)) continue;

      const meta = storedMetaMap[itemId];
      const linkedOpp = sess.opportunity_id ? oppById.get(sess.opportunity_id) : undefined;
      if (linkedOpp) {
        consumedOppIds.add(linkedOpp.id);
      }

      const rawUrl = meta?.sourceUrl || sess.opportunity_link || linkedOpp?.link;
      const domain = inferDomainFromUrl(rawUrl);

      let captureType: CaptureMediaType = meta?.captureType || 'conversation';
      if (!meta?.captureType) {
        if (rawUrl) {
          captureType = 'link';
        } else if (
          sess.opportunity_org === 'Captured Note' ||
          sess.opportunity_org === 'Note & Research'
        ) {
          captureType = 'note';
        } else {
          captureType = 'conversation';
        }
      }

      const timestampMs = parseTimestampMs(
        meta?.createdAt || sess.created_at || sess.last_active_at || linkedOpp?.createdAt
      );

      const categoryLabel =
        meta?.threadLabel ||
        formatCategoryBadge(linkedOpp?.category) ||
        (sess.inquiry_query ? 'Conversation thread' : undefined);

      items.push({
        id: itemId,
        captureType,
        title: meta?.title || linkedOpp?.title || sess.opportunity_title || 'Captured item',
        description:
          meta?.summary ||
          linkedOpp?.description ||
          sess.last_message_preview ||
          sess.inquiry_query ||
          undefined,
        reason: meta?.reason,
        sourceLabel:
          meta?.sourceLabel || linkedOpp?.org || sess.opportunity_org || domain || 'CLNCH',
        sourceUrl: rawUrl,
        domain,
        thumbnailUrl: meta?.thumbnailDataUrl,
        fileName: meta?.fileName,
        fileType: meta?.fileType,
        fileSize: meta?.fileSize,
        threadLabel: categoryLabel,
        threadKind: linkedOpp
          ? 'category'
          : sess.inquiry_query || captureType === 'conversation'
            ? 'thread'
            : categoryLabel
              ? 'category'
              : 'unlinked',
        providerLabel: meta?.providerLabel || (captureType === 'conversation' ? 'CLNCH Chat' : undefined),
        timestampMs,
        timeLabel: formatTimeLabel(timestampMs),
        to: `/chat/${sess.id}`,
        nodeColor: NODE_COLORS_BY_TYPE[captureType],
        sourceEntity: 'session',
        rawEntityId: sess.id,
      });
    }

    for (const opp of opportunities) {
      if (opp.archived || opp.status === 'archived') continue;
      if (consumedOppIds.has(opp.id)) continue;
      const itemId = `opp-${opp.id}`;
      if (archivedIds.has(itemId)) continue;

      const meta = storedMetaMap[itemId];
      const rawUrl = meta?.sourceUrl || opp.link || opp.application_url;
      const domain = inferDomainFromUrl(rawUrl);
      const timestampMs = parseTimestampMs(opp.createdAt || meta?.createdAt);
      const categoryLabel = meta?.threadLabel || formatCategoryBadge(opp.category);

      items.push({
        id: itemId,
        captureType: meta?.captureType || 'link',
        title: opp.title,
        description:
          opp.description ||
          (opp.org ? `Saved from ${opp.org}${opp.deadline ? ` · Due ${opp.deadline}` : ''}` : undefined),
        reason: meta?.reason,
        sourceLabel: opp.org || domain || 'Saved link',
        sourceUrl: rawUrl,
        domain,
        thumbnailUrl: meta?.thumbnailDataUrl,
        threadLabel: categoryLabel,
        threadKind: categoryLabel ? 'category' : 'unlinked',
        timestampMs,
        timeLabel: formatTimeLabel(timestampMs),
        to: `/found?q=${encodeURIComponent(opp.title)}`,
        nodeColor: 'orange',
        sourceEntity: 'opportunity',
        rawEntityId: opp.id,
      });
    }

    for (const imp of imports) {
      const itemId = `imp-${imp.id}`;
      if (archivedIds.has(itemId)) continue;

      const lowerType = `${imp.fileType} ${imp.fileName}`.toLowerCase();
      const isImage =
        lowerType.includes('image') ||
        /\.(png|jpe?g|webp|gif)$/i.test(imp.fileName);
      const captureType: CaptureMediaType = isImage ? 'screenshot' : 'document';
      const timestampMs = parseTimestampMs(imp.uploadedAt);

      items.push({
        id: itemId,
        captureType,
        title: imp.fileName,
        description: imp.extractedText || `${imp.fileType} · ${imp.fileSize}`,
        sourceLabel: 'Uploaded File',
        fileName: imp.fileName,
        fileType: imp.fileName.split('.').pop()?.toUpperCase() || imp.fileType,
        fileSize: imp.fileSize,
        threadLabel: imp.memoryCreated ? 'Saved to Memory' : undefined,
        threadKind: imp.memoryCreated ? 'thread' : 'unlinked',
        timestampMs,
        timeLabel: formatTimeLabel(timestampMs),
        to: '/settings?tab=imports',
        nodeColor: NODE_COLORS_BY_TYPE[captureType],
        sourceEntity: 'import',
        rawEntityId: imp.id,
      });
    }

    return items.sort((a, b) => b.timestampMs - a.timestampMs);
  }, [opportunities, sessions, imports, storedMetaMap, archivedIds]);

  // Filter by capture type + search query (before month partitioning so timeline adapts dynamically)
  const searchedAndTypeFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (!filterMatchesType(filter, item.captureType)) return false;
      if (!q) return true;
      if (
        item.sourceEntity === 'session' &&
        transcriptSessionMatches.has(item.rawEntityId)
      ) {
        return true;
      }
      const haystack = [
        item.title,
        item.description,
        item.reason,
        item.sourceLabel,
        item.domain,
        item.fileName,
        item.threadLabel,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allItems, filter, searchQuery, transcriptSessionMatches]);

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
    if (availableMonths.length > 0 && !availableMonths.includes(selectedMonthKey) && !showAllMonths) {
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
      `${filter}|${searchQuery}|${selectedMonthKey}|${showAllMonths}|${dateGroups
        .map((g) => `${g.dateKey}:${g.entries.length}`)
        .join(',')}`,
    [filter, searchQuery, selectedMonthKey, showAllMonths, dateGroups]
  );

  const handleToggleBookmark = useCallback(
    (captureId: string) => {
      setBookmarkedIds(toggleBookmarkedCaptureId(user?.id, captureId));
    },
    [user?.id]
  );

  const handleArchiveCapture = useCallback(
    async (item: TimelineCaptureItem) => {
      setArchivedIds(archiveLocalCaptureId(user?.id, item.id));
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
    [user, updateOpportunity]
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

  const allThreads = useMemo(
    () => deriveThreadsFromRecords(sessions, opportunities, allItems, archivedIds),
    [sessions, opportunities, allItems, archivedIds]
  );

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allThreads;
    return allThreads.filter((thread) => {
      if (thread.sessionId && transcriptSessionMatches.has(thread.sessionId)) return true;
      const haystack = [
        thread.title,
        thread.description,
        thread.org,
        thread.category,
        ...thread.linkedCaptures.map((c) => c.title),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allThreads, searchQuery, transcriptSessionMatches]);

  const handleArchiveThread = useCallback(
    async (thread: ThreadWorkspaceItem) => {
      setArchivedIds(archiveLocalCaptureId(user?.id, thread.id));
      if (thread.sessionId) {
        setSessions((prev) => prev.filter((s) => s.id !== thread.sessionId));
        await updateSessionStatus(thread.sessionId, 'archived');
      }
      if (thread.opportunityId) {
        updateOpportunity(thread.opportunityId, { archived: true, status: 'archived' });
        if (user) {
          await supabase
            .from('opportunities')
            .update({ status: 'archived' })
            .eq('id', thread.opportunityId);
        }
      }
    },
    [user, updateOpportunity]
  );

  const handleThreadRenamed = useCallback(
    (thread: ThreadWorkspaceItem, newTitle: string) => {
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
    },
    [updateOpportunity]
  );

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#FBF6EE]">
      <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-7">
        {/* Top Bar: Captures | Threads (inline right search when on Threads, full-width below when on Captures) */}
        <div
          className={`flex flex-col ${
            workspaceTab === 'threads'
              ? 'md:flex-row md:items-center md:justify-between gap-3 mb-3.5'
              : 'gap-3.5 mb-3.5'
          }`}
        >
          <div
            role="tablist"
            aria-label="Capture workspace views"
            className="flex items-center gap-2.5 flex-shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={workspaceTab === 'captures'}
              onClick={() => setWorkspaceTab('captures')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceTab === 'captures'
                  ? 'rounded-t-xl rounded-b-xs bg-[#FFFCF7] text-[#E86621] font-semibold border-b-2 border-[#EB6E2D] shadow-[0_1px_4px_rgba(46,20,18,0.04)]'
                  : 'rounded-xl bg-[#FFFCF7] border border-[#EAE1D3] text-[#2E1412] font-medium hover:bg-[#F7F1E5] shadow-[0_1px_3px_rgba(46,20,18,0.03)]'
              }`}
            >
              {workspaceTab === 'threads' ? (
                <Folder className="w-4 h-4 flex-shrink-0" strokeWidth={1.85} />
              ) : (
                <Inbox className="w-4 h-4 flex-shrink-0" strokeWidth={1.85} />
              )}
              <span>Captures</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={workspaceTab === 'threads'}
              onClick={() => setWorkspaceTab('threads')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceTab === 'threads'
                  ? 'rounded-xl bg-[#FCE7D6]/90 text-[#D25F21] font-semibold border border-[#F5D2B4]/75 shadow-[0_1px_4px_rgba(235,110,45,0.08)]'
                  : 'rounded-xl bg-[#FFFCF7] border border-[#EAE1D3] text-[#2E1412] font-medium hover:bg-[#F7F1E5] shadow-[0_1px_3px_rgba(46,20,18,0.03)]'
              }`}
            >
              <Share2 className="w-4 h-4 flex-shrink-0" strokeWidth={1.85} />
              <span>Threads</span>
            </button>
          </div>

          <div
            className={
              workspaceTab === 'threads' ? 'w-full md:max-w-[400px]' : 'w-full'
            }
          >
            <div className="flex items-center gap-2.5 w-full rounded-full bg-[#FFFCF7] border border-[#E5DDD0] px-4 py-2.5 shadow-[0_1px_5px_rgba(46,20,18,0.035)] focus-within:border-[#EB6E2D]/60 focus-within:ring-2 focus-within:ring-[#EB6E2D]/15 transition-all">
              <Search className="w-4 h-4 text-[#6B5650] flex-shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  workspaceTab === 'threads'
                    ? 'Find a thread, goal or project...'
                    : 'Find a capture, or describe what you remember...'
                }
                aria-label={
                  workspaceTab === 'threads'
                    ? 'Find a thread, goal or project'
                    : 'Find a capture, or describe what you remember'
                }
                className="flex-1 min-w-0 bg-transparent text-[13.5px] sm:text-[14px] text-[#2E1412] placeholder:text-[#8E7A74] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="p-1 rounded-full text-[#7D6660] hover:text-[#2E1412] hover:bg-[#F3ECE0] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {workspaceTab === 'threads' ? (
          <ThreadsWorkspaceView
            userId={user?.id}
            threads={filteredThreads}
            loading={loadingSessions}
            searchQuery={searchQuery}
            bookmarkedIds={bookmarkedIds}
            onOpenCapture={(entry) => navigate(entry.to)}
            onToggleBookmark={handleToggleBookmark}
            onArchiveCapture={handleArchiveCapture}
            onOpenChat={(path) => navigate(path)}
            onArchiveThread={handleArchiveThread}
            onThreadRenamed={handleThreadRenamed}
            onSwitchToCaptures={() => setWorkspaceTab('captures')}
          />
        ) : (
          <>
        {/* Filter Chips */}
        <div
          role="tablist"
          aria-label="Filter captures by type"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 mb-4"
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
                    ? 'bg-[#FCE7D6] border-transparent text-[#C65214] font-semibold'
                    : 'bg-[#FFFCF7] border-[#EAE1D3] text-[#2E1412] hover:bg-[#F6EFE4] font-medium shadow-[0_1px_3px_rgba(46,20,18,0.03)]'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} />}
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>

        {/* Month-Based Timeline Navigator */}
        <section
          aria-label="Timeline navigation"
          className="relative mb-6 pt-1 pb-2 border-b border-[#EDE4D7]"
        >
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              title="Previous month"
              className="w-8 h-8 rounded-full bg-[#FFFCF7] border border-[#E6DDD0] flex items-center justify-center text-[#4A3531] hover:bg-[#F5EFE4] hover:border-[#D9C6B2] transition-colors flex-shrink-0 cursor-pointer shadow-2xs"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex-1 min-w-0 flex flex-col items-center">
              <div className="flex items-center gap-2">
                <h2 className="text-[14.5px] sm:text-[15.5px] font-bold text-[#2E1412]">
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
                    className="text-[11px] font-medium text-[#C65214] hover:underline cursor-pointer"
                  >
                    {showAllMonths ? 'By month' : `All (${searchedAndTypeFiltered.length})`}
                  </button>
                )}
              </div>

              {/* Date strip driven by real capture dates in the active month */}
              {monthDateChips.length > 0 && !showAllMonths && !searchQuery.trim() && (
                <div className="mt-2 flex items-center justify-center gap-2 sm:gap-4 overflow-x-auto no-scrollbar max-w-full px-1">
                  {monthDateChips.map((dateKey) => {
                    const isSelected = effectiveActiveDate === dateKey;
                    return (
                      <button
                        key={dateKey}
                        type="button"
                        onClick={() => handleSelectDateChip(dateKey)}
                        className={`px-3 py-0.5 rounded-full text-[12px] whitespace-nowrap transition-colors cursor-pointer ${
                          isSelected
                            ? 'border border-[#EB6E2D] bg-[#FFFCF7] text-[#C65214] font-semibold shadow-2xs'
                            : 'text-[#6B5650] hover:text-[#2E1412] font-medium'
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
                className="w-8 h-8 rounded-full bg-[#FFFCF7] border border-[#E6DDD0] flex items-center justify-center text-[#4A3531] hover:bg-[#F5EFE4] hover:border-[#D9C6B2] transition-colors cursor-pointer shadow-2xs"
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
                      ? 'bg-[#FCE7D6] border-[#EB6E2D] text-[#C65214]'
                      : 'bg-[#FFFCF7] border-[#E6DDD0] text-[#4A3531] hover:bg-[#F5EFE4]'
                  }`}
                >
                  <CalendarIcon className="w-4 h-4" strokeWidth={1.75} />
                </button>

                {calendarOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl bg-[#FFFCF7] border border-[#E4DBCC] shadow-xl p-3.5 z-50 animate-fade-in">
                    <div className="flex items-center justify-between mb-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMonthKey((prev) => shiftMonthKey(prev, -1))
                        }
                        aria-label="Calendar previous month"
                        className="p-1 rounded-lg hover:bg-[#F3ECE0] text-[#4A3531] cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-bold text-[#2E1412]">
                        {formatMonthHeading(selectedMonthKey)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMonthKey((prev) => shiftMonthKey(prev, 1))
                        }
                        aria-label="Calendar next month"
                        className="p-1 rounded-lg hover:bg-[#F3ECE0] text-[#4A3531] cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-[#8E7A74] mb-1">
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
                                ? 'bg-[#EB6E2D] text-white font-semibold'
                                : hasCaptures
                                  ? 'bg-[#FCE7D6]/80 text-[#9C3E0E] font-semibold hover:bg-[#F8D6BA]'
                                  : 'text-[#6B5650] hover:bg-[#F3ECE0]'
                            }`}
                          >
                            {cell.day}
                            {hasCaptures && !isSelected && (
                              <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#EB6E2D]" />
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
                className="h-[110px] rounded-[18px] bg-[#FFFCF7] border border-[#EAE1D3] animate-pulse"
              />
            ))}
          </div>
        ) : dateGroups.length === 0 ? (
          <div className="rounded-2xl bg-[#FFFCF7] border border-[#E7DEC9] px-6 py-12 text-center shadow-2xs">
            <Scan className="w-8 h-8 text-[#8E7A74]/60 mx-auto mb-3" strokeWidth={1.6} />
            <h3 className="text-[15.5px] font-bold text-[#2E1412]">
              {searchQuery.trim() || filter !== 'all'
                ? 'No matching captures found'
                : 'No captures in this month'}
            </h3>
            <p className="text-[13px] text-[#6B5650] mt-1 max-w-md mx-auto">
              {searchQuery.trim() || filter !== 'all'
                ? 'Try clearing your search or switching capture filters.'
                : availableMonths.length > 0
                  ? 'Select another month above or view all captures across dates.'
                  : 'Use the + button anytime to save a link, screenshot, document, note, or conversation.'}
            </p>
            {(searchQuery.trim() || filter !== 'all' || (!showAllMonths && availableMonths.length > 0)) && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {(searchQuery.trim() || filter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setFilter('all');
                    }}
                    className="px-4 py-1.5 rounded-full bg-[#FCE7D6] text-[#C65214] text-xs font-semibold hover:bg-[#F9D8BD] transition-colors cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
                {!showAllMonths && availableMonths.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllMonths(true)}
                    className="px-4 py-1.5 rounded-full bg-[#F5EFE4] text-[#2E1412] text-xs font-semibold hover:bg-[#ECE2D1] transition-colors cursor-pointer"
                  >
                    Show all {searchedAndTypeFiltered.length} captures
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <WindingCaptureTrail nodeColors={nodeColors} layoutKey={layoutKey}>
            {dateGroups.map((group) => (
              <section
                key={group.dateKey}
                ref={(el) => {
                  dateGroupRefs.current[group.dateKey] = el;
                }}
                aria-label={group.heading}
                className="scroll-mt-6"
              >
                <div className="flex items-baseline gap-2 mb-3">
                  <h3 className="text-[15.5px] sm:text-[16.5px] font-bold text-[#2E1412]">
                    {group.heading}
                  </h3>
                  <span className="text-[12.5px] text-[#7D6660] font-medium">
                    · {group.entries.length}{' '}
                    {group.entries.length === 1 ? 'capture' : 'captures'}
                  </span>
                </div>

                <div className="space-y-3">
                  {group.entries.map((item) => (
                    <CaptureTimelineCard
                      key={item.id}
                      item={item}
                      isBookmarked={bookmarkedIds.has(item.id)}
                      onOpen={(entry) => navigate(entry.to)}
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
    </div>
  );
}
