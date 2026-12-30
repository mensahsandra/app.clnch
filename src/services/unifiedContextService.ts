import type { ApplicationSession, InquiryStage, Opportunity } from '../types';
import type { ImportRecord } from '../context/MemoryContext';
import {
  getArchivedCaptureIds,
  getStoredCaptureMetaMap,
  inferDomainFromUrl,
  type CaptureMediaType,
} from './captureService';
import {
  getThreadWorkspaceState,
  saveThreadWorkspaceState,
  type ThreadDecisionItem,
  type ThreadNextStepItem,
  type ThreadNoteEntry,
  type ThreadWorkStatus,
} from './threadWorkspaceService';
import type { TrailNodeColor } from '../components/WindingCaptureTrail';

export type ThreadPurposeType = 'application' | 'research' | 'product' | 'exploratory';

export type ThreadBadgeStyle =
  | 'maroon'
  | 'layers'
  | 'grad'
  | 'leaf'
  | 'briefcase'
  | 'compass';

export interface StandaloneCaptureInput {
  captureType: CaptureMediaType;
  title: string;
  sourceUrl?: string;
  sourceLabel?: string;
  rawContent?: string;
  userReason?: string;
  aiInterpretation?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: string;
  thumbnailDataUrl?: string;
}

export interface CanonicalCapture {
  id: string;
  userId: string;
  captureType: CaptureMediaType;
  title: string;
  description?: string;
  userReason?: string;
  aiInterpretation?: string;
  rawContent?: string;
  sourceLabel: string;
  sourceUrl?: string;
  domain?: string;
  thumbnailUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: string;
  providerLabel?: string;
  timestampMs: number;
  sourceEntity: 'opportunity' | 'session' | 'import' | 'standalone';
  rawEntityId: string;
  sessionId?: string;
  opportunityId?: string;
  to: string;
  nodeColor: TrailNodeColor;
  connectedThreadIds: string[];
}

export interface CanonicalThread {
  id: string;
  userId: string;
  title: string;
  purpose: string;
  threadType: ThreadPurposeType;
  status: ThreadWorkStatus;
  org?: string;
  category?: string;
  sourceUrl?: string;
  sessionId?: string;
  opportunityId?: string;
  stage?: InquiryStage;
  opportunityStatus?: string;
  requirements?: string[];
  updatedAtMs: number;
  to: string;
  badgeStyle: ThreadBadgeStyle;
  monogram?: string;
  connectedCaptureIds: string[];
  isStandalone?: boolean;
}

export interface CaptureThreadLink {
  captureId: string;
  threadId: string;
  userId: string;
  linkReason?: string;
  linkedBy: 'user' | 'suggestion_accepted' | 'initial';
  createdAt: string;
}

export interface RelationshipSuggestion {
  threadId: string;
  threadTitle: string;
  threadType: ThreadPurposeType;
  matchedTerms: string[];
  reason: string;
  score: number;
}

export interface GroundedThreadRetrievalBundle {
  thread: CanonicalThread;
  captures: CanonicalCapture[];
  notes: ThreadNoteEntry[];
  decisions: ThreadDecisionItem[];
  nextSteps: ThreadNextStepItem[];
  conversations: Array<{ id: string; title: string; preview?: string }>;
  matchedSnippet?: string;
}

const STANDALONE_CAPTURES_PREFIX = 'clnch_standalone_captures_v1:';
const CUSTOM_THREADS_PREFIX = 'clnch_custom_threads_v1:';
const CAPTURE_THREAD_LINKS_PREFIX = 'clnch_capture_thread_links_v1:';
const UNLINKED_DEFAULTS_PREFIX = 'clnch_capture_thread_unlinked_v1:';
const DELETED_THREADS_PREFIX = 'clnch_deleted_threads_v1:';
const CAPTURE_REASON_OVERRIDE_PREFIX = 'clnch_capture_reason_overrides_v1:';
const DISMISSED_SUGGESTIONS_PREFIX = 'clnch_dismissed_suggestions_v1:';

const STOP_WORDS = new Set([
  'about',
  'after',
  'against',
  'because',
  'before',
  'being',
  'between',
  'could',
  'every',
  'explore',
  'exploration',
  'finding',
  'focus',
  'forward',
  'from',
  'goals',
  'grant',
  'grants',
  'have',
  'ideas',
  'into',
  'more',
  'notes',
  'other',
  'paper',
  'project',
  'projects',
  'pursuit',
  'pursuits',
  'research',
  'saved',
  'should',
  'some',
  'that',
  'their',
  'there',
  'these',
  'they',
  'this',
  'thread',
  'threads',
  'using',
  'what',
  'when',
  'where',
  'which',
  'while',
  'with',
  'work',
  'working',
  'would',
  'your',
]);

