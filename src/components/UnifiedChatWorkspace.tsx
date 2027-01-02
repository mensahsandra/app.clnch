import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  type ClipboardEvent,
  type ChangeEvent,
  type MutableRefObject,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Plus,
  ArrowUp,
  AudioLines,
  Mic,
  MicOff,
  Sparkles,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  SlidersHorizontal,
  X,
  RotateCw,
  Copy,
  CheckCircle2,
  Volume2,
  VolumeX,
  Search,
  Briefcase,
  Users,
  BarChart3,
  PenTool,
  ChevronDown,
  Check,
  FileText,
  Globe,
  Image as ImageIcon,
  MessageSquareQuote,
  Lightbulb,
} from 'lucide-react';
import { supabase } from '../services/supabase';
import { analytics } from '../services/analytics';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useOpportunities } from '../context/OpportunitiesContext';
import { useMemory } from '../context/MemoryContext';
import { takePendingCapture } from '../services/pendingCapture';
import {
  assessFit,
  prepareAction,
  executeAgentInquiry,
  type AssessmentResult,
} from '../services/intelligenceService';
import {
  getConversationSession,
  getSessionAnswers,
  appendSessionMessage,
  createConversationSession,
  getSessionMetadata,
  saveSessionMetadata,
  updateSessionStage,
  updateSessionTitle,
  updateSessionStatus,
  deleteConversationSession,
  getPinnedSessionIds,
  togglePinSessionId,
  getLockedSessionIds,
  toggleLockSessionId,
  generateInquiryTitle,
  getRecentSessions,
} from '../services/sessionService';
import {
  getStoredCaptureMetaMap,
  saveStoredCaptureMeta,
  getBookmarkedCaptureIds,
  toggleBookmarkedCaptureId,
  type StoredCaptureMeta,
} from '../services/captureService';
import {
  buildUnifiedContextGraph,
  createThreadRecord,
  getCaptureReasonOverrides,
  linkCaptureToThread,
  saveCaptureReasonOverride,
  type CanonicalThread,
} from '../services/unifiedContextService';
import {
  classifyContentDomain,
  createStoredGoal,
  dismissGoalRecommendation,
  getActiveStoredGoals,
  GOALS_UPDATED_EVENT,
  GOAL_LINKS_UPDATED_EVENT,
  isGoalRecommendationDismissed,
  isItemExplicitlyUnlinked,
  linkItemToGoal,
  matchClassificationToGoal,
  resolveLinkedGoalForItem,
  unlinkItemFromGoal,
  type StoredGoal,
} from '../services/goalService';
import { GOALS_ARCHIVE_EVENT, GOALS_CUSTOMIZE_EVENT } from '../utils/goalArchive';
import ChatTopMenus, { type WorkspaceDrawerTab } from './ChatTopMenus';
import HumanApprovalModal from './HumanApprovalModal';
import RichMessageContent from './RichMessageContent';
import CaptureCard, { type CaptureCardTabId } from './CaptureCard';
import ArtifactsPanel from './ArtifactsPanel';
import LiveVoiceVisualizer, { type VoiceState } from './LiveVoiceVisualizer';
import IllustratedBackground from './IllustratedBackground';
import WorkingIndicator from './WorkingIndicator';
import PaperAirplaneIcon, { AssistantAvatar } from './PaperAirplaneIcon';
import ClnchAnimatedSignature, { detectClnchAcknowledgement } from './ClnchAnimatedSignature';
import ExecutionStepper from './ExecutionStepper';
import MessageSuggestionsControl from './MessageSuggestionsControl';
import ContextSplitView from './ContextSplitView';
import {
  buildContextFromAttachment,
  buildContextFromUrlOrSession,
  extractFirstExternalUrl,
  isScreenshotFilename,
  resolveContextPillIdentity,
  stripUrlForUserContext,
  type ActiveChatContext,
} from '../utils/activeContext';
import { buildSessionExecutionSteps } from '../data/executionStepperSamples';
import { getContextualActions, type ContextualAction } from '../utils/contextualActions';
import type { FallbackCapabilitiesHint } from '../utils/contextualSuggestions';
import {
  computeChecklistSummary,
  deriveDefaultChecklistItems,
  deriveRecommendedSteps,
  type NormalizedCaptureKind,
} from '../utils/captureChecklist';
import type {
  Artifact,
  CaptureChecklistItem,
  ClnchPreparedAction,
  ClnchTaskMode,
  ContentUnderstanding,
  ContextualSuggestedAction,
  ContextualSuggestionItem,
  ContextualSuggestionsRequest,
} from '../types/intelligence';
import type { ApplicationSession, Opportunity, InquiryStage } from '../types';

export interface UnifiedChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: Date;
  isStreaming?: boolean;
  isError?: boolean;
  attachments?: {
    name: string;
    type?: string;
    size?: number;
    previewUrl?: string;
    isPastedScreenshot?: boolean;
    textContent?: string;
  }[];
}

interface AttachmentItem {
  id: string;
  name: string;
  size: number;
  type: string;
  previewUrl: string;
  base64: string;
  isPastedScreenshot?: boolean;
  textContent?: string;
}

export interface UnifiedChatWorkspaceProps {
  sessionId?: string | null;
  mode: 'standalone' | 'split';
  initialSession?: ApplicationSession | null;
  sessions?: ApplicationSession[];
  isNewChat?: boolean;
  geminiConfigured?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onBackToAllChats?: (activeSessionId?: string | null) => void;
  onOpenStandalone?: (activeSessionId: string) => void;
  onNewChat?: () => void;
  onSelectSession?: (sessionId: string) => void;
  onSessionUpdated?: (sessionId: string, patch: Partial<ApplicationSession>) => void;
  onTitleCommitted?: (sessionId: string, newTitle: string) => void;
  onSessionResolved?: (session: ApplicationSession) => void;
  onSessionDeleted?: (sessionId: string) => void;
  onSessionArchived?: (sessionId: string) => void;
  draftMapRef?: MutableRefObject<Record<string, string>>;
}

const MIN_PANEL_WIDTH = 260;
const MAX_PANEL_WIDTH = 520;
const DEFAULT_PANEL_WIDTH = 320;

const OPPORTUNITY_CATEGORIES = new Set([
  'fellowship',
  'grant',
  'scholarship',
  'accelerator',
  'internship',
  'job',
  'conference',
]);

const TASK_MODE_OPTIONS: Array<{
  id: ClnchTaskMode;
  label: string;
  description: string;
  icon: typeof Sparkles;
}> = [
  {
    id: 'auto',
    label: 'Auto',
    description: 'Let CLNCH choose the best approach for your prompt',
    icon: Sparkles,
  },
  {
    id: 'research',
    label: 'Research',
    description: 'Explore, compare and synthesize from trusted sources',
    icon: Search,
  },
  {
    id: 'find_opportunities',
    label: 'Find opportunities',
    description: 'Discover relevant jobs, scholarships, grants and more',
    icon: Briefcase,
  },
  {
    id: 'find_people',
    label: 'Find people',
    description: 'Identify organizers, mentors, teams and contacts',
    icon: Users,
  },
  {
    id: 'analyze',
    label: 'Analyze',
    description: 'Break down, evaluate fit and extract key insights',
    icon: BarChart3,
  },
  {
    id: 'create',
    label: 'Create',
    description: 'Draft, plan or build with your capture context',
    icon: PenTool,
  },
];

function getTaskModeProgressLabel(mode: ClnchTaskMode, isUrl: boolean): string {
  switch (mode) {
    case 'research':
      return 'Researching verified sources…';
    case 'find_opportunities':
      return 'Searching relevant opportunities…';
    case 'find_people':
      return 'Finding relevant people & contacts…';
    case 'analyze':
      return 'Analyzing criteria & fit…';
    case 'create':
      return 'Drafting with your context…';
    default:
      return isUrl ? 'Reading webpage…' : 'Analyzing context…';
  }
}

