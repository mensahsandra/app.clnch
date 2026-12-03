import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Copy,
  CheckCircle2,
  Send,
  Mic,
  MicOff,
  Sparkles,
  RefreshCw,
  CheckCheck,
  Bookmark,
  ExternalLink,
  Clock,
  Flame,
  Loader2,
  FileText,
  X,
  Building2,
  MapPin,
  Mail,
  Link as LinkIcon,
  Share2,
  AlertCircle,
  Target,
  ShieldCheck,
  FolderOpen,
  Volume2,
  VolumeX,
  Square,
} from 'lucide-react';
import { supabase } from '../services/supabase';
import { analytics } from '../services/analytics';
import { useOpportunities } from '../context/OpportunitiesContext';
import {
  chatWithAssistant,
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
} from '../services/sessionService';
import HumanApprovalModal from '../components/HumanApprovalModal';
import RichMessageContent from '../components/RichMessageContent';
import WebPreviewCard from '../components/WebPreviewCard';
import ContextualActionsBar from '../components/ContextualActionsBar';
import ArtifactsPanel from '../components/ArtifactsPanel';
import LiveVoiceVisualizer, { type VoiceState } from '../components/LiveVoiceVisualizer';
import IllustratedBackground from '../components/IllustratedBackground';
import { getContextualActions, type ContextualAction } from '../utils/contextualActions';
import type {
  Artifact,
  ClnchPreparedAction,
  ContentUnderstanding,
  ContextualSuggestedAction,
} from '../types/intelligence';
import type { Opportunity, InquiryStage } from '../types';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: Date;
}

const MIN_PANEL_WIDTH = 260;
const MAX_PANEL_WIDTH = 520;
const DEFAULT_PANEL_WIDTH = 320;