function userScope(userId?: string | null): string {
  return userId && userId.trim() ? userId.trim() : 'anon';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
  const userId = key.includes(':') ? key.split(':').slice(1).join(':') : '';
  if (!userId || userId === 'anon') return;
  void import('./workspacePersistence').then((store) => {
    if (key.startsWith('clnch_standalone_captures_v1:')) {
      return store.persistStandaloneCaptures(userId, value as never);
    }
    if (key.startsWith('clnch_custom_threads_v1:')) {
      return store.persistCustomThreads(userId, value as never);
    }
    if (key.startsWith('clnch_capture_thread_links_v1:')) {
      return store.persistCaptureThreadLinks(userId, value as never);
    }
    return undefined;
  });
}

const NODE_COLORS_BY_TYPE: Record<CaptureMediaType, TrailNodeColor> = {
  link: 'orange',
  document: 'blue',
  note: 'violet',
  screenshot: 'teal',
  conversation: 'blue',
};

function parseTimestampMs(raw?: string, fallback?: number): number {
  if (raw) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback ?? Date.now();
}

export function inferThreadPurposeType(
  title: string,
  purposeOrCategory?: string,
  hasOpportunity?: boolean
): ThreadPurposeType {
  const text = `${title} ${purposeOrCategory || ''}`.toLowerCase();
  if (
    hasOpportunity ||
    /grant|fellowship|scholarship|application|admissions|accelerator|apply|job|internship/i.test(text)
  ) {
    return 'application';
  }
  if (/research|paper|study|analysis|literature|sensing|energy|climate|thesis|science/i.test(text)) {
    return 'research';
  }
  if (/product|dev|development|build|architecture|app|system|engineering|platform|lens|tool/i.test(text)) {
    return 'product';
  }
  return 'exploratory';
}

export function pickThreadBadge(
  title: string,
  category?: string,
  threadType?: ThreadPurposeType
): { style: ThreadBadgeStyle; monogram?: string } {
  const combined = `${title} ${category || ''}`.toLowerCase();
  if (/16vc|founder|vc|grant|seed|fellowship|yc/i.test(combined)) {
    const words = title.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/);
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
  if (
    threadType === 'application' ||
    /stanford|university|college|school|academic|scholarship|admissions/i.test(combined)
  ) {
    return { style: 'grad' };
  }
  if (/energy|climate|green|research|sustainab|bio|infra/i.test(combined) || threadType === 'research') {
    return { style: 'leaf' };
  }
  if (/job|career|internship|role|hiring|work/i.test(combined)) {
    return { style: 'briefcase' };
  }
  if (
    threadType === 'product' ||
    /grid|product|system|stack|app|project|lab|architecture|dev/i.test(combined)
  ) {
    return { style: 'layers' };
  }
  return { style: 'compass' };
}

// ---------- Standalone Captures (captures that exist with 0 threads) ----------

export function getStandaloneCaptures(userId?: string | null): CanonicalCapture[] {
  const scope = userScope(userId);
  const raw = readJson<CanonicalCapture[]>(`${STANDALONE_CAPTURES_PREFIX}${scope}`, []);
  return Array.isArray(raw) ? raw.filter((c) => c.userId === scope) : [];
}

export function createStandaloneCapture(
  userId: string | null | undefined,
  input: StandaloneCaptureInput
): CanonicalCapture {
  const scope = userScope(userId);
  const id = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const domain = inferDomainFromUrl(input.sourceUrl);
  const capture: CanonicalCapture = {
    id,
    userId: scope,
    captureType: input.captureType,
    title: input.title.trim() || 'Captured item',
    description: input.rawContent?.trim() || input.aiInterpretation?.trim() || undefined,
    userReason: input.userReason?.trim() || undefined,
    aiInterpretation: input.aiInterpretation?.trim() || undefined,
    rawContent: input.rawContent?.trim() || undefined,
    sourceLabel: input.sourceLabel?.trim() || domain || 'Saved capture',
    sourceUrl: input.sourceUrl?.trim() || undefined,
    domain,
    thumbnailUrl: input.thumbnailDataUrl,
    fileName: input.fileName,
    fileType: input.fileType,
    fileSize: input.fileSize,
    timestampMs: Date.now(),
    sourceEntity: 'standalone',
    rawEntityId: id,
    to: `/captures?capture=${encodeURIComponent(id)}`,
    nodeColor: NODE_COLORS_BY_TYPE[input.captureType],
    connectedThreadIds: [],
  };

  const existing = getStandaloneCaptures(userId);
  writeJson(`${STANDALONE_CAPTURES_PREFIX}${scope}`, [capture, ...existing]);
  return capture;
}