function formatTime(date: Date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function isValidExternalPreviewUrl(link?: string | null): boolean {
  if (!link) return false;
  const trimmed = link.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(trimmed);
      if (parsed.origin === window.location.origin) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export default function UnifiedChatWorkspace({
  sessionId: targetIdProp,
  mode,
  initialSession = null,
  sessions: externalSessions,
  isNewChat: externalIsNewChat = false,
  geminiConfigured = false,
  onBackToAllChats,
  onNewChat,
  onSelectSession,
  onSessionUpdated,
  onTitleCommitted,
  onSessionResolved,
  onSessionDeleted,
  onSessionArchived,
  draftMapRef: externalDraftMapRef,
}: UnifiedChatWorkspaceProps) {
  const { user } = useAuth();
  const { profile, saveProfile } = useOnboarding();
  const { opportunities, updateOpportunity } = useOpportunities();
  const { memories, imports } = useMemory();

  const opportunitiesRef = useRef(opportunities);
  opportunitiesRef.current = opportunities;

  const [internalSessionId, setInternalSessionId] = useState<string | null>(targetIdProp || null);
  const [internalNewChat, setInternalNewChat] = useState<boolean>(externalIsNewChat);

  useEffect(() => {
    setInternalSessionId(targetIdProp || null);
  }, [targetIdProp]);

  useEffect(() => {
    setInternalNewChat(externalIsNewChat);
  }, [externalIsNewChat]);

  const isNewChatMode = internalNewChat || !internalSessionId;
  const targetId = isNewChatMode ? null : internalSessionId;

  const internalDraftMapRef = useRef<Record<string, string>>({});
  const draftMapRef = externalDraftMapRef ?? internalDraftMapRef;
  const activeDraftKeyRef = useRef<string | null>(null);

  const [localSessions, setLocalSessions] = useState<ApplicationSession[]>(externalSessions || []);
  useEffect(() => {
    if (externalSessions) {
      setLocalSessions(externalSessions);
    }
  }, [externalSessions]);

  useEffect(() => {
    if (externalSessions) return;
    let active = true;
    getRecentSessions(60).then((list) => {
      if (active) setLocalSessions(list);
    });
    return () => {
      active = false;
    };
  }, [externalSessions, targetId]);

  const [pinnedIds, setPinnedIds] = useState<string[]>(() => getPinnedSessionIds());
  const [lockedIds, setLockedIds] = useState<string[]>(() => getLockedSessionIds());
  const [currentProjectId, setCurrentProjectId] = useState<string | undefined>(undefined);
  const [projectRevision, setProjectRevision] = useState(0);
  const [shareCopied, setShareCopied] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [taskMode, setTaskMode] = useState<ClnchTaskMode>('auto');
  const [isTaskModeOpen, setIsTaskModeOpen] = useState(false);
  const taskModeControlRef = useRef<HTMLDivElement>(null);
  const [goalStateVersion, setGoalStateVersion] = useState(0);
  const [bookmarkedCaptureIds, setBookmarkedCaptureIds] = useState<Set<string>>(() =>
    getBookmarkedCaptureIds(user?.id)
  );

  const [activeSession, setActiveSession] = useState<ApplicationSession | null>(initialSession);
  const [resolvedSessionId, setResolvedSessionId] = useState<string | null>(
    initialSession?.id || targetId || null
  );
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [messages, setMessages] = useState<UnifiedChatMessage[]>([]);
  const [helperBanner, setHelperBanner] = useState<{ helper?: string; reason?: string; handoffs?: Array<{ id: string; to_helper: string; status: string }> } | null>(null);
  const [confirmCard, setConfirmCard] = useState<{ title?: string; summary?: string } | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(Boolean(targetId && !initialSession));
  const [sessionMissing, setSessionMissing] = useState(false);

  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [progressStatus, setProgressStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [chatTitle, setChatTitle] = useState(
    initialSession?.opportunity_title || 'Conversation'
  );
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);

  // Right Workspace Context Drawer & Card Tabs
  const [showDetail, setShowDetail] = useState(false);
  const [drawerTab, setDrawerTab] = useState<WorkspaceDrawerTab>('context');
  const [captureCardTab, setCaptureCardTab] = useState<CaptureCardTabId>('details');
  const [captureNoteVersion, setCaptureNoteVersion] = useState(0);
  const [checklistItems, setChecklistItems] = useState<CaptureChecklistItem[]>([]);
  const [recommendedSteps, setRecommendedSteps] = useState<string[]>([]);
  const [detailWidth, setDetailWidth] = useState(DEFAULT_PANEL_WIDTH);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartX = useRef(0);
  const dragStartWidth = useRef(0);

  // X-inspired Context Split-View (upper viewer + curved lower chat surface)
  const [activeContext, setActiveContext] = useState<ActiveChatContext | null>(null);
  const [isSplitOpen, setIsSplitOpen] = useState(false);
  const lastAutoContextKeyRef = useRef<string | null>(null);
  const openContextInSplit = useCallback((ctx: ActiveChatContext) => {
    setActiveContext(ctx);
    setIsSplitOpen(true);
  }, []);

  // Message actions & TTS
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  // Voice Input & Visualizer
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [audioLevels, setAudioLevels] = useState<number[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  // Attachments & Context Popover
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isContextOpen, setIsContextOpen] = useState(false);
  const [includeProfileContext, setIncludeProfileContext] = useState(true);
  const [includeMemoryContext, setIncludeMemoryContext] = useState(true);
  const contextControlRef = useRef<HTMLDivElement>(null);

  // Intelligence metadata
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [contentUnderstanding, setContentUnderstanding] = useState<ContentUnderstanding | null>(null);
  const [customSuggestedActions, setCustomSuggestedActions] = useState<ContextualSuggestedAction[] | null>(null);
  const [stage, setStage] = useState<InquiryStage>('inquiry');

  // Assessment & Human Decision Gate
  const [assessment, setAssessment] = useState<AssessmentResult | null>(null);
  const [assessing, setAssessing] = useState(false);
  const [preparedAction, setPreparedAction] = useState<ClnchPreparedAction | null>(null);
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);

  // Request cancellation & retry refs
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastFailedRequestRef = useRef<{ text: string; attachments: AttachmentItem[] } | null>(null);
  const loadedTargetRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Keep latest input in ref for saving drafts when targetId switches
  const inputValueRef = useRef(input);
  inputValueRef.current = input;

  // Sync bookmarks and goal state across workspace events
  useEffect(() => {
    setBookmarkedCaptureIds(getBookmarkedCaptureIds(user?.id));
    setGoalStateVersion((v) => v + 1);
  }, [user?.id]);

  useEffect(() => {
    const bumpGoals = () => setGoalStateVersion((v) => v + 1);
    window.addEventListener(GOALS_UPDATED_EVENT, bumpGoals);
    window.addEventListener(GOAL_LINKS_UPDATED_EVENT, bumpGoals);
    window.addEventListener(GOALS_ARCHIVE_EVENT, bumpGoals);
    window.addEventListener(GOALS_CUSTOMIZE_EVENT, bumpGoals);
    return () => {
      window.removeEventListener(GOALS_UPDATED_EVENT, bumpGoals);
      window.removeEventListener(GOAL_LINKS_UPDATED_EVENT, bumpGoals);
      window.removeEventListener(GOALS_ARCHIVE_EVENT, bumpGoals);
      window.removeEventListener(GOALS_CUSTOMIZE_EVENT, bumpGoals);
    };
  }, []);

  // Close context and task-mode popovers on outside clicks or Escape
  useEffect(() => {
    const handleOutsideClick = (e: globalThis.MouseEvent) => {
      const target = e.target as HTMLElement;
      if (contextControlRef.current && !contextControlRef.current.contains(target)) {
        setIsContextOpen(false);
      }
      if (taskModeControlRef.current && !taskModeControlRef.current.contains(target)) {
        setIsTaskModeOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsContextOpen(false);
        setIsTaskModeOpen(false);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleOutsideClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  // Cleanup audio/recognition on unmount
  const stopVoice = useCallback(() => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        /* ignore */
      }
      recognitionRef.current = null;
    }
    setVoiceState('idle');
    setAudioLevels([]);
  }, []);

  useEffect(() => {
    return () => {
      stopVoice();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopVoice]);

  // Preserve & restore draft when switching conversations
  useEffect(() => {
    const prevKey = activeDraftKeyRef.current;
    if (prevKey && prevKey !== targetId) {
      draftMapRef.current[prevKey] = inputValueRef.current;
    }
    if (targetId && prevKey !== targetId) {
      setInput(draftMapRef.current[targetId] || '');
      setAttachments([]);
      setAttachmentError(null);
      setVoiceError(null);
      setError(null);
      lastFailedRequestRef.current = null;
    }
    activeDraftKeyRef.current = targetId || null;
  }, [targetId, draftMapRef]);

  // Helper to resolve linked Opportunity from OpportunitiesContext list
  const resolveOpportunityForSession = useCallback(
    (sess: ApplicationSession, currentOpps: Opportunity[]): Opportunity => {
      let linked: Opportunity | undefined;
      if (sess.opportunity_id) {
        linked = currentOpps.find((o) => o.id === sess.opportunity_id);
      }
      if (!linked && sess.opportunity_title) {
        linked = currentOpps.find((o) => o.title === sess.opportunity_title);
      }
      if (linked) return linked;

      return {
        id: sess.opportunity_id || sess.id,
        title: sess.opportunity_title,
        org: sess.opportunity_org || 'Inquiry',
        category: 'fellowship',
        status: 'saved',
        urgency: 'Medium',
        daysLeft: 30,
        link: sess.opportunity_link,
        description: sess.inquiry_query || sess.opportunity_title,
      };
    },
    []
  );

  // Load session & messages strictly by targetId (NEVER re-runs on oppLoading or opportunities array updates!)
  useEffect(() => {
    let isMounted = true;

    async function loadConversation() {
      if (!targetId) {
        loadedTargetRef.current = null;
        setActiveSession(null);
        setResolvedSessionId(null);
        setOpportunity(null);
        setMessages([]);
        setChatTitle('New chat');
        setAssessment(null);
        setPreparedAction(null);
        setArtifacts([]);
        setContentUnderstanding(null);
        setCustomSuggestedActions(null);
        setCurrentProjectId(undefined);
        setCaptureCardTab('details');
        setChecklistItems([]);
        setRecommendedSteps([]);
        setSessionMissing(false);
        setIsInitialLoading(false);
        return;
      }

      const isSwitchingSession = loadedTargetRef.current !== targetId;
      if (isSwitchingSession) {
        setIsInitialLoading(true);
        setSessionMissing(false);
        setIsEditingTitle(false);
        setAssessment(null);
        setPreparedAction(null);
        setArtifacts([]);
        setContentUnderstanding(null);
        setCustomSuggestedActions(null);
        setCurrentProjectId(undefined);
        setCaptureCardTab('details');
        setChecklistItems([]);
        setRecommendedSteps([]);
      }

      try {
        // 1. Try loading from application_sessions by ID
        const session = await getConversationSession(targetId);
        if (!isMounted) return;

        if (session) {
          loadedTargetRef.current = session.id;
          setActiveSession(session);
          setResolvedSessionId(session.id);
          setChatTitle(session.opportunity_title);
          if (session.current_stage) {
            setStage(session.current_stage);
          }
          onSessionResolved?.(session);

          const resolvedOpp = resolveOpportunityForSession(session, opportunitiesRef.current);
          setOpportunity(resolvedOpp);

          // Restore saved session metadata
          const meta = getSessionMetadata(session.id);
          if (meta.assessment) {
            setAssessment(meta.assessment as AssessmentResult);
          }
          if (meta.artifacts && meta.artifacts.length > 0) {
            setArtifacts(meta.artifacts);
          }
          if (meta.contentUnderstanding) {
            setContentUnderstanding(meta.contentUnderstanding);
          }
          if (meta.suggestedActions && meta.suggestedActions.length > 0) {
            setCustomSuggestedActions(meta.suggestedActions);
          }
          if (meta.checklistItems && meta.checklistItems.length > 0) {
            setChecklistItems(meta.checklistItems);
          }
          if (meta.recommendedSteps && meta.recommendedSteps.length > 0) {
            setRecommendedSteps(meta.recommendedSteps);
          }
          if (meta.projectId) {
            setCurrentProjectId(meta.projectId);
          }
          if (meta.preparedActions && meta.preparedActions.length > 0) {
            const pending = meta.preparedActions.find((a) => a.status === 'pending_approval');
            if (pending) {
              setPreparedAction(pending);
            }
          }

          // Hydrate messages
          const answers = await getSessionAnswers(session.id);
          if (!isMounted) return;

          if (answers.length > 0) {
            const hydrated: UnifiedChatMessage[] = answers.map((ans, idx) => ({
              id: ans.id || `msg-${idx}`,
              role: (ans.role as 'user' | 'assistant') || 'assistant',
              content: ans.content || ans.refined_answer || ans.raw_answer || '',
              createdAt: ans.created_at ? new Date(ans.created_at) : new Date(),
            }));
            setMessages(hydrated);
            setIsInitialLoading(false);

            // Auto-trigger assistant reply only when opened immediately from single-message inquiry
            if (hydrated.length === 1 && hydrated[0].role === 'user') {
              setIsTyping(true);
              const userText = hydrated[0].content;
              const isUrl = Boolean(userText.match(/https?:\/\//i));
              setProgressStatus(isUrl ? 'Reading webpage…' : 'Understanding inquiry…');

              const pendingCapture = takePendingCapture(session.id);
              executeAgentInquiry(userText, session.id, {
                opportunityContext: resolvedOpp
                  ? {
                      id: resolvedOpp.id,
                      title: resolvedOpp.title,
                      org: resolvedOpp.org,
                      category: resolvedOpp.category,
                      link: resolvedOpp.link,
                      description: resolvedOpp.description,
                      deadline: resolvedOpp.deadline,
                      requirements: resolvedOpp.requirements,
                    }
                  : undefined,
                currentStage: session.current_stage,
                parameters: {
                  includeProfileContext,
                  includeMemoryContext,
                  captureWhy: pendingCapture?.why || resolvedOpp?.originalCaptureNote,
                  attachments: pendingCapture?.attachments,
                },
                onProgress: (statusText) => {
                  if (isMounted) setProgressStatus(statusText);
                },
                onAck: (message) => {
                  if (isMounted) setProgressStatus(message);
                },
                onToken: (token) => {
                  if (!isMounted) return;
                  setMessages((prev) => {
                    const last = prev[prev.length - 1];
                    if (last?.role === 'assistant' && last.isStreaming) {
                      return [...prev.slice(0, -1), { ...last, content: `${last.content}${token}` }];
                    }
                    return [...prev, { id: `stream-${Date.now()}`, role: 'assistant', content: token, createdAt: new Date(), isStreaming: true }];
                  });
                },
              })
                .then((res) => {
                  if (!isMounted) return;
                  const assistantMsg: UnifiedChatMessage = {
                    id: (Date.now() + 1).toString(),
                    role: 'assistant',
                    content: res.responseMessage,
                    createdAt: new Date(),
                  };
                  setMessages((prev) => {
                    const last = prev[prev.length - 1];
                    if (last?.role === 'assistant' && last.isStreaming) {
                      return [...prev.slice(0, -1), assistantMsg];
                    }
                    return [...prev, assistantMsg];
                  });
                  setHelperBanner({
                    helper: res.helper,
                    reason: res.helperReason,
                    handoffs: Array.isArray(res.pendingHandoffs) ? res.pendingHandoffs : [],
                  });
                  setConfirmCard(res.confirmCard || null);
                  appendSessionMessage(session.id, 'assistant', res.responseMessage);
                  onSessionUpdated?.(session.id, {
                    last_message_preview: res.responseMessage.slice(0, 120),
                    last_active_at: new Date().toISOString(),
                  });

                  const metaPatch: Record<string, unknown> = {};
                  if (res.conversationTitle) {
                    setChatTitle(res.conversationTitle);
                  }
                  if (res.contentUnderstanding) {
                    setContentUnderstanding(res.contentUnderstanding);
                    metaPatch.contentUnderstanding = res.contentUnderstanding;
                  }
                  if (res.artifacts && res.artifacts.length > 0) {
                    setArtifacts(res.artifacts);
                    metaPatch.artifacts = res.artifacts;
                  }
                  if (res.suggestedActions) {
                    setCustomSuggestedActions(res.suggestedActions);
                    metaPatch.suggestedActions = res.suggestedActions;
                  }
                  if (res.assessment) {
                    setAssessment(res.assessment);
                    metaPatch.assessment = res.assessment;
                  }
                  if (Object.keys(metaPatch).length > 0) {
                    saveSessionMetadata(session.id, metaPatch);
                  }
                  if (res.pendingApproval) {
                    setPreparedAction(res.pendingApproval);
                    setShowApprovalModal(true);
                  }
                  if (res.updatedOpportunity) {
                    setOpportunity((prev) =>
                      ({
                        ...prev,
                        ...res.updatedOpportunity,
                        id: prev?.id || session.id,
                        status: prev?.status || 'saved',
                        urgency: prev?.urgency || 'Medium',
                        daysLeft: prev?.daysLeft || 30,
                      }) as Opportunity
                    );
                  }
                })
                .catch((err) => {
                  if (!isMounted) return;
                  console.warn('[UnifiedChatWorkspace] executeAgentInquiry initial error:', err);
                  const fallbackReply = `I've started your inquiry session for: **"${userText}"**.\n\nI can help you analyze the contents, answer questions, or explore next steps. What would you like to explore?`;
                  const assistantMsg: UnifiedChatMessage = {
                    id: (Date.now() + 1).toString(),
                    role: 'assistant',
                    content: fallbackReply,
                    createdAt: new Date(),
                  };
                  setMessages((prev) => [...prev, assistantMsg]);
                  appendSessionMessage(session.id, 'assistant', fallbackReply);
                })
                .finally(() => {
                  if (isMounted) {
                    setIsTyping(false);
                    setProgressStatus(null);
                  }
                });
            }
            return;
          }

          // Initial greeting if session exists without messages yet
          const welcome = session.inquiry_query
            ? `I've started a dedicated CLNCH workspace for your inquiry: **"${session.inquiry_query}"**.\n\nAsk me anything about requirements, eligibility, deadlines, or how to prepare.`
            : `I've loaded **${session.opportunity_title}**. Ask me anything about the requirements, your fit, or how to approach next steps.`;

          const initialMsg: UnifiedChatMessage = {
            id: '1',
            role: 'assistant',
            content: welcome,
            createdAt: new Date(),
          };
          setMessages([initialMsg]);
          setIsInitialLoading(false);
          appendSessionMessage(session.id, 'assistant', welcome);
          return;
        }

        // 2. Fallback: treat targetId as opportunity ID if not found as session
        const foundOpp = opportunitiesRef.current.find((o) => o.id === targetId);
        if (foundOpp) {
          setOpportunity(foundOpp);
          setChatTitle(`${foundOpp.org} — ${foundOpp.title}`);
          setStage('understand');

          const newSession = await createConversationSession({
            title: `${foundOpp.org} — ${foundOpp.title}`,
            org: foundOpp.org,
            link: foundOpp.link,
            opportunityId: foundOpp.id,
            stage: 'understand',
          });
          if (!isMounted) return;
          loadedTargetRef.current = targetId;
          setActiveSession(newSession);
          setResolvedSessionId(newSession.id);
          onSessionResolved?.(newSession);

          const welcome = `I've loaded **${foundOpp.title}** from ${foundOpp.org}. Ask me anything about the requirements, your fit, or how to approach the application.`;
          const initialMsg: UnifiedChatMessage = {
            id: '1',
            role: 'assistant',
            content: welcome,
            createdAt: new Date(),
          };
          setMessages([initialMsg]);
          setIsInitialLoading(false);
          appendSessionMessage(newSession.id, 'assistant', welcome);
          return;
        }

        // 3. Last fallback when neither session nor opportunity matched
        if (mode === 'standalone') {
          setChatTitle('New Inquiry');
          setOpportunity({
            id: targetId,
            title: 'General Opportunity Inquiry',
            org: 'CLNCH Research',
            category: 'fellowship',
            status: 'saved',
            urgency: 'Medium',
            daysLeft: 30,
          });
          setMessages([]);
          setIsInitialLoading(false);
        } else {
          setSessionMissing(true);
          setIsInitialLoading(false);
        }
      } catch (err) {
        console.warn('[UnifiedChatWorkspace] Error loading conversation:', err);
        if (isMounted) setIsInitialLoading(false);
      }
    }

    loadConversation();

    return () => {
      isMounted = false;
    };
    // Intentionally omit `opportunities` and `oppLoading` so background refetches never reset chat state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);

  // Smoothly enrich virtual opportunity when OpportunitiesContext finishes initial load or updates
  useEffect(() => {
    if (!activeSession) return;
    const match =
      (activeSession.opportunity_id &&
        opportunities.find((o) => o.id === activeSession.opportunity_id)) ||
      (activeSession.opportunity_title &&
        opportunities.find((o) => o.title === activeSession.opportunity_title));
    if (match) {
      setOpportunity(match);
    }
  }, [opportunities, activeSession]);

  // Auto-scroll when messages arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isTyping]);

  // Close drawer on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDetail(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const newHeight = Math.min(ta.scrollHeight, 160);
    ta.style.height = `${newHeight}px`;
  }, [input]);

  // Right panel width drag handlers
  const handleDragMouseDown = useCallback(
    (e: ReactMouseEvent) => {
      e.preventDefault();
      setIsDragging(true);
      dragStartX.current = e.clientX;
      dragStartWidth.current = detailWidth;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [detailWidth]
  );

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const delta = dragStartX.current - e.clientX;
      const newWidth = Math.max(
        MIN_PANEL_WIDTH,
        Math.min(MAX_PANEL_WIDTH, dragStartWidth.current + delta)
      );
      setDetailWidth(newWidth);
    };
    const onUp = () => {
      setIsDragging(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    if (isDragging) {
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    }
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDragging]);

  const saveMessage = async (msg: UnifiedChatMessage) => {
    const sid = resolvedSessionId || activeSession?.id;
    if (!sid) return;
    await appendSessionMessage(sid, msg.role, msg.content);
    onSessionUpdated?.(sid, {
      last_message_preview: msg.content.slice(0, 120),
      last_active_at: new Date().toISOString(),
    });
  };

  // Show Assess Fit when contentUnderstanding marks it as an opportunity, or session links to a real opportunity
  const isOpportunityContext = useMemo(() => {
    if (contentUnderstanding?.isOpportunity) return true;
    if (assessment) return true;
    if (!opportunity) return false;
    const hasOppRecord = Boolean(
      activeSession?.opportunity_id ||
        (opportunity.requirements && opportunity.requirements.length > 0) ||
        opportunity.deadline ||
        opportunity.award_value
    );
    return hasOppRecord && OPPORTUNITY_CATEGORIES.has((opportunity.category || '').toLowerCase());
  }, [contentUnderstanding, assessment, opportunity, activeSession]);

  const previewUrl = useMemo(() => {
    const candidate = opportunity?.link || activeSession?.opportunity_link;
    return isValidExternalPreviewUrl(candidate) ? candidate! : undefined;
  }, [opportunity?.link, activeSession?.opportunity_link]);

  // Keep activeContext synchronized with the conversation's primary source without overriding dismissed view
  useEffect(() => {
    const derived = buildContextFromUrlOrSession({
      url: previewUrl,
      opportunity,
      contentUnderstanding,
      fallbackTitle: activeSession?.opportunity_title,
      fallbackOrg: activeSession?.opportunity_org,
    });
    if (!derived) return;
    const contextKey = `${resolvedSessionId || activeSession?.id || 'new'}::${derived.id}`;
    if (lastAutoContextKeyRef.current === contextKey) return;
    lastAutoContextKeyRef.current = contextKey;
    setActiveContext((prev) => {
      if (prev && prev.id === derived.id) return { ...prev, ...derived };
      return prev ?? derived;
    });
  }, [resolvedSessionId, activeSession?.id, previewUrl, opportunity, contentUnderstanding, activeSession?.opportunity_title, activeSession?.opportunity_org]);

  // Inline title rename commit
  const handleCommitTitle = async () => {
    setIsEditingTitle(false);
    const trimmed = chatTitle.trim();
    const sid = resolvedSessionId || activeSession?.id;
    if (!trimmed) {
      setChatTitle(activeSession?.opportunity_title || 'Conversation');
      return;
    }
    if (sid && trimmed !== activeSession?.opportunity_title) {
      await updateSessionTitle(sid, trimmed);
      setActiveSession((prev) => (prev ? { ...prev, opportunity_title: trimmed } : prev));
      onTitleCommitted?.(sid, trimmed);
    }
  };

  // Fit Assessment handler
  const handleAssess = async () => {
    if (assessing || !opportunity) return;
    setAssessing(true);
    analytics.trackResearchEvent('fit_assessment_started', {
      category: opportunity.category,
    });
    try {
      const result = await assessFit({
        title: opportunity.title,
        org: opportunity.org,
        category: opportunity.category,
        deadline: opportunity.deadline,
        deadline_text: (opportunity as unknown as { deadline_text?: string }).deadline_text,
        requirements: opportunity.requirements,
        description: opportunity.description,
        location: opportunity.location,
        link: opportunity.link,
        award_value: opportunity.award_value,
        eligibility_regions: opportunity.eligibility_regions,
        application_url: opportunity.application_url,
      });
      setAssessment(result.assessment);
      setStage('assess');
      analytics.trackResearchEvent('fit_assessment_completed', {
        fit_rating: result.assessment.fit_rating,
        category: opportunity.category,
      });
      analytics.capture('fit_assessment_completed', {
        opportunity_category: opportunity.category,
        has_deadline: Boolean(opportunity.deadline),
      });

      const sid = resolvedSessionId || activeSession?.id;
      if (sid) {
        saveSessionMetadata(sid, {
          assessment: result.assessment,
          stage: 'assess',
        });
        updateSessionStage(sid, 'assess');
      }

      const summaryMsg: UnifiedChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `🎯 **CLNCH Eligibility & Fit Assessment Completed**\n\n**Rating:** ${result.assessment.fit_rating.toUpperCase()}\n\n${result.assessment.summary}\n\n**Key Matches:**\n${result.assessment.matching_criteria.map((m) => `• ${m}`).join('\n')}\n\n**Missing / Growth Areas:**\n${result.assessment.missing_criteria.map((m) => `• ${m}`).join('\n')}\n\n**Recommendations:**\n${result.assessment.recommendations.map((r) => `• ${r}`).join('\n')}`,
        createdAt: new Date(),
      };
      setMessages((prev) => [...prev, summaryMsg]);
      await saveMessage(summaryMsg);
    } catch (err) {
      analytics.trackResearchEvent('fit_assessment_failed');
      analytics.trackError('fit_assessment', err);
      setError(err instanceof Error ? err.message : 'Assessment failed');
    } finally {
      setAssessing(false);
    }
  };

  // Human Approval Gate handlers
  const handlePrepareStatusChange = async (newStatus: Opportunity['status']) => {
    if (!opportunity) return;
    const sid = resolvedSessionId || activeSession?.id;
    try {
      const res = await prepareAction(
        {
          title: opportunity.title,
          org: opportunity.org,
          category: opportunity.category,
          deadline: opportunity.deadline,
          requirements: opportunity.requirements,
          description: opportunity.description,
          location: opportunity.location,
          link: opportunity.link,
        },
        'status_change',
        `Update opportunity status to ${newStatus}`,
        { newStatus }
      );
      setPreparedAction(res.preparedAction);
      setShowApprovalModal(true);
      setStage('prepare');
      analytics.trackResearchEvent('action_prepared', {
        action_type: res.preparedAction.actionType,
      });
      if (sid) {
        saveSessionMetadata(sid, {
          preparedActions: [res.preparedAction],
          stage: 'prepare',
        });
        updateSessionStage(sid, 'prepare');
      }
    } catch {
      const fallbackAction: ClnchPreparedAction = {
        id: `act_${Date.now()}`,
        actionType: 'status_change',
        title: `Update Status to ${newStatus}`,
        description: `Transition status of "${opportunity.title}" to ${newStatus}.`,
        consequence: `This updates your opportunity status in Supabase to ${newStatus}.`,
        targetPayload: { newStatus },
        status: 'pending_approval',
        createdAt: new Date().toISOString(),
      };
      setPreparedAction(fallbackAction);
      setShowApprovalModal(true);
      setStage('prepare');
      if (sid) {
        saveSessionMetadata(sid, {
          preparedActions: [fallbackAction],
          stage: 'prepare',
        });
        updateSessionStage(sid, 'prepare');
      }
    }
  };

  const handleApproveAction = async (action: ClnchPreparedAction) => {
    setIsExecutingAction(true);
    const sid = resolvedSessionId || activeSession?.id;
    try {
      if (action.actionType === 'status_change' && opportunity && opportunity.id && opportunity.id !== 'demo') {
        const newStatus =
          (action.targetPayload?.newStatus as Opportunity['status']) || 'in_progress';
        updateOpportunity(opportunity.id, { status: newStatus });
        setOpportunity((prev) => (prev ? { ...prev, status: newStatus } : null));
        await supabase.from('opportunities').update({ status: newStatus }).eq('id', opportunity.id);

        setStage('act');
        if (sid) {
          saveSessionMetadata(sid, { stage: 'act' });
          updateSessionStage(sid, 'act');
        }

        const confirmMsg: UnifiedChatMessage = {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: `✅ **Action Approved & Executed**: Status of "${opportunity.title}" updated to **${newStatus.toUpperCase()}**.`,
          createdAt: new Date(),
        };
        setMessages((prev) => [...prev, confirmMsg]);
        await saveMessage(confirmMsg);
      } else {
        setStage('act');
        if (sid) {
          saveSessionMetadata(sid, { stage: 'act' });
          updateSessionStage(sid, 'act');
        }
        const confirmMsg: UnifiedChatMessage = {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: `✅ **Action Approved**: "${action.title}" has been approved and saved to your workflow.`,
          createdAt: new Date(),
        };
        setMessages((prev) => [...prev, confirmMsg]);
        await saveMessage(confirmMsg);
      }
      analytics.trackResearchEvent('action_approved', { action_type: action.actionType });
      analytics.capture('prepared_action_approved', {
        action_type: action.actionType,
        new_status:
          action.actionType === 'status_change'
            ? action.targetPayload?.newStatus || 'in_progress'
            : undefined,
      });
      setShowApprovalModal(false);
      setPreparedAction(null);
    } catch (err) {
      analytics.trackError('approve_action', err);
      console.error('Failed to execute approved action:', err);
    } finally {
      setIsExecutingAction(false);
    }
  };

  const handleRejectAction = () => {
    analytics.trackResearchEvent('action_rejected', {
      action_type: preparedAction?.actionType,
    });
    setShowApprovalModal(false);
    setPreparedAction(null);
  };

  const contextualActions = useMemo(() => {
    if (customSuggestedActions && customSuggestedActions.length > 0) {
      return customSuggestedActions;
    }
    return getContextualActions(opportunity, stage, !!assessment, contentUnderstanding);
  }, [opportunity, stage, assessment, contentUnderstanding, customSuggestedActions]);

  // Screenshot, image, PDF & document validation + paste support
  const validateAndAddFile = (file: File, options?: { isPastedScreenshot?: boolean }) => {
    setAttachmentError(null);
    const nameLower = (file.name || '').toLowerCase();
    const isImage = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf' || nameLower.endsWith('.pdf');
    const isDoc =
      file.type.startsWith('text/') ||
      /\.(txt|md|doc|docx|rtf|csv)$/i.test(nameLower);

    if (!isImage && !isPdf && !isDoc) {
      setAttachmentError('Supported files: screenshots, images, PDFs, and documents.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setAttachmentError('File size exceeds the 10MB limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const shouldReadText = file.type.startsWith('text/') || /\.(txt|md|csv)$/i.test(nameLower);
      const pushAttachment = (textContent?: string) => {
        setAttachments((prev) => [
          ...prev,
          {
            id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            name: file.name || (isPdf ? 'document.pdf' : `screenshot-${Date.now()}.png`),
            size: file.size,
            type: file.type || (isPdf ? 'application/pdf' : 'image/png'),
            previewUrl: dataUrl,
            base64: dataUrl,
            isPastedScreenshot: Boolean(
              options?.isPastedScreenshot || (isImage && isScreenshotFilename(file.name))
            ),
            textContent,
          },
        ]);
      };

      if (shouldReadText) {
        const textReader = new FileReader();
        textReader.onload = () => pushAttachment(typeof textReader.result === 'string' ? textReader.result : undefined);
        textReader.onerror = () => pushAttachment(undefined);
        textReader.readAsText(file);
      } else {
        pushAttachment(undefined);
      }
    };
    reader.onerror = () => {
      setAttachmentError('Failed to read attached file.');
    };
    reader.readAsDataURL(file);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      Array.from<File>(files).forEach((file) => validateAndAddFile(file));
    }
    e.target.value = '';
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    let foundImage = false;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        foundImage = true;
        const file = item.getAsFile();
        if (file) validateAndAddFile(file, { isPastedScreenshot: true });
      }
    }
    if (foundImage) e.preventDefault();
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const handleStopInquiry = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsTyping(false);
    setProgressStatus(null);
  };

  // Send query to backend intelligence pipeline
  const executeDirectQuery = async (
    queryText: string,
    attachedFiles: AttachmentItem[] = [],
    options?: {
      taskModeOverride?: ClnchTaskMode;
      targetUrl?: string;
      suggestionId?: string;
    }
  ) => {
    const cleanText = queryText.trim();
    if ((!cleanText && attachedFiles.length === 0) || isTyping) return;

    const effectiveTaskMode = options?.taskModeOverride || taskMode;
    const textToSend =
      cleanText || (attachedFiles.length > 0 ? 'Analyze attached screenshot.' : '');
    const sid = resolvedSessionId || activeSession?.id || undefined;
    const isUrl = Boolean(textToSend.match(/https?:\/\/[^\s]+/i));

    setError(null);
    lastFailedRequestRef.current = { text: textToSend, attachments: attachedFiles };

    const userMsg: UnifiedChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: textToSend,
      createdAt: new Date(),
      attachments:
        attachedFiles.length > 0
          ? attachedFiles.map((a) => ({
              name: a.name,
              type: a.type,
              size: a.size,
              previewUrl: a.previewUrl,
              isPastedScreenshot: a.isPastedScreenshot,
              textContent: a.textContent,
            }))
          : undefined,
    };

    // Update active split-view context from shared attachment or URL (metadata-first, no invented screenshot copy)
    if (attachedFiles.length > 0) {
      openContextInSplit(buildContextFromAttachment(attachedFiles[0], cleanText));
    } else {
      const sharedUrl = extractFirstExternalUrl(cleanText);
      if (sharedUrl) {
        const userCtx = stripUrlForUserContext(cleanText, sharedUrl);
        const derived = buildContextFromUrlOrSession({
          url: sharedUrl,
          userProvidedContext: userCtx,
        });
        if (derived) openContextInSplit(derived);
      }
    }

    const historySnapshot = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, userMsg]);
    setIsTyping(true);

    if (attachedFiles.length > 0) {
      setProgressStatus(
        attachedFiles.length === 1 ? 'Reading your attachment…' : 'Reading your attachments…'
      );
    } else {
      setProgressStatus(getTaskModeProgressLabel(effectiveTaskMode, isUrl));
    }

    await saveMessage(userMsg);
    analytics.capture('chat_message_sent', { contains_url: isUrl });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const startedAt = Date.now();
    analytics.trackResearchEvent('agent_inquiry_started', {
      has_url: isUrl,
      stage,
      has_opportunity_context: Boolean(opportunity),
      suggestion_id: options?.suggestionId,
    });

    try {
      const contextParams: Record<string, unknown> = {
        includeProfileContext,
        includeMemoryContext,
        taskMode: effectiveTaskMode,
        deepThink: effectiveTaskMode === 'research' || effectiveTaskMode === 'analyze',
      };
      if (options?.targetUrl) {
        contextParams.targetUrl = options.targetUrl;
      }
      if (options?.suggestionId) {
        contextParams.suggestionId = options.suggestionId;
      }
      if (attachedFiles.length > 0) {
        contextParams.attachments = attachedFiles.map((a) => ({
          name: a.name,
          type: a.type,
          size: a.size,
          dataUrl: a.base64,
        }));
      }

      const res = await executeAgentInquiry(textToSend, sid, {
        opportunityContext: opportunity
          ? {
              id: opportunity.id,
              title: opportunity.title,
              org: opportunity.org,
              category: opportunity.category,
              deadline: opportunity.deadline,
              requirements: opportunity.requirements,
              description: opportunity.description,
              link: opportunity.link,
              sourceUrl: opportunity.link,
              award_value: opportunity.award_value,
              location: opportunity.location,
            }
          : activeSession
          ? {
              id: activeSession.opportunity_id,
              title: activeSession.opportunity_title,
              sourceUrl: activeSession.opportunity_link,
            }
          : undefined,
        conversationHistory: historySnapshot,
        currentStage: stage,
        taskMode: effectiveTaskMode,
        parameters: {
          ...contextParams,
          captureWhy: opportunity?.originalCaptureNote || opportunity?.userNotes,
        },
        signal: controller.signal,
        onProgress: (statusText) => setProgressStatus(statusText),
        onAck: (message) => setProgressStatus(message),
        onToken: (token) => {
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last?.role === 'assistant' && last.isStreaming) {
              return [...prev.slice(0, -1), { ...last, content: `${last.content}${token}` }];
            }
            return [...prev, { id: `stream-${Date.now()}`, role: 'assistant', content: token, createdAt: new Date(), isStreaming: true }];
          });
        },
      });

      lastFailedRequestRef.current = null;

      analytics.trackResearchEvent('agent_inquiry_completed', {
        has_url: isUrl,
        latency_ms: Date.now() - startedAt,
        understanding_category: res.contentUnderstanding?.category,
        is_opportunity: res.contentUnderstanding?.isOpportunity,
        artifacts_count: res.artifacts?.length ?? 0,
        requires_approval: Boolean(res.pendingApproval),
      });

      const assistantMsg: UnifiedChatMessage = {
        id: `asst-${Date.now() + 1}`,
        role: 'assistant',
        content: res.responseMessage,
        createdAt: new Date(),
      };
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last?.role === 'assistant' && last.isStreaming) {
          return [...prev.slice(0, -1), assistantMsg];
        }
        return [...prev, assistantMsg];
      });
      setHelperBanner({
        helper: res.helper,
        reason: res.helperReason,
        handoffs: Array.isArray(res.pendingHandoffs) ? res.pendingHandoffs : [],
      });
      setConfirmCard(res.confirmCard || null);
      await saveMessage(assistantMsg);

      const metaPatch: Record<string, unknown> = {};
      if (res.conversationTitle) {
        setChatTitle(res.conversationTitle);
      }
      if (res.contentUnderstanding) {
        setContentUnderstanding(res.contentUnderstanding);
        metaPatch.contentUnderstanding = res.contentUnderstanding;
      }
      if (res.artifacts && res.artifacts.length > 0) {
        setArtifacts((prev) => {
          const map = new Map(prev.map((a) => [a.id, a]));
          res.artifacts?.forEach((a) => map.set(a.id, a));
          const merged = Array.from(map.values());
          metaPatch.artifacts = merged;
          return merged;
        });
      }
      if (res.suggestedActions) {
        setCustomSuggestedActions(res.suggestedActions);
        metaPatch.suggestedActions = res.suggestedActions;
      }
      if (res.assessment) {
        setAssessment(res.assessment);
        metaPatch.assessment = res.assessment;
      }
      if (sid && Object.keys(metaPatch).length > 0) {
        saveSessionMetadata(sid, metaPatch);
      }
      if (res.pendingApproval) {
        setPreparedAction(res.pendingApproval);
        setShowApprovalModal(true);
      }
      if (res.updatedOpportunity) {
        setOpportunity((prev) =>
          ({
            ...prev,
            ...res.updatedOpportunity,
            id: prev?.id || sid || 'opp',
            status: prev?.status || 'saved',
            urgency: prev?.urgency || 'Medium',
            daysLeft: prev?.daysLeft || 30,
          }) as Opportunity
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        const cancelMsg: UnifiedChatMessage = {
          id: `err-${Date.now() + 1}`,
          role: 'assistant',
          content: 'Inquiry stopped by user.',
          createdAt: new Date(),
          isError: true,
        };
        setMessages((prev) => [...prev, cancelMsg]);
      } else {
        const errorMsg = err instanceof Error ? err.message : 'Failed to get response';
        analytics.trackResearchEvent('agent_inquiry_failed', {
          has_url: isUrl,
          latency_ms: Date.now() - startedAt,
        });
        analytics.trackError('agent_inquiry', err);
        setError(errorMsg);
        const assistantMsg: UnifiedChatMessage = {
          id: `err-${Date.now() + 1}`,
          role: 'assistant',
          content: errorMsg,
          createdAt: new Date(),
          isError: true,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        await saveMessage(assistantMsg);
      }
    } finally {
      setIsTyping(false);
      setProgressStatus(null);
      abortControllerRef.current = null;
    }
  };

  const handleRetryLastFailed = () => {
    if (!lastFailedRequestRef.current) return;
    const { text, attachments: atts } = lastFailedRequestRef.current;
    void executeDirectQuery(text, atts);
  };

  const handleContextualAction = async (action: ContextualAction) => {
    if (isTyping || loadingActionId) return;

    if (action.type === 'assess') {
      await handleAssess();
      return;
    }
    if (action.type === 'open_url') {
      if (action.targetUrl) {
        window.open(action.targetUrl, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    if (action.type === 'prepare') {
      setLoadingActionId(action.id);
      try {
        await handlePrepareStatusChange('in_progress');
      } finally {
        setLoadingActionId(null);
      }
      return;
    }
    if (action.type === 'ask_query' && action.query) {
      setLoadingActionId(action.id);
      try {
        await executeDirectQuery(action.query);
      } finally {
        setLoadingActionId(null);
      }
    }
  };

  const handleSelectContextualSuggestion = (suggestion: ContextualSuggestionItem) => {
    if (isTyping || isExecutingAction) return;
    void executeDirectQuery(suggestion.instruction, [], {
      taskModeOverride: suggestion.taskMode,
      targetUrl: suggestion.targetUrl,
      suggestionId: suggestion.id,
    });
  };

  const suggestionsCapabilitiesHint = useMemo<FallbackCapabilitiesHint>(
    () => ({
      geminiConfigured,
      includeProfileContext,
      hasProfileContext: Boolean(
        profile?.full_name ||
          profile?.preferred_name ||
          profile?.background ||
          profile?.role_type ||
          profile?.goals ||
          (profile?.opportunity_types && profile.opportunity_types.length > 0)
      ),
    }),
    [geminiConfigured, includeProfileContext, profile]
  );

  // Projects (Threads) available for "Move to project"
  const projects = useMemo(() => {
    const graph = buildUnifiedContextGraph({
      userId: user?.id,
      opportunities,
      sessions: localSessions,
      imports,
    });
    return graph.threads;
  }, [user?.id, opportunities, localSessions, imports, projectRevision]);

  const activeSid = resolvedSessionId || activeSession?.id || null;

  const handleTriggerNewChat = () => {
    setInternalNewChat(true);
    setInternalSessionId(null);
    loadedTargetRef.current = null;
    setActiveSession(null);
    setResolvedSessionId(null);
    setOpportunity(null);
    setMessages([]);
    setChatTitle('New chat');
    setError(null);
    setAttachments([]);
    setShowDetail(false);
    setAssessment(null);
    setPreparedAction(null);
    setArtifacts([]);
    setContentUnderstanding(null);
    setCustomSuggestedActions(null);
    setCaptureCardTab('details');
    setChecklistItems([]);
    setRecommendedSteps([]);
    onNewChat?.();
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSelectFromHistory = (sid: string) => {
    setInternalNewChat(false);
    setInternalSessionId(sid);
    onSelectSession?.(sid);
  };

  const handleTogglePin = () => {
    if (!activeSid) return;
    togglePinSessionId(activeSid);
    setPinnedIds(getPinnedSessionIds());
  };

  const handleToggleLock = () => {
    if (!activeSid) return;
    toggleLockSessionId(activeSid);
    setLockedIds(getLockedSessionIds());
  };

  const handleShareChat = () => {
    if (!activeSid) return;
    const shareUrl = `${window.location.origin}/chat/${activeSid}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  };

  const handleCloseChat = async () => {
    if (!activeSid) return;
    await updateSessionStatus(activeSid, 'archived');
    setLocalSessions((prev) =>
      prev.map((s) => (s.id === activeSid ? { ...s, status: 'archived' } : s))
    );
    onSessionArchived?.(activeSid);
    const nextActive = localSessions.find((s) => s.id !== activeSid && s.status !== 'archived');
    if (nextActive) {
      handleSelectFromHistory(nextActive.id);
    } else {
      handleTriggerNewChat();
    }
  };

  const handleConfirmDeleteChat = async () => {
    if (!activeSid) return;
    const targetToDelete = activeSid;
    const ok = await deleteConversationSession(targetToDelete);
    setShowDeleteModal(false);
    if (ok) {
      const remaining = localSessions.filter((s) => s.id !== targetToDelete);
      setLocalSessions(remaining);
      setPinnedIds(getPinnedSessionIds());
      setLockedIds(getLockedSessionIds());
      onSessionDeleted?.(targetToDelete);
      const nextActive = remaining.find((s) => s.status !== 'archived');
      if (nextActive) {
        handleSelectFromHistory(nextActive.id);
      } else {
        handleTriggerNewChat();
      }
    }
  };

  const handleMoveToProject = (project: CanonicalThread) => {
    if (!activeSid) return;
    linkCaptureToThread(user?.id, `sess-${activeSid}`, project.id, {
      linkedBy: 'user',
      linkReason: `Moved chat "${chatTitle}" to project "${project.title}"`,
    });
    saveSessionMetadata(activeSid, {
      projectId: project.id,
      projectTitle: project.title,
    });
    setCurrentProjectId(project.id);
    setProjectRevision((v) => v + 1);
  };

  const handleCreateProjectAndMove = (projectTitle: string) => {
    if (!activeSid) return;
    const created = createThreadRecord(user?.id, {
      title: projectTitle,
      initialCaptureId: `sess-${activeSid}`,
    });
    saveSessionMetadata(activeSid, {
      projectId: created.id,
      projectTitle: created.title,
    });
    setCurrentProjectId(created.id);
    setProjectRevision((v) => v + 1);
  };

  const handleSend = async () => {
    const text = input.trim();
    const attachedToSend = [...attachments];
    if ((!text && attachedToSend.length === 0) || isTyping) return;

    const textToSend =
      text || (attachedToSend.length > 0 ? 'Analyze attached screenshot.' : '');

    setInput('');
    setAttachments([]);
    if (targetId) {
      draftMapRef.current[targetId] = '';
    } else {
      draftMapRef.current['new'] = '';
    }

    // If starting from "New chat", create session & immediately show user message + stream response seamlessly
    if (isNewChatMode || !activeSid) {
      setError(null);
      setIsTyping(true);
      const isUrl = Boolean(textToSend.match(/https?:\/\/[^\s]+/i));
      setProgressStatus(
        attachedToSend.length > 0
          ? attachedToSend.length === 1
            ? 'Reading your attachment…'
            : 'Reading your attachments…'
          : getTaskModeProgressLabel(taskMode, isUrl)
      );

      const optimisticUserMsg: UnifiedChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: textToSend,
        createdAt: new Date(),
        attachments:
          attachedToSend.length > 0
            ? attachedToSend.map((a) => ({
                name: a.name,
                type: a.type,
                size: a.size,
                previewUrl: a.previewUrl,
                isPastedScreenshot: a.isPastedScreenshot,
                textContent: a.textContent,
              }))
            : undefined,
      };
      setMessages([optimisticUserMsg]);

      if (attachedToSend.length > 0) {
        openContextInSplit(buildContextFromAttachment(attachedToSend[0], text));
      } else {
        const sharedUrl = extractFirstExternalUrl(text);
        if (sharedUrl) {
          const derived = buildContextFromUrlOrSession({
            url: sharedUrl,
            userProvidedContext: stripUrlForUserContext(text, sharedUrl),
          });
          if (derived) openContextInSplit(derived);
        }
      }

      try {
        const generatedTitle = generateInquiryTitle(textToSend);
        const newSess = await createConversationSession({
          title: generatedTitle,
          initialMessage: textToSend,
        });
        await appendSessionMessage(newSess.id, 'user', textToSend);
        analytics.capture('chat_message_sent', {
          contains_url: Boolean(textToSend.match(/https?:\/\/[^\s]+/i)),
        });

        loadedTargetRef.current = newSess.id;
        setInternalNewChat(false);
        setInternalSessionId(newSess.id);
        setActiveSession(newSess);
        setResolvedSessionId(newSess.id);
        setChatTitle(newSess.opportunity_title);
        setLocalSessions((prev) => [newSess, ...prev.filter((s) => s.id !== newSess.id)]);
        onSessionResolved?.(newSess);
        onSelectSession?.(newSess.id);

        const controller = new AbortController();
        abortControllerRef.current = controller;

        const contextParams: Record<string, unknown> = {
          includeProfileContext,
          includeMemoryContext,
          taskMode,
          deepThink: taskMode === 'research' || taskMode === 'analyze',
        };
        if (attachedToSend.length > 0) {
          contextParams.attachments = attachedToSend.map((a) => ({
            name: a.name,
            type: a.type,
            size: a.size,
            dataUrl: a.base64,
          }));
        }

        const res = await executeAgentInquiry(textToSend, newSess.id, {
          currentStage: 'inquiry',
          taskMode,
          parameters: contextParams,
          signal: controller.signal,
          onProgress: (statusText) => setProgressStatus(statusText),
          onAck: (message) => setProgressStatus(message),
          onToken: (token) => {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && last.isStreaming) {
                return [...prev.slice(0, -1), { ...last, content: `${last.content}${token}` }];
              }
              return [...prev, { id: `stream-${Date.now()}`, role: 'assistant', content: token, createdAt: new Date(), isStreaming: true }];
            });
          },
        });

        const assistantMsg: UnifiedChatMessage = {
          id: `asst-${Date.now() + 1}`,
          role: 'assistant',
          content: res.responseMessage,
          createdAt: new Date(),
        };
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role === 'assistant' && last.isStreaming) {
            return [...prev.slice(0, -1), assistantMsg];
          }
          return [...prev, assistantMsg];
        });
        setHelperBanner({
          helper: res.helper,
          reason: res.helperReason,
          handoffs: Array.isArray(res.pendingHandoffs) ? res.pendingHandoffs : [],
        });
        setConfirmCard(res.confirmCard || null);
        await appendSessionMessage(newSess.id, 'assistant', res.responseMessage);
        onSessionUpdated?.(newSess.id, {
          last_message_preview: res.responseMessage.slice(0, 120),
          last_active_at: new Date().toISOString(),
        });

        if (res.conversationTitle) {
          setChatTitle(res.conversationTitle);
        }
        const metaPatch: Record<string, unknown> = {};
        if (res.contentUnderstanding) {
          setContentUnderstanding(res.contentUnderstanding);
          metaPatch.contentUnderstanding = res.contentUnderstanding;
        }
        if (res.artifacts && res.artifacts.length > 0) {
          setArtifacts(res.artifacts);
          metaPatch.artifacts = res.artifacts;
        }
        if (res.suggestedActions) {
          setCustomSuggestedActions(res.suggestedActions);
          metaPatch.suggestedActions = res.suggestedActions;
        }
        if (res.assessment) {
          setAssessment(res.assessment);
          metaPatch.assessment = res.assessment;
        }
        if (Object.keys(metaPatch).length > 0) {
          saveSessionMetadata(newSess.id, metaPatch);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          const errorMsg = err instanceof Error ? err.message : 'Failed to get response';
          setError(errorMsg);
        }
      } finally {
        setIsTyping(false);
        setProgressStatus(null);
        abortControllerRef.current = null;
      }
      return;
    }

    await executeDirectQuery(text, attachedToSend);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleCopy = (msgId: string, content: string) => {
    navigator.clipboard.writeText(content);
    setCopiedId(msgId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleMic = async () => {
    if (voiceState === 'listening') {
      stopVoice();
      return;
    }

    setVoiceError(null);
    const SR =
      (
        window as typeof window & {
          SpeechRecognition?: typeof globalThis.SpeechRecognition;
          webkitSpeechRecognition?: typeof globalThis.SpeechRecognition;
        }
      ).SpeechRecognition ??
      (window as typeof window & { webkitSpeechRecognition?: typeof globalThis.SpeechRecognition })
        .webkitSpeechRecognition;

    if (!SR) {
      setVoiceError(
        'Speech recognition is not supported in this browser. Please use Chrome, Edge, or Safari.'
      );
      setVoiceState('error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        analyserRef.current = analyser;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const updateLevels = () => {
          if (!analyserRef.current) return;
          analyserRef.current.getByteFrequencyData(dataArray);
          const bins = [
            (dataArray[1] || 0) / 255,
            (dataArray[3] || 0) / 255,
            (dataArray[7] || 0) / 255,
            (dataArray[12] || 0) / 255,
            (dataArray[18] || 0) / 255,
          ];
          setAudioLevels(bins);
          rafIdRef.current = requestAnimationFrame(updateLevels);
        };
        rafIdRef.current = requestAnimationFrame(updateLevels);
      }

      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (e: SpeechRecognitionEvent) => {
        const transcript = Array.from(e.results)
          .map((r) => r[0].transcript)
          .join(' ');
        if (transcript.trim()) {
          setInput(transcript);
        }
      };

      rec.onerror = (e: { error?: string }) => {
        if (e.error === 'not-allowed') {
          setVoiceError(
            'Microphone permission was denied. Please allow microphone access in your browser settings to speak with CLNCH.'
          );
          setVoiceState('error');
        } else if (e.error !== 'no-speech') {
          setVoiceError(`Voice input: ${e.error}`);
        }
        stopVoice();
      };

      rec.onend = () => {
        stopVoice();
      };

      rec.start();
      recognitionRef.current = rec;
      setVoiceState('listening');
    } catch (err: unknown) {
      const errorName = (err as { name?: string }).name;
      if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
        setVoiceError(
          'Microphone access was denied in your browser settings. Please allow microphone access to speak with CLNCH.'
        );
      } else {
        setVoiceError('Unable to access your microphone. Please check your audio input settings.');
      }
      setVoiceState('error');
      stopVoice();
    }
  };

  const toggleSpeakMessage = useCallback(
    (msgId: string, content: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

      if (speakingMessageId === msgId) {
        window.speechSynthesis.cancel();
        setSpeakingMessageId(null);
        return;
      }

      window.speechSynthesis.cancel();
      const cleanText = content
        .replace(/[*#`_~[\]]/g, '')
        .replace(/https?:\/\/\S+/g, 'link')
        .trim();

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      utterance.onend = () => setSpeakingMessageId(null);
      utterance.onerror = () => setSpeakingMessageId(null);

      window.speechSynthesis.speak(utterance);
      setSpeakingMessageId(msgId);
    },
    [speakingMessageId]
  );

  const appendRefinement = (action: string) => {
    setInput(`[${action}]: `);
    inputRef.current?.focus();
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const activeContextCount =
    (includeProfileContext ? 1 : 0) + (includeMemoryContext ? memories.length : 0);

  const captureMeta = useMemo<StoredCaptureMeta | null>(() => {
    void captureNoteVersion;
    const map = getStoredCaptureMetaMap(user?.id);
    const baseMeta =
      (activeSid && map[`sess-${activeSid}`]) ||
      (activeSid && map[activeSid]) ||
      (opportunity?.id && map[`opp-${opportunity.id}`]) ||
      (activeSession?.opportunity_id && map[`opp-${activeSession.opportunity_id}`]) ||
      null;

    const overrides = getCaptureReasonOverrides(user?.id);
    const candidateKeys = [
      baseMeta?.id,
      activeSid ? `sess-${activeSid}` : undefined,
      opportunity?.id ? `opp-${opportunity.id}` : undefined,
      activeSession?.opportunity_id ? `opp-${activeSession.opportunity_id}` : undefined,
    ].filter((k): k is string => Boolean(k));

    let overrideReason: string | undefined;
    for (const k of candidateKeys) {
      if (Object.prototype.hasOwnProperty.call(overrides, k)) {
        overrideReason = overrides[k];
        break;
      }
    }

    if (!baseMeta && overrideReason === undefined) return null;
    if (baseMeta) {
      return overrideReason !== undefined ? { ...baseMeta, reason: overrideReason } : baseMeta;
    }

    return {
      id: candidateKeys[0] || `sess-${activeSid || 'chat'}`,
      sessionId: activeSid || undefined,
      opportunityId: opportunity?.id || activeSession?.opportunity_id || undefined,
      captureType: 'link',
      title: opportunity?.title || activeSession?.opportunity_title,
      reason: overrideReason,
      sourceUrl: previewUrl || opportunity?.link || undefined,
      createdAt: activeSession?.created_at || new Date().toISOString(),
    };
  }, [
    user?.id,
    activeSid,
    activeSession?.opportunity_id,
    activeSession?.opportunity_title,
    activeSession?.created_at,
    opportunity?.id,
    opportunity?.title,
    opportunity?.link,
    previewUrl,
    captureNoteVersion,
  ]);

  const captureBookmarkKey =
    captureMeta?.id ||
    (activeSid ? `sess-${activeSid}` : opportunity?.id ? `opp-${opportunity.id}` : '');
  const isCaptureBookmarked = Boolean(
    captureBookmarkKey && bookmarkedCaptureIds.has(captureBookmarkKey)
  );
  const handleToggleCaptureBookmark = () => {
    if (!captureBookmarkKey) return;
    setBookmarkedCaptureIds(toggleBookmarkedCaptureId(user?.id, captureBookmarkKey));
  };
  const handleUpdateCaptureNote = (nextNote: string) => {
    const key =
      captureMeta?.id ||
      (activeSid ? `sess-${activeSid}` : opportunity?.id ? `opp-${opportunity.id}` : '');
    if (!key) return;
    saveCaptureReasonOverride(user?.id, key, nextNote);
    if (captureMeta) {
      saveStoredCaptureMeta(user?.id, {
        ...captureMeta,
        reason: nextNote || undefined,
      });
    }
    setCaptureNoteVersion((v) => v + 1);
  };

  const shouldRenderCaptureCard = Boolean(
    previewUrl ||
      captureMeta ||
      contentUnderstanding ||
      (opportunity && activeSession?.opportunity_id)
  );

  // Active Goals & Smart Goal Recommendation State
  const activeGoals = useMemo(() => {
    void goalStateVersion;
    return getActiveStoredGoals(user?.id, profile);
  }, [user?.id, profile, goalStateVersion]);

  const linkedOppId = useMemo(() => {
    if (activeSession?.opportunity_id) return activeSession.opportunity_id;
    if (opportunity?.id && opportunity.id !== activeSid && !opportunity.id.startsWith('sess_')) {
      return opportunity.id;
    }
    return undefined;
  }, [activeSession?.opportunity_id, opportunity?.id, activeSid]);

  const chatClassification = useMemo(() => {
    const firstUserText = messages.find((m) => m.role === 'user')?.content;
    return classifyContentDomain({
      title:
        contentUnderstanding?.title ||
        opportunity?.title ||
        activeSession?.opportunity_title ||
        captureMeta?.title,
      org:
        contentUnderstanding?.organization ||
        opportunity?.org ||
        activeSession?.opportunity_org ||
        captureMeta?.sourceLabel,
      category: contentUnderstanding?.category || opportunity?.category,
      description:
        opportunity?.description ||
        contentUnderstanding?.summary ||
        captureMeta?.summary ||
        firstUserText,
      url: previewUrl || contentUnderstanding?.sourceUrl || captureMeta?.sourceUrl,
      whyNote: captureMeta?.reason,
      requirements: opportunity?.requirements,
      awardValue: opportunity?.award_value,
    });
  }, [
    contentUnderstanding,
    opportunity,
    activeSession?.opportunity_title,
    activeSession?.opportunity_org,
    captureMeta,
    previewUrl,
    messages,
  ]);

  const explicitLinkedGoal = useMemo(() => {
    void goalStateVersion;
    if (isNewChatMode || !activeSid) return null;
    return resolveLinkedGoalForItem(user?.id, activeGoals, {
      opportunityId: linkedOppId,
      sessionId: activeSid,
    });
  }, [user?.id, activeGoals, linkedOppId, activeSid, isNewChatMode, goalStateVersion]);

  const itemExplicitlyUnlinked = useMemo(() => {
    void goalStateVersion;
    if (!activeSid) return false;
    if (isItemExplicitlyUnlinked(user?.id, 'session', activeSid)) return true;
    if (linkedOppId && isItemExplicitlyUnlinked(user?.id, 'opportunity', linkedOppId)) return true;
    return false;
  }, [user?.id, activeSid, linkedOppId, goalStateVersion]);

  const linkedGoal = useMemo(() => {
    if (explicitLinkedGoal) return explicitLinkedGoal;
    if (isNewChatMode || !activeSid || itemExplicitlyUnlinked) return null;
    // Only auto-associate if classified domain strictly matches an existing active goal
    return matchClassificationToGoal(activeGoals, chatClassification);
  }, [explicitLinkedGoal, isNewChatMode, activeSid, itemExplicitlyUnlinked, activeGoals, chatClassification]);

  const recItemKey = activeSid ? `sess-${activeSid}` : linkedOppId ? `opp-${linkedOppId}` : '';

  const suggestedNewGoal = useMemo(() => {
    void goalStateVersion;
    if (isNewChatMode || !activeSid || linkedGoal) return null;
    if (chatClassification.domain === 'other' || chatClassification.confidence === 'low') {
      return null;
    }
    const alreadyHasDomainGoal = activeGoals.some((g) => g.domain === chatClassification.domain);
    if (alreadyHasDomainGoal) return null;
    if (recItemKey && isGoalRecommendationDismissed(user?.id, recItemKey, chatClassification.domain)) {
      return null;
    }
    return {
      title: chatClassification.suggestedGoalTitle,
      subtitle: chatClassification.suggestedGoalSubtitle,
      domain: chatClassification.domain,
      label: chatClassification.label,
      reasons: chatClassification.reasons,
      iconKind: chatClassification.suggestedIcon,
      tone: chatClassification.suggestedTone,
    };
  }, [
    goalStateVersion,
    isNewChatMode,
    activeSid,
    linkedGoal,
    chatClassification,
    activeGoals,
    recItemKey,
    user?.id,
  ]);

  const handleLinkSessionToGoal = (
    goal: StoredGoal,
    source: 'user' | 'suggestion_accepted' = 'user'
  ) => {
    if (!activeSid) return;
    linkItemToGoal(user?.id, {
      goalId: goal.id,
      itemType: 'session',
      itemId: activeSid,
      title: chatTitle,
      linkedBy: source,
    });
    if (linkedOppId) {
      linkItemToGoal(user?.id, {
        goalId: goal.id,
        itemType: 'opportunity',
        itemId: linkedOppId,
        title: opportunity?.title || chatTitle,
        linkedBy: source,
      });
    }
    setGoalStateVersion((v) => v + 1);
  };

  const handleUnlinkSessionFromGoal = () => {
    if (!activeSid) return;
    unlinkItemFromGoal(user?.id, 'session', activeSid, linkedGoal?.id);
    if (linkedOppId) {
      unlinkItemFromGoal(user?.id, 'opportunity', linkedOppId, linkedGoal?.id);
    }
    setGoalStateVersion((v) => v + 1);
  };

  const handleCreateAndLinkRecommendedGoal = async () => {
    if (!suggestedNewGoal || !activeSid) return;
    const created = createStoredGoal(user?.id, {
      title: suggestedNewGoal.title,
      subtitle: suggestedNewGoal.subtitle,
      domain: suggestedNewGoal.domain,
      iconKind: suggestedNewGoal.iconKind,
      tone: suggestedNewGoal.tone,
      source: 'ai_suggested_accepted',
    });

    const nextActiveTitles = Array.from(
      new Set([...activeGoals.map((g) => g.title), created.title])
    )
      .slice(0, 8)
      .join('\n');
    void saveProfile({ profilePatch: { goals: nextActiveTitles } });

    handleLinkSessionToGoal(created, 'suggestion_accepted');
  };

  const handleDismissRecommendedGoal = () => {
    if (!suggestedNewGoal || !recItemKey) return;
    dismissGoalRecommendation(user?.id, recItemKey, suggestedNewGoal.domain);
    setGoalStateVersion((v) => v + 1);
  };

  const hasRealOpportunityRecord = Boolean(
    activeSession?.opportunity_id ||
      (opportunity?.requirements && opportunity.requirements.length > 0) ||
      opportunity?.deadline ||
      opportunity?.award_value
  );

  const resolvedCardCategory =
    contentUnderstanding?.category ||
    (hasRealOpportunityRecord ? opportunity?.category : undefined);

  const normalizedCardKind = useMemo<NormalizedCaptureKind>(() => {
    const raw = (resolvedCardCategory || captureMeta?.captureType || '').toLowerCase();
    const hasExternalUrl = Boolean(
      previewUrl || contentUnderstanding?.sourceUrl || captureMeta?.sourceUrl
    );
    if (captureMeta?.captureType === 'screenshot' && !hasExternalUrl) return 'screenshot';
    if (captureMeta?.captureType === 'document' && !hasExternalUrl) return 'document';
    if (
      (captureMeta?.captureType === 'note' || captureMeta?.captureType === 'conversation') &&
      !hasExternalUrl &&
      !contentUnderstanding?.isOpportunity
    ) {
      return 'note';
    }
    if (raw === 'image') return 'screenshot';
    if (raw === 'document') return 'document';
    if (raw === 'research_paper') return 'research_paper';
    if (raw === 'conference' || raw === 'event' || raw === 'events') return 'event';
    if (
      contentUnderstanding?.isOpportunity ||
      isOpportunityContext ||
      [
        'fellowship',
        'scholarship',
        'grant',
        'job',
        'internship',
        'accelerator',
        'university_programme',
        'research_opportunity',
      ].includes(raw)
    ) {
      return 'opportunity';
    }
    if (!hasExternalUrl) {
      if (captureMeta?.thumbnailDataUrl) return 'screenshot';
      if (captureMeta?.fileName) return 'document';
      return 'note';
    }
    return 'webpage';
  }, [
    resolvedCardCategory,
    captureMeta?.captureType,
    captureMeta?.sourceUrl,
    captureMeta?.thumbnailDataUrl,
    captureMeta?.fileName,
    previewUrl,
    contentUnderstanding?.sourceUrl,
    contentUnderstanding?.isOpportunity,
    isOpportunityContext,
  ]);

  const effectiveChecklistItems = useMemo(() => {
    if (checklistItems.length > 0) return checklistItems;
    if (normalizedCardKind === 'opportunity' || normalizedCardKind === 'event') {
      return deriveDefaultChecklistItems({
        kind: normalizedCardKind,
        isOpportunity: isOpportunityContext || Boolean(contentUnderstanding?.isOpportunity),
        requirements: opportunity?.requirements,
        deadline: opportunity?.deadline,
      });
    }
    return [];
  }, [
    checklistItems,
    normalizedCardKind,
    isOpportunityContext,
    contentUnderstanding?.isOpportunity,
    opportunity?.requirements,
    opportunity?.deadline,
  ]);

  const checklistSummary = useMemo(
    () => computeChecklistSummary(effectiveChecklistItems),
    [effectiveChecklistItems]
  );

  const resolvedRecommendedSteps = useMemo(
    () =>
      deriveRecommendedSteps({
        kind: normalizedCardKind,
        isOpportunity: isOpportunityContext || Boolean(contentUnderstanding?.isOpportunity),
        assessment,
        checklistItems: effectiveChecklistItems,
        customSteps: recommendedSteps.length > 0 ? recommendedSteps : undefined,
      }),
    [
      normalizedCardKind,
      isOpportunityContext,
      contentUnderstanding?.isOpportunity,
      assessment,
      effectiveChecklistItems,
      recommendedSteps,
    ]
  );

  const checklistProgressLabel =
    checklistSummary.status === 'complete'
      ? 'Complete'
      : checklistSummary.total > 0
        ? `${checklistSummary.completedCount}/${checklistSummary.total}`
        : undefined;

  const handleToggleChecklistItem = (itemId: string) => {
    const now = new Date().toISOString();
    const next = effectiveChecklistItems.map((item) => {
      if (item.id !== itemId) return item;
      const nextCompleted = !item.completed;
      return {
        ...item,
        completed: nextCompleted,
        completedBy: nextCompleted ? ('user' as const) : undefined,
        completedAt: nextCompleted ? now : undefined,
      };
    });
    const summary = computeChecklistSummary(next);
    setChecklistItems(next);
    if (activeSid) {
      saveSessionMetadata(activeSid, {
        checklistItems: next,
        checklistStatus: summary.status,
        checklistUpdatedAt: now,
      });
    }
  };

  const handleAddChecklistItem = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const now = new Date().toISOString();
    const next: CaptureChecklistItem[] = [
      ...effectiveChecklistItems,
      {
        id: `chk_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: clean,
        required: false,
        completed: false,
      },
    ];
    const summary = computeChecklistSummary(next);
    setChecklistItems(next);
    if (activeSid) {
      saveSessionMetadata(activeSid, {
        checklistItems: next,
        checklistStatus: summary.status,
        checklistUpdatedAt: now,
      });
    }
  };

  const handleOpenDrawerTab = (tab: WorkspaceDrawerTab) => {
    if (showDetail && drawerTab === tab) {
      setShowDetail(false);
      return;
    }
    setDrawerTab(tab);
    setShowDetail(true);
  };

  const sessionExecutionSteps = useMemo(
    () =>
      buildSessionExecutionSteps({
        isTyping,
        progressLabel: progressStatus,
        hasUrl: Boolean(previewUrl || contentUnderstanding?.sourceUrl),
        hasUnderstanding: Boolean(contentUnderstanding),
        hasAssessment: Boolean(assessment),
        hasArtifacts: artifacts.length > 0,
        hasPreparedAction: Boolean(preparedAction),
        sourceUrl: previewUrl || contentUnderstanding?.sourceUrl,
        title: contentUnderstanding?.title || opportunity?.title || activeSession?.opportunity_title,
        organization:
          contentUnderstanding?.organization ||
          opportunity?.org ||
          activeSession?.opportunity_org,
        fitRating: assessment?.fit_rating,
        missingCriteria: assessment?.missing_criteria,
        matchingCriteria: assessment?.matching_criteria,
        summary: contentUnderstanding?.summary || assessment?.summary,
        artifactsCount: artifacts.length,
      }),
    [
      isTyping,
      progressStatus,
      previewUrl,
      contentUnderstanding,
      assessment,
      artifacts.length,
      preparedAction,
      opportunity?.title,
      opportunity?.org,
      activeSession?.opportunity_title,
      activeSession?.opportunity_org,
    ]
  );

  const buildMessageSuggestionsRequest = useCallback(
    (msgIndex: number): ContextualSuggestionsRequest => {
      const target = messages[msgIndex];
      const historyUpToMessage = messages.slice(0, msgIndex + 1).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      return {
        messages: historyUpToMessage,
        targetMessage: target ? { id: target.id, content: target.content } : undefined,
        opportunityContext: opportunity
          ? {
              id: opportunity.id,
              title: opportunity.title,
              org: opportunity.org,
              category: opportunity.category,
              deadline: opportunity.deadline,
              requirements: opportunity.requirements,
              description: opportunity.description,
              link: opportunity.link,
              sourceUrl: opportunity.link,
              award_value: opportunity.award_value,
              location: opportunity.location,
              application_url: opportunity.application_url,
              status: opportunity.status,
            }
          : activeSession
            ? {
                id: activeSession.opportunity_id,
                title: activeSession.opportunity_title,
                sourceUrl: activeSession.opportunity_link,
              }
            : undefined,
        contentUnderstanding,
        assessment,
        artifacts,
        checklistItems: effectiveChecklistItems.map((c) => ({
          id: c.id,
          label: c.label,
          completed: c.completed,
          completedBy: c.completedBy,
        })),
        preparedAction: preparedAction
          ? {
              id: preparedAction.id,
              actionType: preparedAction.actionType,
              status: preparedAction.status,
            }
          : null,
        includeProfileContext,
        taskMode,
        activeResearchTask:
          taskMode === 'research' ||
          artifacts.some((a) => a.category === 'research' || a.category === 'sources'),
      };
    },
    [
      messages,
      opportunity,
      activeSession,
      contentUnderstanding,
      assessment,
      artifacts,
      effectiveChecklistItems,
      preparedAction,
      includeProfileContext,
      taskMode,
    ]
  );

  const activeTaskModeOption =
    TASK_MODE_OPTIONS.find((m) => m.id === taskMode) || TASK_MODE_OPTIONS[0];
  const ActiveTaskModeIcon = activeTaskModeOption.icon;

  if (sessionMissing) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-cream gap-3 px-6 text-center">
        <AlertCircle className="w-8 h-8 text-slate" />
        <p className="text-sm text-slate">
          This conversation could not be found. Select another conversation or start a new one.
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleTriggerNewChat}
            className="px-4 py-2 rounded-full bg-burnt-orange text-white text-xs font-semibold hover:brightness-95 transition-all cursor-pointer"
          >
            New chat
          </button>
          {onBackToAllChats && (
            <button
              type="button"
              onClick={() => onBackToAllChats(null)}
              className="text-sm text-burnt-orange hover:underline font-medium cursor-pointer"
            >
              View all chats
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full bg-cream overflow-hidden">
      {/* Hidden file input for screenshots, images, PDFs & documents */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.md,.doc,.docx"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Primary Conversation Column wrapped inside X-inspired vertically stacked ContextSplitView */}
      <ContextSplitView
        context={activeContext}
        isOpen={isSplitOpen}
        onClose={() => setIsSplitOpen(false)}
        onOpenContextDetails={() => handleOpenDrawerTab('context')}
      >
        <div className="flex flex-col flex-1 min-h-0 min-w-0 h-full overflow-hidden relative">
        <IllustratedBackground opacity={0.04} />

        {/* Unified Top Menus (Two-line sandwich + Title dropdown + Pin/Share/More) */}
        <ChatTopMenus
          sessions={localSessions}
          activeSessionId={isNewChatMode ? null : activeSid}
          chatTitle={chatTitle}
          isNewChatMode={isNewChatMode}
          isEditingTitle={isEditingTitle}
          editingTitleValue={chatTitle}
          titleInputRef={titleInputRef}
          onEditingTitleChange={setChatTitle}
          onStartEditingTitle={() => {
            setIsEditingTitle(true);
            setTimeout(() => titleInputRef.current?.focus(), 0);
          }}
          onCommitTitle={() => void handleCommitTitle()}
          onCancelEditingTitle={() => {
            setIsEditingTitle(false);
            setChatTitle(activeSession?.opportunity_title || 'Conversation');
          }}
          pinnedIds={pinnedIds}
          lockedIds={lockedIds}
          currentProjectId={currentProjectId}
          projects={projects}
          onNewChat={handleTriggerNewChat}
          onSelectSession={handleSelectFromHistory}
          onTogglePin={handleTogglePin}
          onToggleLock={handleToggleLock}
          onShare={handleShareChat}
          onCloseChat={() => void handleCloseChat()}
          onRequestDelete={() => setShowDeleteModal(true)}
          onMoveToProject={handleMoveToProject}
          onCreateProjectAndMove={handleCreateProjectAndMove}
          shareCopied={shareCopied}
          showArtifacts={showDetail}
          activeDrawerTab={drawerTab}
          artifactsCount={artifacts.length}
          checklistProgressLabel={checklistProgressLabel}
          onToggleArtifacts={() => handleOpenDrawerTab('context')}
          onOpenDrawerTab={handleOpenDrawerTab}
          isOpportunityContext={isOpportunityContext}
          assessing={assessing}
          hasAssessment={Boolean(assessment)}
          fitRatingLabel={assessment ? `Fit: ${assessment.fit_rating.toUpperCase()}` : undefined}
          onAssessFit={() => void handleAssess()}
          activeGoals={activeGoals}
          linkedGoal={linkedGoal}
          classificationLabel={
            chatClassification.domain !== 'other' ? chatClassification.label : undefined
          }
          onLinkToGoal={(goal) => handleLinkSessionToGoal(goal, 'user')}
          onUnlinkGoal={handleUnlinkSessionFromGoal}
        />

        {/* Scrollable Message Timeline */}
        <div
          data-ph-mask="true"
          className="flex-1 overflow-y-auto scrollbar-thin px-4 sm:px-6 py-4 relative z-10 ph-no-capture"
        >
          {isNewChatMode && messages.length === 0 ? (
            <div className="h-full max-w-2xl mx-auto flex flex-col items-center justify-center text-center py-8 px-4">
              <div className="w-10 h-10 rounded-full bg-burnt-orange/12 text-burnt-orange flex items-center justify-center mb-4">
                <PaperAirplaneIcon className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold text-charcoal tracking-tight mb-2">
                What are we exploring?
              </h2>
              <p className="text-sm text-slate max-w-md mb-6">
                Ask a question, paste a link or screenshot, or pick up where your notes left off.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {[
                  'Explain this link & key deadlines',
                  'Check my eligibility and fit',
                  'Help me draft a clear introduction',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setInput(prompt);
                      inputRef.current?.focus();
                    }}
                    className="px-3.5 py-2 rounded-full bg-card-white border border-card-border text-xs font-medium text-charcoal/85 hover:text-charcoal hover:border-burnt-orange/40 hover:bg-cream-fill transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto w-full space-y-6 pb-4">
              {/* CLNCH Smart Goal Recommendation (shown only when unlinked & uncovered) */}
              {!isNewChatMode && activeSid && suggestedNewGoal && (
                <div className="rounded-2xl border border-card-border bg-card-white px-4 py-3.5 shadow-[0_2px_10px_rgba(23,59,53,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-cream-fill text-primary flex items-center justify-center flex-shrink-0 mt-0.5">
                      <PaperAirplaneIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-charcoal leading-snug">
                        Create a &ldquo;{suggestedNewGoal.title}&rdquo; goal?
                      </p>
                      <p className="text-xs text-body leading-relaxed mt-0.5">
                        This looks like <strong className="font-medium text-charcoal">{suggestedNewGoal.label}</strong>
                        {suggestedNewGoal.reasons.length > 0
                          ? ` (${suggestedNewGoal.reasons[0].toLowerCase()})`
                          : ''}
                        , and none of your active goals cover it yet.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0 pl-11 sm:pl-0">
                    <button
                      type="button"
                      onClick={handleDismissRecommendedGoal}
                      className="px-2.5 py-1.5 rounded-lg border border-card-border text-xs font-medium text-slate hover:text-charcoal hover:bg-cream-fill/55 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Keep unlinked
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCreateAndLinkRecommendedGoal()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Create &amp; link goal</span>
                    </button>
                  </div>
                </div>
              )}

              {shouldRenderCaptureCard && (
                <div className="max-w-3xl min-w-0">
                  <CaptureCard
                    url={previewUrl}
                    title={opportunity?.title || activeSession?.opportunity_title}
                    org={opportunity?.org || activeSession?.opportunity_org}
                    category={resolvedCardCategory}
                    description={opportunity?.description}
                    deadline={opportunity?.deadline}
                    deadlineText={
                      (opportunity as unknown as { deadline_text?: string })?.deadline_text
                    }
                    awardValue={opportunity?.award_value}
                    location={opportunity?.location}
                    requirements={opportunity?.requirements}
                    eligibilityRegions={opportunity?.eligibility_regions}
                    createdAt={opportunity?.createdAt || activeSession?.created_at}
                    opportunity={opportunity}
                    contentUnderstanding={contentUnderstanding}
                    captureMeta={captureMeta}
                    assessment={assessment}
                    artifacts={artifacts}
                    preparedAction={preparedAction}
                    checklistItems={effectiveChecklistItems}
                    checklistStatus={checklistSummary.status}
                    recommendedSteps={resolvedRecommendedSteps}
                    onToggleChecklistItem={handleToggleChecklistItem}
                    onAddChecklistItem={handleAddChecklistItem}
                    activeTab={captureCardTab}
                    onTabChange={setCaptureCardTab}
                    isBookmarked={isCaptureBookmarked}
                    onToggleBookmark={
                      captureBookmarkKey ? handleToggleCaptureBookmark : undefined
                    }
                    onAssessFit={isOpportunityContext ? () => void handleAssess() : undefined}
                    assessingFit={assessing}
                    onAskClnch={(prompt) => void executeDirectQuery(prompt)}
                    onOpenDocuments={() => {
                      setDrawerTab('artifacts');
                      setShowDetail(true);
                    }}
                    onOpenChecklist={() => {
                      setDrawerTab('checklist');
                      setShowDetail(true);
                    }}
                    onUpdateNote={captureBookmarkKey ? handleUpdateCaptureNote : undefined}
                  />
                </div>
              )}

              {isInitialLoading && messages.length === 0 ? (
                <div className="space-y-4 py-4">
                  <div className="flex justify-end">
                    <div className="h-10 w-56 rounded-2xl bg-[#DCE8FB]/60 animate-pulse" />
                  </div>
                  <div className="flex gap-3">
                    <div className="w-7 h-7 rounded-full bg-burnt-orange/20 animate-pulse flex-shrink-0" />
                    <div className="h-24 w-full max-w-xl rounded-2xl bg-cream-fill/80 animate-pulse" />
                  </div>
                </div>
              ) : (
                messages.map((msg, msgIndex) => (
                  <div key={msg.id}>
                    <UnifiedMessageBubble
                      msg={msg}
                      copied={copiedId === msg.id}
                      onCopy={() => handleCopy(msg.id, msg.content)}
                      isSpeaking={speakingMessageId === msg.id}
                      onToggleSpeak={() => toggleSpeakMessage(msg.id, msg.content)}
                      onRetry={
                        msg.isError && lastFailedRequestRef.current
                          ? handleRetryLastFailed
                          : undefined
                      }
                      suggestionsRequest={
                        msg.role === 'assistant' && !msg.isError && !msg.isStreaming
                          ? buildMessageSuggestionsRequest(msgIndex)
                          : undefined
                      }
                      capabilitiesHint={suggestionsCapabilitiesHint}
                      isSuggestionsDisabled={isTyping || isExecutingAction}
                      onSelectSuggestion={handleSelectContextualSuggestion}
                      contextualActions={
                        msg.role === 'assistant' && !msg.isError && !msg.isStreaming
                          ? contextualActions
                          : undefined
                      }
                      onContextualAction={handleContextualAction}
                      loadingActionId={loadingActionId}
                      onRefinePrompt={
                        msg.role === 'assistant' && !msg.isError && !msg.isStreaming
                          ? () => appendRefinement('Refine further')
                          : undefined
                      }
                      onOpenAttachment={(att) =>
                        openContextInSplit(
                          buildContextFromAttachment(
                            {
                              name: att.name,
                              type: att.type,
                              size: att.size,
                              previewUrl: att.previewUrl,
                              isPastedScreenshot: att.isPastedScreenshot,
                              textContent: att.textContent,
                            },
                            msg.content
                          )
                        )
                      }
                    />
                  </div>
                ))
              )}

              {helperBanner?.helper && (
                <div className="mb-3 rounded-lg border border-card-border bg-card-white px-3 py-2 text-xs text-charcoal">
                  <p>Helper: {helperBanner.helper}{helperBanner.reason ? ` — ${helperBanner.reason}` : ''}</p>
                  {helperBanner.handoffs && helperBanner.handoffs.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-slate">
                      {helperBanner.handoffs.slice(0, 5).map((handoff) => (
                        <li key={handoff.id}>Handoff to {handoff.to_helper || 'helper'}: {handoff.status || 'queued'}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {confirmCard && (
                <div className="mb-3 rounded-lg border border-warm-accent/40 bg-warm-accent/10 px-3 py-2 text-xs">
                  <p className="font-medium">{confirmCard.title || 'Confirm before saving'}</p>
                  <p>{confirmCard.summary || 'Add a reason and confirm. Nothing is saved yet.'}</p>
                </div>
              )}

              {sessionExecutionSteps.length > 0 && (
                <ExecutionStepper
                  steps={sessionExecutionSteps}
                  title="Cly activity"
                  isStreaming={isTyping}
                  compact
                />
              )}

              {isTyping && (
                <div className="flex items-center gap-3.5 py-1">
                  <AssistantAvatar isStreaming={true} />
                  <WorkingIndicator
                    label={progressStatus || 'Analyzing context…'}
                    onStop={handleStopInquiry}
                  />
                </div>
              )}

              {error && !messages.some((m) => m.isError && m.content === error) && (
                <div className="flex items-center gap-2 text-xs text-red-600 px-2">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>{error}</span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Refined Floating Bottom Composer (+, Context, Input, Task Mode Dropdown, Mic, Primary Circle) */}
        <div className="flex-shrink-0 px-4 sm:px-6 pb-5 pt-2 relative z-20">
          <div className="max-w-3xl mx-auto w-full">
            <LiveVoiceVisualizer
              voiceState={voiceState}
              audioLevels={audioLevels}
              errorMessage={voiceError}
              onStop={stopVoice}
              onClearError={() => setVoiceError(null)}
            />

            {attachmentError && (
              <div className="mb-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center justify-between">
                <span>{attachmentError}</span>
                <button
                  type="button"
                  onClick={() => setAttachmentError(null)}
                  className="p-0.5 hover:bg-red-100 rounded cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Floating contextual document restore control above composer (shown when split-view is dismissed) */}
            {activeContext && !isSplitOpen && (() => {
              const restoreIdentity = resolveContextPillIdentity(activeContext);
              const showThumb =
                (activeContext.type === 'screenshot' || activeContext.type === 'image') &&
                Boolean(activeContext.mediaUrl);
              return (
                <div className="flex justify-end mb-2">
                  <button
                    type="button"
                    onClick={() => setIsSplitOpen(true)}
                    title={`Restore ${restoreIdentity.label}`}
                    aria-label={`Restore active context: ${restoreIdentity.label}`}
                    className="group relative h-10 min-w-[40px] px-2.5 rounded-full bg-card-white/95 hover:bg-cream-fill border border-card-border shadow-[0_6px_20px_rgba(23,59,53,0.12)] flex items-center gap-2 text-charcoal transition-all cursor-pointer max-w-[240px]"
                  >
                    {showThumb ? (
                      <img
                        src={activeContext.mediaUrl}
                        alt={restoreIdentity.label}
                        className="w-6 h-6 rounded-full object-cover flex-shrink-0 border border-card-border"
                      />
                    ) : activeContext.type === 'website' ? (
                      <Globe className="w-4 h-4 text-primary flex-shrink-0" />
                    ) : activeContext.type === 'social_post' || activeContext.type === 'selected_text' ? (
                      <MessageSquareQuote className="w-4 h-4 text-primary flex-shrink-0" />
                    ) : activeContext.type === 'idea' ? (
                      <Lightbulb className="w-4 h-4 text-amber-600 flex-shrink-0" />
                    ) : activeContext.type === 'screenshot' || activeContext.type === 'image' ? (
                      <ImageIcon className="w-4 h-4 text-primary flex-shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-primary flex-shrink-0" />
                    )}
                    <span className="text-xs font-medium text-charcoal/90 truncate">
                      {restoreIdentity.label}
                    </span>
                  </button>
                </div>
              );
            })()}

            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {attachments.map((att) => {
                  const isImg = att.type.startsWith('image/');
                  return (
                    <div
                      key={att.id}
                      onClick={() => openContextInSplit(buildContextFromAttachment(att, input))}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openContextInSplit(buildContextFromAttachment(att, input));
                        }
                      }}
                      className="flex items-center gap-2 p-1.5 pr-2 bg-card-white border border-card-border rounded-xl text-xs shadow-2xs cursor-pointer hover:border-primary/40 transition-colors"
                    >
                      {isImg ? (
                        <img
                          src={att.previewUrl}
                          alt={att.name}
                          className="w-8 h-8 rounded-lg object-cover flex-shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-cream-fill flex items-center justify-center flex-shrink-0 text-primary">
                          <FileText className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 max-w-[140px]">
                        <p className="truncate font-medium text-charcoal">{att.name}</p>
                        <p className="text-[10px] text-slate">
                          {(att.size / 1024).toFixed(0)} KB
                          {isImg && geminiConfigured ? (
                            <span className="ml-1 text-emerald-600 font-medium">· Vision</span>
                          ) : (
                            <span className="ml-1 text-amber-600 font-medium">· Attached</span>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveAttachment(att.id);
                        }}
                        className="p-1 text-slate hover:text-charcoal hover:bg-cream rounded-md cursor-pointer"
                        title="Remove attachment"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="bg-[#FDFBF5] border border-[#E3DCC9] rounded-[28px] shadow-[0_8px_28px_rgba(0,63,138,0.08)] px-2.5 py-1.5 flex items-center gap-1.5 focus-within:border-[#0066D6]/45 focus-within:ring-2 focus-within:ring-[#0066D6]/14 transition-all">
              {/* + Attach Screenshot, Image, PDF or Document */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach screenshot, image, PDF, or document"
                aria-label="Attach screenshot, image, PDF, or document"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#3D4B43] hover:text-[#0066D6] hover:bg-[#E5F3FC] transition-colors flex-shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>

              {/* Context Button (Saved Memories & Living Profile) */}
              <div className="relative flex-shrink-0" ref={contextControlRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsTaskModeOpen(false);
                    setIsContextOpen((v) => !v);
                  }}
                  className="h-8 flex items-center gap-1.5 px-2.5 rounded-full bg-cream border border-card-border text-xs font-medium text-charcoal hover:bg-cream-fill/60 transition-colors cursor-pointer whitespace-nowrap"
                  title="Inspect and adjust saved memories and personal profile"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-warm-accent" />
                  <span>Context</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      activeContextCount > 0 ? 'bg-primary' : 'bg-slate/40'
                    }`}
                  />
                </button>

                {isContextOpen && (
                  <div className="absolute left-0 bottom-full mb-2.5 w-72 bg-card-white border border-card-border rounded-2xl shadow-xl z-40 p-3 text-xs animate-fade-in text-left">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-card-border">
                      <span className="font-semibold text-charcoal">Active Context</span>
                      <button
                        type="button"
                        onClick={() => setIsContextOpen(false)}
                        className="text-slate hover:text-charcoal p-0.5 rounded cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      <label className="flex items-start gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-[#F3ECD9]/60 transition-colors">
                        <input
                          type="checkbox"
                          checked={includeProfileContext}
                          onChange={(e) => setIncludeProfileContext(e.target.checked)}
                          className="mt-0.5 rounded text-[#0066D6] accent-[#0066D6] focus:ring-[#0066D6]"
                        />
                        <div className="flex-1">
                          <span className="font-medium text-[#142019] block">Living Profile</span>
                          <span className="text-[10px] text-[#4A554E]">
                            Ground answers in your background, role, and goals.
                          </span>
                        </div>
                      </label>

                      <label className="flex items-start gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-[#F3ECD9]/60 transition-colors">
                        <input
                          type="checkbox"
                          checked={includeMemoryContext}
                          onChange={(e) => setIncludeMemoryContext(e.target.checked)}
                          className="mt-0.5 rounded text-[#0066D6] accent-[#0066D6] focus:ring-[#0066D6]"
                        />
                        <div className="flex-1">
                          <span className="font-medium text-[#142019] block">Saved Memories</span>
                          <span className="text-[10px] text-[#4A554E]">
                            {memories.length > 0
                              ? `${memories.length} saved memory facts included.`
                              : 'No memory facts saved yet (add in Settings).'}
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Input Textarea */}
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={handleKeyDown}
                placeholder="Ask CLNCH anything, or continue with this capture..."
                rows={1}
                className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-[14px] text-[#142019] placeholder:text-[#5F6C64]/75 resize-none focus:outline-none leading-snug min-h-[24px] max-h-[150px] overflow-y-auto"
              />

              {/* Task Mode Selector (Auto, Research, Find opportunities, Find people, Analyze, Create) */}
              <div className="relative flex-shrink-0" ref={taskModeControlRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsContextOpen(false);
                    setIsTaskModeOpen((v) => !v);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={isTaskModeOpen}
                  title="Select CLNCH task mode"
                  className={`h-8 inline-flex items-center gap-1.5 px-2.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    taskMode !== 'auto'
                      ? 'bg-cream-fill border-sage-accent text-charcoal'
                      : 'bg-cream border-card-border text-charcoal hover:bg-cream-fill/60'
                  }`}
                >
                  <ActiveTaskModeIcon className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                  <span className="max-w-[110px] truncate">{activeTaskModeOption.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate transition-transform ${
                      isTaskModeOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isTaskModeOpen && (
                  <div
                    role="menu"
                    aria-label="Task mode selection"
                    className="absolute right-0 bottom-full mb-2.5 w-72 bg-card-white border border-card-border rounded-2xl shadow-xl z-40 p-2 text-left animate-fade-in"
                  >
                    <div className="px-2.5 py-1.5 mb-1">
                      <span className="text-[11px] font-bold italic text-slate">
                        Choose a task focus
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      {TASK_MODE_OPTIONS.map((option) => {
                        const Icon = option.icon;
                        const selected = taskMode === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            onClick={() => {
                              setTaskMode(option.id);
                              setIsTaskModeOpen(false);
                              inputRef.current?.focus();
                            }}
                            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#E5F3FC] text-[#004B9E]'
                                : 'text-[#1E2A22] hover:bg-[#F3ECD9]/75'
                            }`}
                          >
                            <Icon
                              className={`w-4 h-4 flex-shrink-0 ${
                                selected ? 'text-[#0066D6]' : 'text-[#3D4B43]'
                              }`}
                            />
                            <div className="flex-1 min-w-0">
                              <span className="block text-xs font-bold leading-tight">
                                {option.label}
                              </span>
                              <span className="block text-[10.5px] text-[#4E5A53] leading-snug mt-0.5">
                                {option.description}
                              </span>
                            </div>
                            {selected && (
                              <Check className="w-4 h-4 text-[#0066D6] flex-shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Mic Button */}
              <button
                type="button"
                onClick={toggleMic}
                title={voiceState === 'listening' ? 'Stop voice recording' : 'Speak with CLNCH'}
                aria-label="Voice input"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors flex-shrink-0 cursor-pointer ${
                  voiceState === 'listening'
                    ? 'bg-red-100 text-red-600 animate-pulse'
                    : 'text-[#3D4B43] hover:bg-[#E5F3FC] hover:text-[#0066D6]'
                }`}
              >
                {voiceState === 'listening' ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              {/* Primary CLNCH Blue Circular Action Button (Send when text/attachment ready, AudioLines voice shortcut when empty) */}
              {input.trim() || attachments.length > 0 ? (
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={isTyping}
                  title="Send message"
                  aria-label="Send message"
                  className="w-9 h-9 rounded-full bg-[#0066D6] text-white flex items-center justify-center hover:bg-[#0052B0] disabled:opacity-45 transition-all flex-shrink-0 shadow-xs cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" strokeWidth={2.3} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={toggleMic}
                  title={voiceState === 'listening' ? 'Stop voice mode' : 'Start voice input'}
                  aria-label="Start voice input"
                  className="w-9 h-9 rounded-full bg-[#0066D6] text-white flex items-center justify-center hover:bg-[#0052B0] transition-all flex-shrink-0 shadow-xs cursor-pointer"
                >
                  <AudioLines className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
        </div>
      </ContextSplitView>

      {/* Draggable splitter + Artifacts & Context Drawer */}
      {showDetail && (
        <>
          <div
            onMouseDown={handleDragMouseDown}
            className="w-2 flex-shrink-0 cursor-col-resize transition-colors flex items-center justify-center group bg-card-border hover:bg-burnt-orange/30"
          >
            <div className="w-6 h-10 rounded-full bg-card-white border border-card-border shadow-sm flex items-center justify-center cursor-col-resize group-hover:border-burnt-orange/40 group-hover:shadow-md transition-all">
              <svg
                className="w-3 h-3 text-slate/50 group-hover:text-burnt-orange transition-colors"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <circle cx="9" cy="12" r="1" />
                <circle cx="15" cy="12" r="1" />
                <circle cx="9" cy="5" r="1" />
                <circle cx="15" cy="5" r="1" />
                <circle cx="9" cy="19" r="1" />
                <circle cx="15" cy="19" r="1" />
              </svg>
            </div>
          </div>

          <ArtifactsPanel
            artifacts={artifacts}
            contentUnderstanding={contentUnderstanding}
            opportunity={opportunity}
            assessment={assessment}
            captureMeta={captureMeta}
            activeUrl={previewUrl}
            activeTab={drawerTab}
            onTabChange={setDrawerTab}
            checklistItems={effectiveChecklistItems}
            checklistStatus={checklistSummary.status}
            recommendedSteps={resolvedRecommendedSteps}
            onToggleChecklistItem={handleToggleChecklistItem}
            onAddChecklistItem={handleAddChecklistItem}
            onOpenLiveTab={() => {
              const ctx = buildContextFromUrlOrSession({
                url: previewUrl,
                opportunity,
                contentUnderstanding,
                fallbackTitle: activeSession?.opportunity_title,
                fallbackOrg: activeSession?.opportunity_org,
              });
              if (ctx) {
                openContextInSplit(ctx);
              } else {
                setCaptureCardTab('live');
              }
            }}
            onClose={() => setShowDetail(false)}
            panelWidth={detailWidth}
            onWidthChange={setDetailWidth}
            onActionTrigger={(q) => void executeDirectQuery(q)}
            executionSteps={sessionExecutionSteps}
          />
        </>
      )}

      {/* Human Decision Modal */}
      <HumanApprovalModal
        action={preparedAction}
        isOpen={showApprovalModal}
        isExecuting={isExecutingAction}
        onApprove={handleApproveAction}
        onReject={handleRejectAction}
      />

      {/* Delete Chat Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-card-white border border-card-border rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 flex items-center justify-center flex-shrink-0 text-red-600">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-charcoal">Delete conversation?</h3>
                <p className="text-xs text-slate mt-1 leading-relaxed">
                  Are you sure you want to permanently remove &ldquo;{chatTitle}&rdquo;? This cannot
                  be undone.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-charcoal bg-cream border border-card-border hover:bg-cream-fill transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteChat()}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-red-600 hover:bg-red-700 transition-colors cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UnifiedMessageBubble({
  msg,
  copied,
  onCopy,
  isSpeaking,
  onToggleSpeak,
  onRetry,
  suggestionsRequest,
  capabilitiesHint,
  isSuggestionsDisabled,
  onSelectSuggestion,
  contextualActions,
  onContextualAction,
  loadingActionId,
  onRefinePrompt,
  onOpenAttachment,
}: {
  msg: UnifiedChatMessage;
  copied: boolean;
  onCopy: () => void;
  isSpeaking?: boolean;
  onToggleSpeak?: () => void;
  onRetry?: () => void;
  suggestionsRequest?: ContextualSuggestionsRequest;
  capabilitiesHint?: FallbackCapabilitiesHint;
  isSuggestionsDisabled?: boolean;
  onSelectSuggestion?: (suggestion: ContextualSuggestionItem) => void;
  contextualActions?: ContextualAction[];
  onContextualAction?: (action: ContextualAction) => void;
  loadingActionId?: string | null;
  onRefinePrompt?: () => void;
  onOpenAttachment?: (att: NonNullable<UnifiedChatMessage['attachments']>[number]) => void;
}) {
  const isUser = msg.role === 'user';
  const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;

  return (
    <div className={`flex gap-3.5 group ${isUser ? 'flex-row-reverse' : 'items-start'}`}>
      {!isUser && (
        <AssistantAvatar isStreaming={Boolean(msg.isStreaming)} className="mt-0.5" />
      )}
      <div className={`relative ${isUser ? 'max-w-[78%] ml-auto' : 'flex-1 min-w-0 max-w-[90%]'}`}>
        <div
          className={
            isUser
              ? 'rounded-2xl px-4 py-3 text-[14px] leading-relaxed bg-[#DCE8FB] border border-[#C9DAF6] text-[#1D2432] shadow-[0_1px_2px_rgba(30,40,70,0.04)]'
              : msg.isError
              ? 'rounded-2xl px-4 py-3 text-sm bg-red-50 text-red-800 border border-red-200'
              : 'py-0.5 text-charcoal'
          }
        >
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {msg.attachments.map((att, i) => {
                const isImg =
                  !att.type || att.type.startsWith('image/') || att.previewUrl?.startsWith('data:image/');
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onOpenAttachment?.(att)}
                    title={`Open ${att.name}`}
                    className="rounded-lg overflow-hidden border border-card-border bg-cream max-w-[160px] text-left cursor-pointer hover:border-primary/50 transition-colors"
                  >
                    {att.previewUrl && isImg ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-20 w-full object-cover"
                      />
                    ) : (
                      <div className="h-12 w-full px-3 flex items-center gap-2 bg-card-white text-primary">
                        <FileText className="w-4 h-4 flex-shrink-0" />
                        <span className="text-[11px] font-medium truncate text-charcoal">{att.name}</span>
                      </div>
                    )}
                    {isImg && (
                      <span className="block px-2 py-0.5 text-[10px] truncate text-slate">
                        {att.isPastedScreenshot ? 'Screenshot' : att.name}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {msg.isError ? (
            <div className="space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                <span className="leading-relaxed">{msg.content}</span>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 transition-colors shadow-2xs cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {!isUser && !msg.isStreaming && detectClnchAcknowledgement(msg.content) && (
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-charcoal/75">
                  <ClnchAnimatedSignature size="inline" />
                  <span>CLNCH</span>
                </div>
              )}
              <RichMessageContent content={msg.content} role={msg.role} />
            </>
          )}
        </div>

        <div className={`flex items-center gap-1.5 mt-1.5 ${isUser ? 'justify-end' : ''}`}>
          <span className="text-[11px] text-slate/45 mr-0.5">{formatTime(msg.createdAt)}</span>
          {!isUser && !msg.isError && hasTts && onToggleSpeak && (
            <button
              type="button"
              onClick={onToggleSpeak}
              className={`p-1 rounded text-slate/50 hover:text-burnt-orange hover:bg-cream-fill transition-colors cursor-pointer ${
                isSpeaking ? 'text-burnt-orange opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
              title={isSpeaking ? 'Stop speaking' : 'Listen to response'}
            >
              {isSpeaking ? (
                <VolumeX className="w-3.5 h-3.5 text-burnt-orange" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onCopy}
            className="opacity-0 group-hover:opacity-100 transition-opacity text-slate/50 hover:text-slate cursor-pointer"
            title="Copy message"
          >
            {copied ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          {!isUser &&
            !msg.isError &&
            !msg.isStreaming &&
            suggestionsRequest &&
            onSelectSuggestion && (
              <MessageSuggestionsControl
                messageId={msg.id}
                requestPayload={suggestionsRequest}
                capabilitiesHint={capabilitiesHint}
                disabled={isSuggestionsDisabled}
                contextualActions={contextualActions}
                onContextualAction={onContextualAction}
                loadingActionId={loadingActionId}
                onRefinePrompt={onRefinePrompt}
                onSelectSuggestion={onSelectSuggestion}
              />
            )}
        </div>
      </div>
    </div>
  );
}