function formatTime(date: Date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function ChatPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { opportunities, loading: oppLoading } = useOpportunities();

  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [chatTitle, setChatTitle] = useState('Loading…');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [detailWidth, setDetailWidth] = useState(DEFAULT_PANEL_WIDTH);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isInjecting, setIsInjecting] = useState(false);
  const [injectComplete, setInjectComplete] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [pageContent] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  // Section 9: Voice & Audio Interaction states
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [audioLevels, setAudioLevels] = useState<number[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafIdRef = useRef<number | null>(null);

  // Step 4 Intelligent Inquiry state
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [contentUnderstanding, setContentUnderstanding] = useState<ContentUnderstanding | null>(null);
  const [customSuggestedActions, setCustomSuggestedActions] = useState<ContextualSuggestedAction[] | null>(null);
  const [progressStatus, setProgressStatus] = useState<string | null>(null);

  const [assessment, setAssessment] = useState<AssessmentResult | null>(null);
  const [assessing, setAssessing] = useState(false);
  const [assessError, setAssessError] = useState<string | null>(null);
  const [preparedAction, setPreparedAction] = useState<ClnchPreparedAction | null>(null);
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [isExecutingAction, setIsExecutingAction] = useState(false);

  const { updateOpportunity } = useOpportunities();

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const dragStartX = useRef(0);
  const dragStartWidth = useRef(0);

  const [stage, setStage] = useState<InquiryStage>('inquiry');

  // Load session or opportunity context
  useEffect(() => {
    if (oppLoading) return;

    let isMounted = true;

    async function loadConversation() {
      if (!id) {
        if (opportunities.length > 0) {
          setOpportunity(opportunities[0]);
          setChatTitle(`${opportunities[0].org} — ${opportunities[0].title}`);
        } else {
          setOpportunity(null);
          setChatTitle('New Inquiry');
        }
        return;
      }

      // 1. Try to load from application_sessions table (by session ID)
      const session = await getConversationSession(id);
      if (!isMounted) return;

      if (session) {
        setSessionId(session.id);
        setChatTitle(session.opportunity_title);
        if (session.current_stage) {
          setStage(session.current_stage);
        }

        // Check if session has linked opportunity
        let linkedOpp: Opportunity | undefined;
        if (session.opportunity_id) {
          linkedOpp = opportunities.find((o) => o.id === session.opportunity_id);
        }
        if (!linkedOpp) {
          // Check by title match
          linkedOpp = opportunities.find((o) => o.title === session.opportunity_title);
        }

        if (linkedOpp) {
          setOpportunity(linkedOpp);
        } else {
          // Virtual opportunity context from session
          setOpportunity({
            id: session.opportunity_id || session.id,
            title: session.opportunity_title,
            org: session.opportunity_org || 'Inquiry',
            category: 'fellowship',
            status: 'saved',
            urgency: 'Medium',
            daysLeft: 30,
            link: session.opportunity_link,
            description: session.inquiry_query || session.opportunity_title,
          });
        }

        // Restore saved metadata (assessment, etc.)
        const meta = getSessionMetadata(session.id);
        if (meta.assessment) {
          setAssessment(meta.assessment as AssessmentResult);
        }
        if (meta.preparedActions && meta.preparedActions.length > 0) {
          const pending = meta.preparedActions.find((a) => a.status === 'pending_approval');
          if (pending) {
            setPreparedAction(pending);
          }
        }

        // 2. Hydrate existing conversation answers / messages
        const answers = await getSessionAnswers(session.id);
        if (!isMounted) return;

        if (answers.length > 0) {
          const hydrated: Message[] = answers.map((ans) => ({
            id: ans.id,
            role: ans.role,
            content: ans.content,
            createdAt: new Date(ans.created_at),
          }));
          setMessages(hydrated);

          // If session was just created from Home input with only 1 user inquiry message, generate assistant reply
          if (hydrated.length === 1 && hydrated[0].role === 'user') {
            setIsTyping(true);
            const userText = hydrated[0].content;
            const isUrl = Boolean(userText.match(/https?:\/\//i));
            setProgressStatus(isUrl ? 'Reading webpage…' : 'Understanding inquiry…');

            executeAgentInquiry(userText, session.id, {
              opportunityContext: linkedOpp ? {
                title: linkedOpp.title,
                org: linkedOpp.org,
                category: linkedOpp.category,
                link: linkedOpp.link,
                description: linkedOpp.description,
                deadline: linkedOpp.deadline,
                requirements: linkedOpp.requirements,
              } : undefined,
              currentStage: session.current_stage,
            })
              .then((res) => {
                if (!isMounted) return;
                const assistantMsg: Message = {
                  id: (Date.now() + 1).toString(),
                  role: 'assistant',
                  content: res.responseMessage,
                  createdAt: new Date(),
                };
                setMessages((prev) => [...prev, assistantMsg]);
                appendSessionMessage(session.id, 'assistant', res.responseMessage);

                if (res.conversationTitle) {
                  setChatTitle(res.conversationTitle);
                }
                if (res.contentUnderstanding) {
                  setContentUnderstanding(res.contentUnderstanding);
                }
                if (res.artifacts && res.artifacts.length > 0) {
                  setArtifacts(res.artifacts);
                }
                if (res.suggestedActions) {
                  setCustomSuggestedActions(res.suggestedActions);
                }
                if (res.pendingApproval) {
                  setPreparedAction(res.pendingApproval);
                  setShowApprovalModal(true);
                }
                if (res.updatedOpportunity) {
                  setOpportunity((prev) => ({
                    ...prev,
                    ...res.updatedOpportunity,
                    id: prev?.id || session.id,
                    status: prev?.status || 'saved',
                    urgency: prev?.urgency || 'Medium',
                    daysLeft: prev?.daysLeft || 30,
                  } as Opportunity));
                }
              })
              .catch((err) => {
                if (!isMounted) return;
                console.warn('[ChatPage] executeAgentInquiry initial error:', err);
                const fallbackReply = `I've started your inquiry session for: **"${userText}"**.\n\nI can help you analyze the contents, answer questions, or explore next steps. What would you like to explore?`;
                const assistantMsg: Message = {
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
        } else {
          // Initial greeting if no messages yet
          const welcome = session.inquiry_query
            ? `I've started a dedicated CLNCH coaching session for your inquiry: **"${session.inquiry_query}"**.\n\nAsk me anything about requirements, eligibility, deadlines, or how to prepare.`
            : `I've loaded **${session.opportunity_title}**. Ask me anything about the requirements, your fit, or how to approach the application.`;

          const initialMsg: Message = {
            id: '1',
            role: 'assistant',
            content: welcome,
            createdAt: new Date(),
          };
          setMessages([initialMsg]);
          appendSessionMessage(session.id, 'assistant', welcome);
          return;
        }
      }

      // 3. Fallback: treat id as opportunity ID if not found as session
      const foundOpp = opportunities.find((o) => o.id === id);
      if (foundOpp) {
        setOpportunity(foundOpp);
        setChatTitle(`${foundOpp.org} — ${foundOpp.title}`);
        setStage('understand');

        // Create new session for this opportunity
        const newSession = await createConversationSession({
          title: `${foundOpp.org} — ${foundOpp.title}`,
          org: foundOpp.org,
          link: foundOpp.link,
          opportunityId: foundOpp.id,
          stage: 'understand',
        });
        if (!isMounted) return;
        setSessionId(newSession.id);

        const welcome = `I've loaded **${foundOpp.title}** from ${foundOpp.org}. Ask me anything about the requirements, your fit, or how to approach the application.`;
        const initialMsg: Message = {
          id: '1',
          role: 'assistant',
          content: welcome,
          createdAt: new Date(),
        };
        setMessages([initialMsg]);
        appendSessionMessage(newSession.id, 'assistant', welcome);
      } else {
        setChatTitle('New Inquiry');
        setOpportunity({
          id: id,
          title: 'General Opportunity Inquiry',
          org: 'CLNCH Research',
          category: 'fellowship',
          status: 'saved',
          urgency: 'Medium',
          daysLeft: 30,
        });
      }
    }

    loadConversation();

    return () => {
      isMounted = false;
    };
  }, [id, opportunities, oppLoading]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowDetail(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleDragMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
    dragStartX.current = e.clientX;
    dragStartWidth.current = detailWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [detailWidth]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const delta = dragStartX.current - e.clientX;
      const newWidth = Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, dragStartWidth.current + delta));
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

  const saveMessage = async (msg: Message) => {
    if (!sessionId) return;
    await appendSessionMessage(sessionId, msg.role, msg.content);
  };

  const handleAssess = async () => {
    if (assessing || !opportunity) return;
    setAssessing(true);
    setAssessError(null);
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

      if (sessionId) {
        saveSessionMetadata(sessionId, {
          assessment: result.assessment,
          stage: 'assess',
        });
        updateSessionStage(sessionId, 'assess');
      }

      const summaryMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `🎯 **CLNCH Eligibility & Fit Assessment Completed**\n\n**Rating:** ${result.assessment.fit_rating.toUpperCase()}\n\n${result.assessment.summary}\n\n**Key Matches:**\n${result.assessment.matching_criteria.map((m) => `• ${m}`).join('\n')}\n\n**Missing / Growth Areas:**\n${result.assessment.missing_criteria.map((m) => `• ${m}`).join('\n')}\n\n**Recommendations:**\n${result.assessment.recommendations.map((r) => `• ${r}`).join('\n')}`,
        createdAt: new Date(),
      };
      setMessages((prev) => [...prev, summaryMsg]);
      saveMessage(summaryMsg);
    } catch (err) {
      analytics.trackResearchEvent('fit_assessment_failed');
      analytics.trackError('fit_assessment', err);
      setAssessError(err instanceof Error ? err.message : 'Assessment failed');
    } finally {
      setAssessing(false);
    }
  };

  const handlePrepareStatusChange = async (newStatus: Opportunity['status']) => {
    if (!opportunity) return;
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
      if (sessionId) {
        saveSessionMetadata(sessionId, {
          preparedActions: [res.preparedAction],
          stage: 'prepare',
        });
        updateSessionStage(sessionId, 'prepare');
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
      if (sessionId) {
        saveSessionMetadata(sessionId, {
          preparedActions: [fallbackAction],
          stage: 'prepare',
        });
        updateSessionStage(sessionId, 'prepare');
      }
    }
  };

  const handleApproveAction = async (action: ClnchPreparedAction) => {
    if (!opportunity) return;
    setIsExecutingAction(true);
    try {
      if (action.actionType === 'status_change' && opportunity.id && opportunity.id !== 'demo') {
        const newStatus = (action.targetPayload?.newStatus as Opportunity['status']) || 'in_progress';
        updateOpportunity(opportunity.id, { status: newStatus });
        setOpportunity((prev) => (prev ? { ...prev, status: newStatus } : null));
        await supabase
          .from('opportunities')
          .update({ status: newStatus })
          .eq('id', opportunity.id);

        setStage('act');
        if (sessionId) {
          saveSessionMetadata(sessionId, {
            stage: 'act',
          });
          updateSessionStage(sessionId, 'act');
        }

        const confirmMsg: Message = {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: `✅ **Action Approved & Executed**: Status of "${opportunity.title}" updated to **${newStatus.toUpperCase()}**.`,
          createdAt: new Date(),
        };
        setMessages((prev) => [...prev, confirmMsg]);
        saveMessage(confirmMsg);
      }
      analytics.trackResearchEvent('action_approved', { action_type: action.actionType });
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

  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);

  const contextualActions = useMemo(() => {
    if (customSuggestedActions && customSuggestedActions.length > 0) {
      return customSuggestedActions;
    }
    return getContextualActions(opportunity, stage, !!assessment, contentUnderstanding);
  }, [opportunity, stage, assessment, contentUnderstanding, customSuggestedActions]);

  const executeDirectQuery = async (queryText: string) => {
    if (!queryText.trim() || isTyping) return;
    setError(null);
    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: queryText, createdAt: new Date() };
    setMessages((prev) => [...prev, userMsg]);
    setIsTyping(true);
    const isUrl = Boolean(queryText.match(/https?:\/\//i));
    setProgressStatus(isUrl ? 'Reading webpage…' : 'Analyzing context…');
    saveMessage(userMsg);
    const startedAt = Date.now();
    analytics.trackResearchEvent('agent_inquiry_started', {
      has_url: isUrl,
      stage,
      has_opportunity_context: Boolean(opportunity),
    });

    try {
      const conversationHistory = messages.map((m) => ({ role: m.role, content: m.content }));
      const res = await executeAgentInquiry(queryText, sessionId || undefined, {
        opportunityContext: opportunity ? {
          title: opportunity.title,
          org: opportunity.org,
          category: opportunity.category,
          deadline: opportunity.deadline,
          requirements: opportunity.requirements,
          description: opportunity.description,
          link: opportunity.link,
          award_value: opportunity.award_value,
          location: opportunity.location,
        } : undefined,
        conversationHistory,
        currentStage: stage,
      });

      analytics.trackResearchEvent('agent_inquiry_completed', {
        has_url: isUrl,
        latency_ms: Date.now() - startedAt,
        understanding_category: res.contentUnderstanding?.category,
        is_opportunity: res.contentUnderstanding?.isOpportunity,
        artifacts_count: res.artifacts?.length ?? 0,
        requires_approval: Boolean(res.pendingApproval),
      });

      const assistantMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: res.responseMessage,
        createdAt: new Date(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      saveMessage(assistantMsg);

      if (res.conversationTitle) {
        setChatTitle(res.conversationTitle);
      }
      if (res.contentUnderstanding) {
        setContentUnderstanding(res.contentUnderstanding);
      }
      if (res.artifacts && res.artifacts.length > 0) {
        setArtifacts((prev) => {
          const map = new Map(prev.map((a) => [a.id, a]));
          res.artifacts?.forEach((a) => map.set(a.id, a));
          return Array.from(map.values());
        });
      }
      if (res.suggestedActions) {
        setCustomSuggestedActions(res.suggestedActions);
      }
      if (res.pendingApproval) {
        setPreparedAction(res.pendingApproval);
        setShowApprovalModal(true);
      }
      if (res.updatedOpportunity) {
        setOpportunity((prev) => ({
          ...prev,
          ...res.updatedOpportunity,
          id: prev?.id || sessionId || 'opp',
          status: prev?.status || 'saved',
          urgency: prev?.urgency || 'Medium',
          daysLeft: prev?.daysLeft || 30,
        } as Opportunity));
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to get response';
      analytics.trackResearchEvent('agent_inquiry_failed', {
        has_url: isUrl,
        latency_ms: Date.now() - startedAt,
      });
      analytics.trackError('agent_inquiry', err);
      setError(errorMsg);
      const assistantMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `I ran into an issue: ${errorMsg}. Please try again.`,
        createdAt: new Date(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      saveMessage(assistantMsg);
    } finally {
      setIsTyping(false);
      setProgressStatus(null);
    }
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
      return;
    }
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isTyping || !opportunity) return;
    setInput('');
    await executeDirectQuery(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const handleCopy = (id: string, content: string) => {
    navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleShare = () => {
    setShowShareMenu(!showShareMenu);
  };

  const shareVia = (platform: string) => {
    const url = `${window.location.origin}/chat/${opportunity?.id ?? 'demo'}`;
    const text = `Check out my CLNCH coaching workspace for ${opportunity?.title ?? 'this opportunity'} at ${opportunity?.org ?? ''}`;
    let shareUrl = '';
    switch (platform) {
      case 'whatsapp':
        shareUrl = `https://wa.me/?text=${encodeURIComponent(text + ' ' + url)}`;
        break;
      case 'x':
        shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
        break;
      case 'linkedin':
        shareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
        break;
      case 'tiktok':
        shareUrl = `https://www.tiktok.com/`;
        break;
      case 'copy':
        navigator.clipboard.writeText(url);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2000);
        setShowShareMenu(false);
        return;
    }
    if (shareUrl) window.open(shareUrl, '_blank', 'width=600,height=500');
    analytics.trackResearchEvent('coach_shared', { platform });
    setShowShareMenu(false);
  };

  const handleInjectField = async (content: string) => {
    setIsInjecting(true);
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime) {
        chrome.runtime.sendMessage(
          { type: 'CLNCH_INJECT_TEXT', payload: { refinedText: content } },
          (response) => {
            if (response?.success) { setInjectComplete(true); setTimeout(() => setInjectComplete(false), 3000); }
          }
        );
      }
      window.postMessage({ type: 'CLNCH_INJECT_TEXT', payload: { refinedText: content } }, '*');
    } catch { /* extension unavailable */ }
    setIsInjecting(false);
  };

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
      } catch { /* ignore */ }
      recognitionRef.current = null;
    }
    setVoiceState('idle');
    setAudioLevels([]);
    setIsListening(false);
  }, []);

  const toggleMic = async () => {
    if (voiceState === 'listening') {
      stopVoice();
      return;
    }

    setVoiceError(null);
    const SR =
      (window as typeof window & { SpeechRecognition?: typeof globalThis.SpeechRecognition; webkitSpeechRecognition?: typeof globalThis.SpeechRecognition })
        .SpeechRecognition ??
      (window as typeof window & { webkitSpeechRecognition?: typeof globalThis.SpeechRecognition })
        .webkitSpeechRecognition;

    if (!SR) {
      setVoiceError('Speech recognition is not supported in this browser. Please use Chrome, Edge, or Safari.');
      setVoiceState('error');
      return;
    }

    try {
      // 1. Capture microphone audio stream for real-time waveform visualization
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
          // 5 discrete frequency bins mapped to 0..1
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

      // 2. Initialize Speech Recognition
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
          setVoiceError('Microphone permission was denied. Please allow microphone access in your browser settings to speak with CLNCH.');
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
      setIsListening(true);
    } catch (err: unknown) {
      const errorName = (err as { name?: string }).name;
      if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
        setVoiceError('Microphone access was denied in your browser settings. Please allow microphone access to speak with CLNCH.');
      } else {
        setVoiceError('Unable to access your microphone. Please check your audio input settings.');
      }
      setVoiceState('error');
      stopVoice();
    }
  };

  const toggleSpeakMessage = useCallback((msgId: string, content: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    if (speakingMessageId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMessageId(null);
      return;
    }

    window.speechSynthesis.cancel();
    // Clean markdown symbols for natural speech output
    const cleanText = content
      .replace(/[*#`_~\[\]]/g, '')
      .replace(/https?:\/\/\S+/g, 'link')
      .trim();

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.onend = () => setSpeakingMessageId(null);
    utterance.onerror = () => setSpeakingMessageId(null);

    window.speechSynthesis.speak(utterance);
    setSpeakingMessageId(msgId);
  }, [speakingMessageId]);

  const appendRefinement = (action: string) => {
    setInput(`[${action}]: `);
    inputRef.current?.focus();
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');

  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const newHeight = Math.min(ta.scrollHeight, 160);
    ta.style.height = `${newHeight}px`;
  }, [input]);

  if (oppLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-cream">
        <Loader2 className="w-6 h-6 animate-spin text-burnt-orange" />
      </div>
    );
  }

  if (!opportunity) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-cream gap-3">
        <AlertCircle className="w-8 h-8 text-slate" />
        <p className="text-sm text-slate">No opportunity found. Capture one from a URL first.</p>
        <button onClick={() => navigate('/found')} className="text-sm text-burnt-orange hover:underline">
          Go to Found page
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* Chat Column */}
      <div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden relative">
        <IllustratedBackground />
        {/* Breadcrumb */}
        <div className="h-[52px] bg-card-white border-b border-card-border flex items-center justify-between px-5 flex-shrink-0 relative z-10">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              onClick={() => navigate('/chats')}
              className="p-1.5 rounded-lg hover:bg-cream-fill transition-colors flex-shrink-0"
              title="Back to conversations"
            >
              <ArrowLeft className="w-4 h-4 text-slate" />
            </button>
            {isEditingTitle ? (
              <input
                ref={titleInputRef}
                value={chatTitle}
                onChange={(e) => setChatTitle(e.target.value)}
                onBlur={() => setIsEditingTitle(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setIsEditingTitle(false);
                  if (e.key === 'Escape') { setIsEditingTitle(false); setChatTitle(`${opportunity.org} — ${opportunity.title}`); }
                }}
                className="flex-1 text-sm font-semibold text-charcoal bg-cream-fill border border-card-border rounded-lg px-3 py-1 outline-none focus:ring-2 focus:ring-burnt-orange/20"
                autoFocus
              />
            ) : (
              <button
                onClick={() => { setIsEditingTitle(true); setTimeout(() => titleInputRef.current?.focus(), 0); }}
                className="text-sm font-semibold text-charcoal truncate hover:bg-cream-fill rounded-lg px-2 py-1 transition-colors text-left"
                title="Click to rename"
              >
                {chatTitle}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {/* Contextual Opportunity Actions: only appear when genuinely relevant */}
            {contentUnderstanding?.isOpportunity && (
              <button
                onClick={handleAssess}
                disabled={assessing}
                title="Assess eligibility & fit with CLNCH"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  assessment
                    ? 'bg-green-50 text-green-700 border border-green-200'
                    : 'bg-burnt-orange/10 text-burnt-orange hover:bg-burnt-orange/20 border border-burnt-orange/20'
                } disabled:opacity-50`}
              >
                {assessing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Assessing…</span>
                  </>
                ) : (
                  <>
                    <Target className="w-3.5 h-3.5" />
                    <span>{assessment ? `Fit: ${assessment.fit_rating.toUpperCase()}` : 'Assess Fit'}</span>
                  </>
                )}
              </button>
            )}

            {/* Artifacts & Context drawer toggle */}
            <button
              onClick={() => setShowDetail((v) => !v)}
              title="Artifacts and context"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                showDetail
                  ? 'bg-burnt-orange text-white shadow-2xs'
                  : 'bg-card-white border border-card-border text-charcoal hover:bg-cream-fill'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              <span>Artifacts</span>
              {artifacts.length > 0 && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    showDetail ? 'bg-white/20 text-white' : 'bg-burnt-orange/10 text-burnt-orange'
                  }`}
                >
                  {artifacts.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Message Timeline */}
        <div
          data-ph-mask="true"
          className="flex-1 overflow-y-auto scrollbar-thin px-6 py-5 space-y-5 relative z-10 ph-no-capture"
        >
          {opportunity?.link && (
            <div className="mb-2 max-w-3xl">
              <WebPreviewCard
                url={opportunity.link}
                title={opportunity.title}
                org={opportunity.org}
                category={opportunity.category}
                description={opportunity.description}
                deadline={opportunity.deadline}
                award_value={opportunity.award_value}
                location={opportunity.location}
                requirements={opportunity.requirements}
              />
            </div>
          )}

          {messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              msg={msg}
              copied={copiedId === msg.id}
              onCopy={() => handleCopy(msg.id, msg.content)}
              isSpeaking={speakingMessageId === msg.id}
              onToggleSpeak={() => toggleSpeakMessage(msg.id, msg.content)}
            />
          ))}

          {isTyping && (
            <div className="flex items-center gap-3">
              <div className="w-7 h-7 bg-gradient-to-br from-burnt-orange to-orange-400 rounded-full flex items-center justify-center flex-shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-white" />
              </div>
              <div className="bg-card-white border border-card-border rounded-2xl px-4 py-2.5 flex items-center gap-3">
                <div className="flex gap-1 items-center">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-slate/40 animate-bounce"
                      style={{ animationDelay: `${i * 150}ms` }}
                    />
                  ))}
                </div>
                <span className="text-xs text-slate font-medium">
                  {progressStatus || 'Analyzing context…'}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 text-xs text-red-600 px-2">
              <AlertCircle className="w-3.5 h-3.5" />
              {error}
            </div>
          )}

          {!isTyping && lastAssistant && contextualActions.length > 0 && (
            <div className="pl-10 pt-1 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate uppercase tracking-wider">
                  Suggested Next Actions
                </span>
                <button
                  onClick={() => appendRefinement('Refine further')}
                  className="text-[11px] text-burnt-orange hover:underline font-medium flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refine prompt</span>
                </button>
              </div>
              <ContextualActionsBar
                actions={contextualActions}
                onActionClick={handleContextualAction}
                loadingActionId={loadingActionId}
                disabled={isTyping}
              />
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input Bar */}
        <div className="flex-shrink-0 border-t border-card-border bg-card-white px-5 py-3 relative z-10">
          {/* Live Voice Indicator & Real-Time Waveform */}
          <LiveVoiceVisualizer
            voiceState={voiceState}
            audioLevels={audioLevels}
            errorMessage={voiceError}
            onStop={stopVoice}
            onClearError={() => setVoiceError(null)}
          />

          <div className="flex items-end gap-3 bg-cream border border-card-border rounded-xl px-3 py-2.5 focus-within:ring-2 focus-within:ring-burnt-orange/20 focus-within:border-burnt-orange/30 transition-all">
            <button
              onClick={toggleMic}
              type="button"
              title={voiceState === 'listening' ? 'Stop voice recording' : 'Speak with CLNCH'}
              className={`p-1.5 rounded-lg flex-shrink-0 transition-colors ${
                voiceState === 'listening'
                  ? 'bg-red-100 text-red-600 animate-pulse'
                  : 'text-slate hover:bg-cream-fill hover:text-burnt-orange'
              }`}
            >
              {voiceState === 'listening' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask an open question, explore context, or continue this task..."
              rows={1}
              className="flex-1 bg-transparent text-sm text-charcoal placeholder:text-slate/50 resize-none focus:outline-none leading-relaxed min-h-[24px]"
              style={{ maxHeight: 160, overflowY: 'auto' }}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || isTyping}
              className="p-1.5 rounded-lg bg-burnt-orange text-white flex-shrink-0 hover:bg-burnt-orange/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-slate/50 text-center mt-1.5">
            Press Enter to send · Shift+Enter for new line · Click mic to speak
          </p>
        </div>
      </div>

      {/* Draggable splitter + Artifacts & Context Panel */}
      {showDetail && (
        <>
          <div
            onMouseDown={handleDragMouseDown}
            className="w-2 flex-shrink-0 cursor-col-resize transition-colors flex items-center justify-center group bg-card-border hover:bg-burnt-orange/30"
          >
            <div className="w-6 h-10 rounded-full bg-card-white border border-card-border shadow-sm flex items-center justify-center cursor-col-resize group-hover:border-burnt-orange/40 group-hover:shadow-md transition-all">
              <svg className="w-3 h-3 text-slate/50 group-hover:text-burnt-orange transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="19" r="1"/></svg>
            </div>
          </div>

          <ArtifactsPanel
            artifacts={artifacts}
            contentUnderstanding={contentUnderstanding}
            opportunity={opportunity}
            assessment={assessment}
            activeUrl={opportunity?.link}
            onClose={() => setShowDetail(false)}
            panelWidth={detailWidth}
            onWidthChange={setDetailWidth}
            onActionTrigger={(q) => executeDirectQuery(q)}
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
    </div>
  );
}

function MessageBubble({
  msg,
  copied,
  onCopy,
  isSpeaking,
  onToggleSpeak,
}: {
  msg: Message;
  copied: boolean;
  onCopy: () => void;
  isSpeaking?: boolean;
  onToggleSpeak?: () => void;
  key?: any;
}) {
  const isUser = msg.role === 'user';
  const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;

  return (
    <div className={`flex gap-3 group ${isUser ? 'flex-row-reverse' : ''}`}>
      {!isUser && (
        <div className="w-7 h-7 bg-burnt-orange text-white rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 shadow-2xs">
          <Sparkles className="w-3.5 h-3.5 text-white" />
        </div>
      )}
      <div className={`relative max-w-[80%] ${isUser ? 'ml-auto' : ''}`}>
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser ? 'bg-card-white border border-card-border text-charcoal' : 'bg-cream-fill text-charcoal'
        }`}>
          <RichMessageContent content={msg.content} role={msg.role} />
        </div>
        <div className={`flex items-center gap-2 mt-1 ${isUser ? 'justify-end' : ''}`}>
          <span className="text-xs text-slate/50">{formatTime(msg.createdAt)}</span>
          {!isUser && hasTts && onToggleSpeak && (
            <button
              onClick={onToggleSpeak}
              className={`p-1 rounded text-slate/50 hover:text-burnt-orange hover:bg-cream-fill transition-colors ${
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
          <button onClick={onCopy} className="opacity-0 group-hover:opacity-100 transition-opacity text-slate/50 hover:text-slate">
            {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