// ---------- Custom / Standalone Threads (can exist with 0 captures) ----------

export function getCustomThreads(userId?: string | null): CanonicalThread[] {
  const scope = userScope(userId);
  const raw = readJson<CanonicalThread[]>(`${CUSTOM_THREADS_PREFIX}${scope}`, []);
  return Array.isArray(raw) ? raw.filter((t) => t.userId === scope) : [];
}

export function createThreadRecord(
  userId: string | null | undefined,
  params: {
    title: string;
    purpose?: string;
    threadType?: ThreadPurposeType;
    initialCaptureId?: string;
  }
): CanonicalThread {
  const scope = userScope(userId);
  const cleanTitle = params.title.trim() || 'Untitled Thread';
  const cleanPurpose =
    params.purpose?.trim() || `Ongoing exploration and context around ${cleanTitle}.`;
  const threadType =
    params.threadType || inferThreadPurposeType(cleanTitle, cleanPurpose, false);
  const badge = pickThreadBadge(cleanTitle, cleanPurpose, threadType);
  const id = `thr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const thread: CanonicalThread = {
    id,
    userId: scope,
    title: cleanTitle,
    purpose: cleanPurpose,
    threadType,
    status: 'exploring',
    updatedAtMs: Date.now(),
    to: `/captures?tab=threads&thread=${encodeURIComponent(id)}`,
    badgeStyle: badge.style,
    monogram: badge.monogram,
    connectedCaptureIds: params.initialCaptureId ? [params.initialCaptureId] : [],
    isStandalone: true,
  };

  const existing = getCustomThreads(userId);
  writeJson(`${CUSTOM_THREADS_PREFIX}${scope}`, [thread, ...existing]);

  // Seed initial workspace state
  const state = getThreadWorkspaceState(userId, id);
  saveThreadWorkspaceState(userId, id, state);

  if (params.initialCaptureId) {
    linkCaptureToThread(userId, params.initialCaptureId, id, {
      linkedBy: 'initial',
      linkReason: `Created thread "${cleanTitle}" from capture`,
    });
  }

  return thread;
}

export function getDeletedThreadIds(userId?: string | null): Set<string> {
  const scope = userScope(userId);
  const raw = readJson<string[]>(`${DELETED_THREADS_PREFIX}${scope}`, []);
  return new Set(Array.isArray(raw) ? raw : []);
}

/**
 * Deletes a Thread and removes its junction links WITHOUT deleting any Captures.
 */
export function deleteThreadWithoutDeletingCaptures(
  userId: string | null | undefined,
  threadId: string
): void {
  const scope = userScope(userId);

  // 1. Remove from custom threads if standalone
  const remainingCustom = getCustomThreads(userId).filter((t) => t.id !== threadId);
  writeJson(`${CUSTOM_THREADS_PREFIX}${scope}`, remainingCustom);

  // 2. Record deleted ID so derived threads don't resurrect it
  const deleted = getDeletedThreadIds(userId);
  deleted.add(threadId);
  writeJson(`${DELETED_THREADS_PREFIX}${scope}`, Array.from(deleted));

  // 3. Remove junction rows pointing to this thread (captures remain intact!)
  const remainingLinks = getExplicitCaptureThreadLinks(userId).filter(
    (link) => link.threadId !== threadId
  );
  writeJson(`${CAPTURE_THREAD_LINKS_PREFIX}${scope}`, remainingLinks);
}

// ---------- Many-to-Many Junction: Capture <-> Thread ----------

export function getExplicitCaptureThreadLinks(userId?: string | null): CaptureThreadLink[] {
  const scope = userScope(userId);
  const raw = readJson<CaptureThreadLink[]>(`${CAPTURE_THREAD_LINKS_PREFIX}${scope}`, []);
  return Array.isArray(raw) ? raw.filter((l) => l.userId === scope) : [];
}

function getUnlinkedDefaultPairs(userId?: string | null): Set<string> {
  const scope = userScope(userId);
  const raw = readJson<string[]>(`${UNLINKED_DEFAULTS_PREFIX}${scope}`, []);
  return new Set(Array.isArray(raw) ? raw : []);
}

function pairKey(captureId: string, threadId: string): string {
  return `${captureId}::${threadId}`;
}

export function linkCaptureToThread(
  userId: string | null | undefined,
  captureId: string,
  threadId: string,
  options?: {
    linkReason?: string;
    linkedBy?: CaptureThreadLink['linkedBy'];
  }
): CaptureThreadLink[] {
  const scope = userScope(userId);
  const links = getExplicitCaptureThreadLinks(userId);

  // Clear any prior unlinked tombstone for this pair
  const unlinked = getUnlinkedDefaultPairs(userId);
  if (unlinked.delete(pairKey(captureId, threadId))) {
    writeJson(`${UNLINKED_DEFAULTS_PREFIX}${scope}`, Array.from(unlinked));
  }

  const already = links.some(
    (l) => l.captureId === captureId && l.threadId === threadId && l.userId === scope
  );
  if (already) return links;

  const next: CaptureThreadLink[] = [
    ...links,
    {
      captureId,
      threadId,
      userId: scope,
      linkReason: options?.linkReason,
      linkedBy: options?.linkedBy || 'user',
      createdAt: new Date().toISOString(),
    },
  ];
  writeJson(`${CAPTURE_THREAD_LINKS_PREFIX}${scope}`, next);
  return next;
}

/**
 * Detaches a Capture from a Thread without deleting either the Capture or the Thread.
 */
export function unlinkCaptureFromThread(
  userId: string | null | undefined,
  captureId: string,
  threadId: string
): void {
  const scope = userScope(userId);
  const links = getExplicitCaptureThreadLinks(userId).filter(
    (l) => !(l.captureId === captureId && l.threadId === threadId)
  );
  writeJson(`${CAPTURE_THREAD_LINKS_PREFIX}${scope}`, links);

  // Record tombstone in case this pair came from a natural 1:1 session/opportunity match
  const unlinked = getUnlinkedDefaultPairs(userId);
  unlinked.add(pairKey(captureId, threadId));
  writeJson(`${UNLINKED_DEFAULTS_PREFIX}${scope}`, Array.from(unlinked));
}

// ---------- Capture Reason Overrides (Preserve user reason without mutating source) ----------

export function getCaptureReasonOverrides(userId?: string | null): Record<string, string> {
  return readJson<Record<string, string>>(
    `${CAPTURE_REASON_OVERRIDE_PREFIX}${userScope(userId)}`,
    {}
  );
}

export function saveCaptureReasonOverride(
  userId: string | null | undefined,
  captureId: string,
  reason: string
): void {
  const scope = userScope(userId);
  const map = getCaptureReasonOverrides(userId);
  const trimmed = reason.trim();
  if (trimmed) {
    map[captureId] = trimmed;
  } else {
    delete map[captureId];
  }
  writeJson(`${CAPTURE_REASON_OVERRIDE_PREFIX}${scope}`, map);
}

// ---------- Dismissed Relationship Suggestions ----------

function getDismissedSuggestionKeys(userId?: string | null): Set<string> {
  const raw = readJson<string[]>(
    `${DISMISSED_SUGGESTIONS_PREFIX}${userScope(userId)}`,
    []
  );
  return new Set(Array.isArray(raw) ? raw : []);
}

export function dismissThreadSuggestion(
  userId: string | null | undefined,
  captureId: string,
  threadId: string
): void {
  const scope = userScope(userId);
  const dismissed = getDismissedSuggestionKeys(userId);
  dismissed.add(pairKey(captureId, threadId));
  writeJson(`${DISMISSED_SUGGESTIONS_PREFIX}${scope}`, Array.from(dismissed));
}

// ---------- Unified Resolution: Canonical Captures + Canonical Threads + M:N Graph ----------

export function buildUnifiedContextGraph(params: {
  userId?: string | null;
  sessions: ApplicationSession[];
  opportunities: Opportunity[];
  imports: ImportRecord[];
}): {
  captures: CanonicalCapture[];
  threads: CanonicalThread[];
  links: CaptureThreadLink[];
} {
  const scope = userScope(params.userId);
  const archivedIds = getArchivedCaptureIds(params.userId);
  const storedMetaMap = getStoredCaptureMetaMap(params.userId);
  const reasonOverrides = getCaptureReasonOverrides(params.userId);
  const deletedThreadIds = getDeletedThreadIds(params.userId);
  const explicitLinks = getExplicitCaptureThreadLinks(params.userId);
  const unlinkedPairs = getUnlinkedDefaultPairs(params.userId);

  const oppById = new Map<string, Opportunity>(params.opportunities.map((o) => [o.id, o]));
  const consumedOppIds = new Set<string>();

  const captures: CanonicalCapture[] = [];
  const threads: CanonicalThread[] = [];
  const seenThreadIds = new Set<string>();

  // Helper to attach thread edges cleanly
  const captureThreadsMap = new Map<string, Set<string>>();
  const addEdge = (captureId: string, threadId: string) => {
    if (deletedThreadIds.has(threadId)) return;
    if (unlinkedPairs.has(pairKey(captureId, threadId))) return;
    let set = captureThreadsMap.get(captureId);
    if (!set) {
      set = new Set<string>();
      captureThreadsMap.set(captureId, set);
    }
    set.add(threadId);
  };

  // 1. Standalone user-created Threads
  for (const customThread of getCustomThreads(params.userId)) {
    if (deletedThreadIds.has(customThread.id)) continue;
    if (archivedIds.has(customThread.id)) continue;
    seenThreadIds.add(customThread.id);
    threads.push({
      ...customThread,
      connectedCaptureIds: [],
    });
  }

  // 2. Sessions -> Canonical Captures + derived Threads (if not deleted)
  for (const sess of params.sessions) {
    const linkedOpp = sess.opportunity_id ? oppById.get(sess.opportunity_id) : undefined;
    if (linkedOpp) consumedOppIds.add(linkedOpp.id);

    const captureId = `sess-${sess.id}`;
    const threadId = `sess-${sess.id}`;

    // Session thread exists unless explicitly archived or deleted
    const threadAlive =
      sess.status !== 'archived' && !archivedIds.has(threadId) && !deletedThreadIds.has(threadId);

    if (threadAlive && !seenThreadIds.has(threadId)) {
      const title = linkedOpp?.title || sess.opportunity_title || 'Untitled Thread';
      const purpose =
        linkedOpp?.description ||
        sess.inquiry_query ||
        sess.last_message_preview ||
        (sess.opportunity_org ? `Working thread with ${sess.opportunity_org}.` : 'Active pursuit and context.');
      const threadType = inferThreadPurposeType(title, `${linkedOpp?.category || ''} ${purpose}`, Boolean(linkedOpp));
      const badge = pickThreadBadge(`${title} ${sess.opportunity_org || ''}`, linkedOpp?.category, threadType);
      const ws = getThreadWorkspaceState(params.userId, threadId, {
        sessionId: sess.id,
        stage: sess.current_stage,
        opportunityStatus: linkedOpp?.status,
        requirements: linkedOpp?.requirements,
      });

      seenThreadIds.add(threadId);
      threads.push({
        id: threadId,
        userId: scope,
        title,
        purpose: ws.customDescription || purpose,
        threadType,
        status: ws.status,
        org: linkedOpp?.org || sess.opportunity_org,
        category: linkedOpp?.category,
        sourceUrl: sess.opportunity_link || linkedOpp?.link,
        sessionId: sess.id,
        opportunityId: linkedOpp?.id,
        stage: sess.current_stage,
        opportunityStatus: linkedOpp?.status,
        requirements: linkedOpp?.requirements,
        updatedAtMs: parseTimestampMs(sess.last_active_at || sess.created_at),
        to: `/chat/${sess.id}`,
        badgeStyle: badge.style,
        monogram: badge.monogram,
        connectedCaptureIds: [],
      });
    }

    // Even if its default thread was deleted, the Capture itself stays alive unless archived!
    if (sess.status !== 'archived' && !archivedIds.has(captureId)) {
      const meta = storedMetaMap[captureId];
      const rawUrl = meta?.sourceUrl || sess.opportunity_link || linkedOpp?.link;
      const domain = inferDomainFromUrl(rawUrl);

      let captureType: CaptureMediaType = meta?.captureType || 'conversation';
      if (!meta?.captureType) {
        if (rawUrl) captureType = 'link';
        else if (
          sess.opportunity_org === 'Captured Note' ||
          sess.opportunity_org === 'Note & Research'
        ) {
          captureType = 'note';
        }
      }

      const timestampMs = parseTimestampMs(
        meta?.createdAt || sess.created_at || sess.last_active_at || linkedOpp?.createdAt
      );
      const userReason = reasonOverrides[captureId] ?? meta?.reason;
      const aiInterpretation =
        meta?.summary || linkedOpp?.description || sess.last_message_preview || undefined;

      captures.push({
        id: captureId,
        userId: scope,
        captureType,
        title: meta?.title || linkedOpp?.title || sess.opportunity_title || 'Captured item',
        description: userReason || aiInterpretation || sess.inquiry_query,
        userReason,
        aiInterpretation,
        rawContent: sess.inquiry_query,
        sourceLabel: meta?.sourceLabel || linkedOpp?.org || sess.opportunity_org || domain || 'CLNCH',
        sourceUrl: rawUrl,
        domain,
        thumbnailUrl: meta?.thumbnailDataUrl,
        fileName: meta?.fileName,
        fileType: meta?.fileType,
        fileSize: meta?.fileSize,
        providerLabel:
          meta?.providerLabel || (captureType === 'conversation' ? 'CLNCH Chat' : undefined),
        timestampMs,
        sourceEntity: 'session',
        rawEntityId: sess.id,
        sessionId: sess.id,
        opportunityId: linkedOpp?.id,
        to: `/chat/${sess.id}`,
        nodeColor: NODE_COLORS_BY_TYPE[captureType],
        connectedThreadIds: [],
      });

      if (threadAlive) {
        addEdge(captureId, threadId);
      }
    }
  }

  // 3. Opportunities not linked to a session -> Canonical Captures + optional Opportunity Thread
  for (const opp of params.opportunities) {
    if (consumedOppIds.has(opp.id)) continue;
    const captureId = `opp-${opp.id}`;
    const threadId = `opp-${opp.id}`;
    const threadAlive =
      !opp.archived &&
      opp.status !== 'archived' &&
      !archivedIds.has(threadId) &&
      !deletedThreadIds.has(threadId);

    if (threadAlive && !seenThreadIds.has(threadId)) {
      const purpose =
        opp.description || (opp.org ? `Research, prepare and act on ${opp.org}.` : 'Saved pursuit and context.');
      const threadType = inferThreadPurposeType(opp.title, opp.category, true);
      const badge = pickThreadBadge(`${opp.title} ${opp.org || ''}`, opp.category, threadType);
      const ws = getThreadWorkspaceState(params.userId, threadId, {
        opportunityStatus: opp.status,
        requirements: opp.requirements,
      });

      seenThreadIds.add(threadId);
      threads.push({
        id: threadId,
        userId: scope,
        title: opp.title,
        purpose: ws.customDescription || purpose,
        threadType,
        status: ws.status,
        org: opp.org,
        category: opp.category,
        sourceUrl: opp.link || opp.application_url,
        opportunityId: opp.id,
        opportunityStatus: opp.status,
        requirements: opp.requirements,
        updatedAtMs: parseTimestampMs(opp.createdAt),
        to: `/found?q=${encodeURIComponent(opp.title)}`,
        badgeStyle: badge.style,
        monogram: badge.monogram,
        connectedCaptureIds: [],
      });
    }

    if (!opp.archived && opp.status !== 'archived' && !archivedIds.has(captureId)) {
      const meta = storedMetaMap[captureId];
      const rawUrl = meta?.sourceUrl || opp.link || opp.application_url;
      const domain = inferDomainFromUrl(rawUrl);
      const userReason = reasonOverrides[captureId] ?? meta?.reason;
      const aiInterpretation =
        opp.description ||
        (opp.org ? `Saved from ${opp.org}${opp.deadline ? ` · Due ${opp.deadline}` : ''}` : undefined);

      captures.push({
        id: captureId,
        userId: scope,
        captureType: meta?.captureType || 'link',
        title: opp.title,
        description: userReason || aiInterpretation,
        userReason,
        aiInterpretation,
        sourceLabel: opp.org || domain || 'Saved link',
        sourceUrl: rawUrl,
        domain,
        thumbnailUrl: meta?.thumbnailDataUrl,
        timestampMs: parseTimestampMs(opp.createdAt || meta?.createdAt),
        sourceEntity: 'opportunity',
        rawEntityId: opp.id,
        opportunityId: opp.id,
        to: `/found?q=${encodeURIComponent(opp.title)}`,
        nodeColor: 'orange',
        connectedThreadIds: [],
      });

      if (threadAlive) {
        addEdge(captureId, threadId);
      }
    }
  }

  // 4. Imported files -> Independent Captures (zero threads unless explicitly connected!)
  for (const imp of params.imports) {
    const captureId = `imp-${imp.id}`;
    if (archivedIds.has(captureId)) continue;
    const lowerType = `${imp.fileType} ${imp.fileName}`.toLowerCase();
    const isImage =
      lowerType.includes('image') || /\.(png|jpe?g|webp|gif)$/i.test(imp.fileName);
    const captureType: CaptureMediaType = isImage ? 'screenshot' : 'document';
    const userReason = reasonOverrides[captureId];

    captures.push({
      id: captureId,
      userId: scope,
      captureType,
      title: imp.fileName,
      description: userReason || imp.extractedText || `${imp.fileType} · ${imp.fileSize}`,
      userReason,
      aiInterpretation: imp.extractedText || undefined,
      rawContent: imp.extractedText || undefined,
      sourceLabel: 'Uploaded File',
      fileName: imp.fileName,
      fileType: imp.fileName.split('.').pop()?.toUpperCase() || imp.fileType,
      fileSize: imp.fileSize,
      timestampMs: parseTimestampMs(imp.uploadedAt),
      sourceEntity: 'import',
      rawEntityId: imp.id,
      to: '/settings?tab=imports',
      nodeColor: NODE_COLORS_BY_TYPE[captureType],
      connectedThreadIds: [],
    });
  }

  // 5. Standalone captures (explicitly saved without creating a Thread)
  for (const standalone of getStandaloneCaptures(params.userId)) {
    if (archivedIds.has(standalone.id)) continue;
    const userReason = reasonOverrides[standalone.id] ?? standalone.userReason;
    captures.push({
      ...standalone,
      userReason,
      description: userReason || standalone.description || standalone.aiInterpretation,
      connectedThreadIds: [],
    });
  }

  // 6. Apply all explicit M:N capture_threads links
  const validThreadIds = new Set(threads.map((t) => t.id));
  const validCaptureIds = new Set(captures.map((c) => c.id));
  for (const link of explicitLinks) {
    if (validCaptureIds.has(link.captureId) && validThreadIds.has(link.threadId)) {
      let set = captureThreadsMap.get(link.captureId);
      if (!set) {
        set = new Set<string>();
        captureThreadsMap.set(link.captureId, set);
      }
      set.add(link.threadId);
    }
  }

  // Populate bidirectional IDs cleanly
  const threadCapturesMap = new Map<string, string[]>();
  for (const cap of captures) {
    const tSet = captureThreadsMap.get(cap.id);
    cap.connectedThreadIds = tSet ? Array.from(tSet).filter((tid) => validThreadIds.has(tid)) : [];
    for (const tid of cap.connectedThreadIds) {
      const list = threadCapturesMap.get(tid) || [];
      list.push(cap.id);
      threadCapturesMap.set(tid, list);
    }
  }

  for (const thr of threads) {
    thr.connectedCaptureIds = threadCapturesMap.get(thr.id) || [];
  }

  captures.sort((a, b) => b.timestampMs - a.timestampMs);
  threads.sort((a, b) => b.updatedAtMs - a.updatedAtMs);

  return { captures, threads, links: explicitLinks };
}

// ---------- Explainable Intelligent Relationship Suggestions ----------

function extractSignificantTerms(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return Array.from(new Set(words));
}

/**
 * Generates explainable, strictly evidence-grounded suggestions linking a Capture to relevant Threads.
 * Never fabricates matches or auto-connects without explicit user approval.
 */
export function computeThreadSuggestionsForCapture(params: {
  userId?: string | null;
  capture: CanonicalCapture;
  threads: CanonicalThread[];
  allCaptures: CanonicalCapture[];
}): RelationshipSuggestion[] {
  const { userId, capture, threads, allCaptures } = params;
  const dismissed = getDismissedSuggestionKeys(userId);
  const alreadyConnected = new Set(capture.connectedThreadIds);

  const captureText = [
    capture.title,
    capture.userReason,
    capture.description,
    capture.rawContent,
    capture.aiInterpretation,
    capture.sourceLabel,
    capture.domain,
  ]
    .filter(Boolean)
    .join(' ');

  const captureTerms = new Set(extractSignificantTerms(captureText));
  if (captureTerms.size === 0) return [];

  const captureById = new Map<string, CanonicalCapture>(allCaptures.map((c) => [c.id, c]));
  const suggestions: RelationshipSuggestion[] = [];

  for (const thread of threads) {
    if (alreadyConnected.has(thread.id)) continue;
    if (dismissed.has(pairKey(capture.id, thread.id))) continue;

    const ws = getThreadWorkspaceState(userId, thread.id, {
      sessionId: thread.sessionId,
      stage: thread.stage,
      opportunityStatus: thread.opportunityStatus,
    });

    const connectedTitlesAndReasons = thread.connectedCaptureIds
      .map((cid) => captureById.get(cid))
      .filter((c): c is CanonicalCapture => Boolean(c))
      .map((c) => `${c.title} ${c.userReason || ''}`)
      .join(' ');

    const threadText = [
      thread.title,
      thread.purpose,
      thread.org,
      thread.category,
      ws.notes.map((n) => `${n.title} ${n.body}`).join(' '),
      ws.decisions.map((d) => `${d.title} ${d.rationale || ''}`).join(' '),
      connectedTitlesAndReasons,
    ]
      .filter(Boolean)
      .join(' ');

    const threadTitleTerms = new Set(extractSignificantTerms(thread.title));
    const threadAllTerms = new Set(extractSignificantTerms(threadText));

    const matchedTitleTerms: string[] = [];
    const matchedContextTerms: string[] = [];

    for (const term of captureTerms) {
      if (threadTitleTerms.has(term)) {
        matchedTitleTerms.push(term);
      } else if (threadAllTerms.has(term)) {
        matchedContextTerms.push(term);
      }
    }

    const matchedTerms = [...matchedTitleTerms, ...matchedContextTerms].slice(0, 4);
    const score = matchedTitleTerms.length * 3 + matchedContextTerms.length;

    // Require genuine overlap (at least 1 strong title term + 1 other signal, or >= 2 distinct domain terms)
    if (score >= 3 || matchedTerms.length >= 2) {
      const reason =
        matchedTitleTerms.length > 0
          ? `Shares topic focus on ${matchedTerms.map((t) => `"${t}"`).join(', ')} with ${thread.title}.`
          : `Relates to saved context (${matchedTerms.map((t) => `"${t}"`).join(', ')}) inside ${thread.title}.`;

      suggestions.push({
        threadId: thread.id,
        threadTitle: thread.title,
        threadType: thread.threadType,
        matchedTerms,
        reason,
        score,
      });
    }
  }

  return suggestions.sort((a, b) => b.score - a.score).slice(0, 3);
}

// ---------- Cross-Record Retrieval Across Thread + Connected Captures ----------

export function buildGroundedThreadRetrievalBundle(params: {
  userId?: string | null;
  thread: CanonicalThread;
  allCaptures: CanonicalCapture[];
  sessions: ApplicationSession[];
}): GroundedThreadRetrievalBundle {
  const { userId, thread, allCaptures, sessions } = params;
  const captureById = new Map<string, CanonicalCapture>(allCaptures.map((c) => [c.id, c]));
  const connectedCaptures = thread.connectedCaptureIds
    .map((id) => captureById.get(id))
    .filter((c): c is CanonicalCapture => Boolean(c));

  const ws = getThreadWorkspaceState(userId, thread.id, {
    sessionId: thread.sessionId,
    stage: thread.stage,
    opportunityStatus: thread.opportunityStatus,
    requirements: thread.requirements,
  });

  const relatedSessionIds = new Set<string>();
  if (thread.sessionId) relatedSessionIds.add(thread.sessionId);
  for (const cap of connectedCaptures) {
    if (cap.sessionId) relatedSessionIds.add(cap.sessionId);
  }

  const conversations = sessions
    .filter((s) => relatedSessionIds.has(s.id))
    .map((s) => ({
      id: s.id,
      title: s.opportunity_title || 'Conversation',
      preview: s.last_message_preview || s.inquiry_query,
    }));

  return {
    thread,
    captures: connectedCaptures,
    notes: ws.notes,
    decisions: ws.decisions,
    nextSteps: ws.nextSteps,
    conversations,
  };
}

export function searchAcrossThreadsAndCaptures(params: {
  query: string;
  threads: CanonicalThread[];
  captures: CanonicalCapture[];
  userId?: string | null;
  transcriptSessionMatches?: Set<string>;
}): {
  matchedThreads: CanonicalThread[];
  matchedCaptures: CanonicalCapture[];
} {
  const q = params.query.trim().toLowerCase();
  if (!q) {
    return { matchedThreads: params.threads, matchedCaptures: params.captures };
  }

  const captureById = new Map<string, CanonicalCapture>(params.captures.map((c) => [c.id, c]));
  const threadById = new Map<string, CanonicalThread>(params.threads.map((t) => [t.id, t]));

  const matchedCaptures = params.captures.filter((cap) => {
    if (cap.sessionId && params.transcriptSessionMatches?.has(cap.sessionId)) return true;
    const connectedThreadNames = cap.connectedThreadIds
      .map((tid) => threadById.get(tid)?.title)
      .filter(Boolean)
      .join(' ');
    const haystack = [
      cap.title,
      cap.description,
      cap.userReason,
      cap.aiInterpretation,
      cap.rawContent,
      cap.sourceLabel,
      cap.domain,
      cap.fileName,
      connectedThreadNames,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const matchedCaptureIdSet = new Set(matchedCaptures.map((c) => c.id));

  const matchedThreads = params.threads.filter((thread) => {
    if (thread.sessionId && params.transcriptSessionMatches?.has(thread.sessionId)) return true;
    if (thread.connectedCaptureIds.some((cid) => matchedCaptureIdSet.has(cid))) return true;

    const ws = getThreadWorkspaceState(params.userId, thread.id, {
      sessionId: thread.sessionId,
      stage: thread.stage,
      opportunityStatus: thread.opportunityStatus,
    });
    const connectedCapText = thread.connectedCaptureIds
      .map((cid) => captureById.get(cid))
      .filter(Boolean)
      .map((c) => `${c!.title} ${c!.userReason || ''} ${c!.rawContent || ''}`)
      .join(' ');

    const haystack = [
      thread.title,
      thread.purpose,
      thread.org,
      thread.category,
      ws.notes.map((n) => `${n.title} ${n.body}`).join(' '),
      ws.decisions.map((d) => `${d.title} ${d.rationale || ''}`).join(' '),
      ws.nextSteps.map((s) => s.label).join(' '),
      connectedCapText,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  return { matchedThreads, matchedCaptures };
}
