import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  type ClipboardEvent,
  type ChangeEvent,
  type MouseEvent,
} from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  MessageSquare,
  Plus,
  Search,
  Maximize2,
  Minimize2,
  ExternalLink,
  Send,
  Sparkles,
  Mic,
  MicOff,
  Square,
  Check,
  MoreVertical,
  Pin,
  Edit2,
  Archive,
  ArchiveRestore,
  Trash2,
  AlertTriangle,
  AlertCircle,
  X,
  RotateCw,
  Paperclip,
  Sliders,
  Image as ImageIcon,
} from 'lucide-react';
import { supabase } from '../services/supabase';
import { type ApplicationSession } from '../types';
import {
  getConversationSession,
  getSessionAnswers,
  appendSessionMessage,
  createConversationSession,
  updateSessionTitle,
  updateSessionStatus,
  deleteConversationSession,
  getPinnedSessionIds,
  togglePinSessionId,
  generateInquiryTitle,
} from '../services/sessionService';
import { executeAgentInquiry } from '../services/intelligenceService';
import { useMemory } from '../context/MemoryContext';
import RichMessageContent from '../components/RichMessageContent';
import IllustratedBackground from '../components/IllustratedBackground';
import WorkingIndicator from '../components/WorkingIndicator';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: Date;
  isError?: boolean;
  attachments?: { name: string; previewUrl?: string }[];
}

interface AttachmentItem {
  id: string;
  name: string;
  size: number;
  type: string;
  previewUrl: string;
  base64: string;
}

interface SuggestionChip {
  id: string;
  label: string;
  prompt: string;
}

const SUGGESTION_POOL: SuggestionChip[] = [
  {
    id: 'explain-link',
    label: 'Explain this link',
    prompt: 'Explain this link, its key requirements, and what I should know: ',
  },
  {
    id: 'compare-options',
    label: 'Compare two options',
    prompt: 'Compare these two options side by side (pros, cons, eligibility, and deadlines): ',
  },
  {
    id: 'plan-week',
    label: 'Help me plan my week',
    prompt: 'Help me plan my weekly schedule and prioritize key application milestones: ',
  },
  {
    id: 'check-eligibility',
    label: 'Check my eligibility',
    prompt: 'Based on my background and goals, check if I meet the criteria for: ',
  },
  {
    id: 'draft-intro',
    label: 'Draft an introduction',
    prompt: 'Draft a concise, compelling introduction highlighting my relevant experience for: ',
  },
  {
    id: 'summarize-page',
    label: 'Summarize key details',
    prompt: 'Summarize the key deadlines, funding amounts, and criteria for: ',
  },
  {
    id: 'find-opportunities',
    label: 'Find similar opportunities',
    prompt: 'Find similar programs, grants, or fellowships matching my background in: ',
  },
  {
    id: 'interview-prep',
    label: 'Prepare interview answers',
    prompt: 'Help me prepare strong talking points and answers for an upcoming interview with: ',
  },
  {
    id: 'breakdown-steps',
    label: 'Break down next steps',
    prompt: 'Break down the immediate next steps and a checklist for: ',
  },
  {
    id: 'evaluate-fit',
    label: 'Evaluate profile fit',
    prompt: 'Evaluate how well this opportunity matches my saved profile and skills: ',
  },
  {
    id: 'deadline-risks',
    label: 'Spot timeline risks',
    prompt: 'Identify any upcoming deadlines, prerequisite requirements, or timeline risks for: ',
  },
  {
    id: 'refine-statement',
    label: 'Refine my statement',
    prompt: 'Review and refine my personal statement draft for clarity and impact: ',
  },
];

export default function ChatsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSessionIdFromUrl = searchParams.get('id');
  const { memories } = useMemory();

  // History list state
  const [sessions, setSessions] = useState<ApplicationSession[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => getPinnedSessionIds());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');

  // Active selection & creation state
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(activeSessionIdFromUrl || null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  // Split-pane ruler state
  const [splitWidth, setSplitWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('clnch_chats_split_width');
      return saved ? parseInt(saved, 10) : 340;
    } catch {
      return 340;
    }
  });
  const [isDragging, setIsDragging] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  // Active chat state
  const [currentSession, setCurrentSession] = useState<ApplicationSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);

  // Unsent draft preservation across conversation switches
  const draftMapRef = useRef<Record<string, string>>({});

  // Unified composer attachments & backend configuration
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Context control panel state
  const [isContextOpen, setIsContextOpen] = useState(false);
  const [includeProfileContext, setIncludeProfileContext] = useState(true);
  const [includeMemoryContext, setIncludeMemoryContext] = useState(true);
  const contextControlRef = useRef<HTMLDivElement>(null);

  // Audio dictation state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [audioError, setAudioError] = useState<string | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);
  const accumulatedTranscriptRef = useRef<string>('');
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Real operation status & cancellation refs
  const [workingLabel, setWorkingLabel] = useState<string>('Preparing your response');
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastFailedRequestRef = useRef<{ text: string; attachments: AttachmentItem[] } | null>(null);

  // Suggestion rotation state
  const [suggestionOffset, setSuggestionOffset] = useState(0);

  // Menu, Rename & Delete Modal states
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [sessionToDelete, setSessionToDelete] = useState<ApplicationSession | null>(null);
  const [isHeaderRenaming, setIsHeaderRenaming] = useState(false);
  const [headerRenameText, setHeaderRenameText] = useState('');

  // Touch long press state
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // 1. Initial health & backend configuration check
  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        setGeminiConfigured(Boolean(data.geminiConfigured));
      })
      .catch(() => {
        setGeminiConfigured(false);
      });
  }, []);

  // 2. Load conversations list on mount
  useEffect(() => {
    loadSessions();
  }, []);

  const loadSessions = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from('application_sessions')
        .select('*')
        .order('last_active_at', { ascending: false })
        .limit(80);

      if (error) {
        throw new Error(error.message);
      }

      const list = data ?? [];
      setSessions(list);

      // If active ID was in URL and exists in list, select it
      if (activeSessionIdFromUrl && list.some((s) => s.id === activeSessionIdFromUrl)) {
        setSelectedSessionId(activeSessionIdFromUrl);
        setIsCreatingNew(false);
      } else if (list.length === 0) {
        // If the user has no conversations, open the fresh composer automatically
        setIsCreatingNew(true);
      }
    } catch (err: unknown) {
      console.warn('[CLNCH Chats] Failed to load sessions:', err);
      setLoadError(err instanceof Error ? err.message : 'Unable to load conversations.');
    } finally {
      setLoading(false);
    }
  };

  // Close context popover and action menu on outside clicks
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-inquiry-menu]')) {
        setMenuOpenId(null);
      }
      if (contextControlRef.current && !contextControlRef.current.contains(target)) {
        setIsContextOpen(false);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  // Sync active session selection to currentSession & load messages
  useEffect(() => {
    if (!selectedSessionId) {
      setCurrentSession(null);
      setMessages([]);
      return;
    }

    let isMounted = true;
    async function fetchSession() {
      const sess = await getConversationSession(selectedSessionId!);
      if (!isMounted) return;
      if (sess) {
        setCurrentSession(sess);
        setHeaderRenameText(sess.opportunity_title);
        const answers = await getSessionAnswers(selectedSessionId!);
        if (!isMounted) return;

        const mapped: ChatMessage[] = (answers || []).map((ans, idx) => ({
          id: ans.id || `msg-${idx}`,
          role: (ans.role as 'user' | 'assistant') || 'assistant',
          content: ans.content || ans.refined_answer || ans.raw_answer || '',
          createdAt: ans.created_at ? new Date(ans.created_at) : new Date(),
        }));

        setMessages(mapped);
      } else {
        // If session not found, reset
        setCurrentSession(null);
        setSelectedSessionId(null);
      }
    }
    fetchSession();

    return () => {
      isMounted = false;
    };
  }, [selectedSessionId]);

  // Keep URL in sync with selection
  useEffect(() => {
    if (selectedSessionId) {
      setSearchParams({ id: selectedSessionId }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  }, [selectedSessionId, setSearchParams]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // Mouse drag handler for the ruler divider
  const handleMouseDown = useCallback((e: MouseEvent<any>) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const newWidth = e.clientX - rect.left;
      const clamped = Math.max(260, Math.min(newWidth, 540));
      setSplitWidth(clamped);
      try {
        localStorage.setItem('clnch_chats_split_width', clamped.toString());
      } catch {
        // ignore
      }
    };

    const handleMouseUp = () => {
      if (isDragging) setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // Safe draft switching: preserve text before changing selection
  const switchConversation = (newSessionId: string | null, startNew = false) => {
    // 1. Save current draft for active key
    const currentKey = selectedSessionId || 'new';
    draftMapRef.current[currentKey] = inputText;

    // 2. Change selection
    setSelectedSessionId(newSessionId);
    setIsCreatingNew(startNew);

    // 3. Restore draft for target key
    const targetKey = newSessionId || 'new';
    setInputText(draftMapRef.current[targetKey] || '');
    setAttachments([]);
    setAttachmentError(null);
    setAudioError(null);
  };

  // Both "New" and "Start New Inquiry" clear active selection and open a fresh composer
  const handleStartFreshInquiry = () => {
    switchConversation(null, true);
  };

  // Selecting a conversation from the list
  const handleSelectSession = (id: string) => {
    if (renamingSessionId === id) return;
    switchConversation(id, false);
  };

  // File validation and screenshot attachment
  const validateAndAddFile = (file: File) => {
    setAttachmentError(null);
    if (!file.type.startsWith('image/')) {
      setAttachmentError('Only screenshot images (PNG, JPG, WebP) are supported.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setAttachmentError('Screenshot size exceeds the 10MB limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setAttachments((prev) => [
        ...prev,
        {
          id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          name: file.name || `screenshot-${Date.now()}.png`,
          size: file.size,
          type: file.type || 'image/png',
          previewUrl: dataUrl,
          base64: dataUrl,
        },
      ]);
    };
    reader.onerror = () => {
      setAttachmentError('Failed to read image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      Array.from(files).forEach(validateAndAddFile);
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
        if (file) {
          validateAndAddFile(file);
        }
      }
    }
    if (foundImage) {
      e.preventDefault();
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  // Audio recording & transcription
  const startRecording = async () => {
    setAudioError(null);
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec && !navigator.mediaDevices?.getUserMedia) {
      setAudioError(
        'Speech recognition is not supported in this browser environment. Setup required.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
    } catch (err: any) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setAudioError(
          'Microphone permission was denied. Please allow microphone access in your browser.'
        );
      } else {
        setAudioError(`Microphone access error: ${err.message || String(err)}`);
      }
      return;
    }

    if (SpeechRec) {
      try {
        const recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        let finalized = '';
        recognition.onresult = (event: any) => {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              finalized += event.results[i][0].transcript + ' ';
            } else {
              interim += event.results[i][0].transcript;
            }
          }
          accumulatedTranscriptRef.current = (finalized + interim).trim();
          setLiveTranscript(accumulatedTranscriptRef.current);
        };

        recognition.onerror = (event: any) => {
          if (event.error !== 'no-speech') {
            setAudioError(`Speech recognition notice: ${event.error}`);
          }
        };

        recognition.start();
        recognitionRef.current = recognition;
        accumulatedTranscriptRef.current = '';
        setLiveTranscript('');
        setIsRecording(true);
        setRecordingSeconds(0);

        timerIntervalRef.current = setInterval(() => {
          setRecordingSeconds((sec) => sec + 1);
        }, 1000);
      } catch (err: any) {
        setAudioError(`Failed to initialize speech recognition: ${err.message || String(err)}`);
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      }
    } else {
      setAudioError(
        'Setup required: Native SpeechRecognition is not supported in this browser. Please use Chrome, Edge, or Safari.'
      );
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    }
  };

  const stopRecording = (applyTranscript: boolean) => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    setIsRecording(false);
    setRecordingSeconds(0);

    if (applyTranscript && accumulatedTranscriptRef.current) {
      setIsTranscribing(true);
      const transcript = accumulatedTranscriptRef.current.trim();
      setTimeout(() => {
        if (transcript) {
          setInputText((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        }
        accumulatedTranscriptRef.current = '';
        setLiveTranscript('');
        setIsTranscribing(false);
      }, 300);
    } else {
      accumulatedTranscriptRef.current = '';
      setLiveTranscript('');
      setIsTranscribing(false);
    }
  };

  // Suggestion rotation and safe application
  const currentSuggestions = useMemo(() => {
    const list: SuggestionChip[] = [];
    for (let i = 0; i < 3; i++) {
      const idx = (suggestionOffset + i) % SUGGESTION_POOL.length;
      list.push(SUGGESTION_POOL[idx]);
    }
    return list;
  }, [suggestionOffset]);

  const handleRotateSuggestions = () => {
    // Rotates suggestions from varied pool without altering user draft
    setSuggestionOffset((prev) => (prev + 3) % SUGGESTION_POOL.length);
  };

  const handleApplySuggestion = (prompt: string) => {
    if (inputText.trim()) {
      const confirmReplace = window.confirm(
        'Replace your current draft with this suggestion prompt?'
      );
      if (!confirmReplace) return;
    }
    setInputText(prompt);
  };

  // Stop currently running inquiry
  const handleStopInquiry = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setSending(false);
  };

  // Retry last failed request
  const handleRetryLastFailed = () => {
    if (!lastFailedRequestRef.current) return;
    const { text, attachments: atts } = lastFailedRequestRef.current;
    handleSendMessage(text, atts);
  };

  // Send message handler (creates session on first prompt if needed)
  const handleSendMessage = async (customText?: string, customAttachments?: AttachmentItem[]) => {
    const text = customText !== undefined ? customText.trim() : inputText.trim();
    const attachedToSend = customAttachments !== undefined ? customAttachments : [...attachments];

    if ((!text && attachedToSend.length === 0) || sending) return;

    // Determine genuine operation label
    let opLabel = 'Preparing your response';
    if (attachedToSend.length > 0) {
      opLabel = attachedToSend.length === 1 ? 'Reading your attachment' : 'Reading your attachments';
    } else if (text.match(/https?:\/\/[^\s]+/i)) {
      opLabel = 'Searching sources';
    }
    setWorkingLabel(opLabel);

    // Record for retry in case of failure
    lastFailedRequestRef.current = { text, attachments: attachedToSend };

    const textToSend = text || (attachedToSend.length > 0 ? 'Analyzed attached screenshot.' : '');

    if (customText === undefined) {
      setInputText('');
      setAttachments([]);
      draftMapRef.current[selectedSessionId || 'new'] = '';
    }
    setSending(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let activeId = selectedSessionId;
    let activeSess = currentSession;

    // Create session on first message if in fresh workspace
    if (!activeId || !activeSess) {
      const generatedTitle = generateInquiryTitle(textToSend);
      const newSess = await createConversationSession({
        title: generatedTitle,
        initialMessage: textToSend,
        link: window.location.origin,
      });

      if (newSess) {
        activeId = newSess.id;
        activeSess = newSess;
        setSelectedSessionId(newSess.id);
        setCurrentSession(newSess);
        setIsCreatingNew(false);
        setHeaderRenameText(newSess.opportunity_title);
        setSessions((prev) => [newSess, ...prev]);
      }
    }

    if (!activeId) {
      setSending(false);
      abortControllerRef.current = null;
      return;
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: textToSend,
      createdAt: new Date(),
      attachments: attachedToSend.map((a) => ({ name: a.name, previewUrl: a.previewUrl })),
    };
    setMessages((prev) => [...prev, userMsg]);
    await appendSessionMessage(activeId, 'user', textToSend);

    try {
      const contextParams: Record<string, unknown> = {
        includeProfileContext,
        includeMemoryContext,
      };

      if (attachedToSend.length > 0) {
        contextParams.attachments = attachedToSend.map((a) => ({
          name: a.name,
          type: a.type,
          size: a.size,
          dataUrl: a.base64,
        }));
      }

      const response = await executeAgentInquiry(textToSend, activeId, {
        opportunityContext: activeSess
          ? {
              id: activeSess.opportunity_id,
              title: activeSess.opportunity_title,
              sourceUrl: activeSess.opportunity_link,
            }
          : undefined,
        conversationHistory: messages.map((m) => ({ role: m.role, content: m.content })),
        parameters: contextParams,
        signal: controller.signal,
      });

      if (response && response.responseMessage) {
        lastFailedRequestRef.current = null;
        const asstMsg: ChatMessage = {
          id: `asst-${Date.now()}`,
          role: 'assistant',
          content: response.responseMessage,
          createdAt: new Date(),
        };
        setMessages((prev) => [...prev, asstMsg]);
        await appendSessionMessage(activeId, 'assistant', response.responseMessage);
      } else {
        throw new Error('No response returned from CLNCH AI agent.');
      }
    } catch (err: unknown) {
      if ((err as any)?.name === 'AbortError') {
        const cancelMsg: ChatMessage = {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: 'Inquiry stopped by user.',
          createdAt: new Date(),
          isError: true,
        };
        setMessages((prev) => [...prev, cancelMsg]);
      } else {
        const errorMessage =
          err instanceof Error
            ? err.message
            : 'Unable to connect to CLNCH AI agent. Please check your network connection or API configuration.';

        const errorMsg: ChatMessage = {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: errorMessage,
          createdAt: new Date(),
          isError: true,
        };
        setMessages((prev) => [...prev, errorMsg]);
        await appendSessionMessage(activeId, 'assistant', errorMsg.content);
      }
    } finally {
      setSending(false);
      abortControllerRef.current = null;
    }
  };

  // Touch long press handlers
  const handleTouchStart = (sessionId: string) => {
    longPressTimerRef.current = setTimeout(() => {
      setMenuOpenId(sessionId);
    }, 500);
  };

  const handleTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Pin / Unpin
  const handleTogglePin = (e: MouseEvent<any>, id: string) => {
    e.stopPropagation();
    const updated = togglePinSessionId(id);
    setPinnedIds(updated);
    setMenuOpenId(null);
  };

  // Rename commit
  const handleCommitRename = async (sessionId: string) => {
    if (!renameText.trim()) {
      setRenamingSessionId(null);
      return;
    }
    const success = await updateSessionTitle(sessionId, renameText.trim());
    if (success) {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, opportunity_title: renameText.trim() } : s))
      );
      if (currentSession?.id === sessionId) {
        setCurrentSession((prev) =>
          prev ? { ...prev, opportunity_title: renameText.trim() } : null
        );
        setHeaderRenameText(renameText.trim());
      }
    }
    setRenamingSessionId(null);
    setMenuOpenId(null);
  };

  // Header inline rename
  const handleCommitHeaderRename = async () => {
    if (!currentSession || !headerRenameText.trim()) {
      setIsHeaderRenaming(false);
      return;
    }
    const title = headerRenameText.trim();
    const success = await updateSessionTitle(currentSession.id, title);
    if (success) {
      setCurrentSession((prev) => (prev ? { ...prev, opportunity_title: title } : null));
      setSessions((prev) =>
        prev.map((s) => (s.id === currentSession.id ? { ...s, opportunity_title: title } : s))
      );
    }
    setIsHeaderRenaming(false);
  };

  // Archive / Unarchive
  const handleToggleArchive = async (e: MouseEvent<any>, session: ApplicationSession) => {
    e.stopPropagation();
    const newStatus = session.status === 'archived' ? 'active' : 'archived';
    const success = await updateSessionStatus(session.id, newStatus);
    if (success) {
      setSessions((prev) =>
        prev.map((s) => (s.id === session.id ? { ...s, status: newStatus } : s))
      );
      if (currentSession?.id === session.id) {
        setCurrentSession((prev) => (prev ? { ...prev, status: newStatus } : null));
      }
    }
    setMenuOpenId(null);
  };

  // Delete
  const handlePromptDelete = (e: MouseEvent<any>, session: ApplicationSession) => {
    e.stopPropagation();
    setSessionToDelete(session);
    setMenuOpenId(null);
  };

  const handleConfirmDelete = async () => {
    if (!sessionToDelete) return;
    const targetId = sessionToDelete.id;
    const success = await deleteConversationSession(targetId);
    if (success) {
      setSessions((prev) => prev.filter((s) => s.id !== targetId));
      if (selectedSessionId === targetId) {
        // Return to fresh inquiry
        handleStartFreshInquiry();
      }
    }
    setSessionToDelete(null);
  };

  // Filter and sort sessions
  const filteredSessions = useMemo(() => {
    return sessions
      .filter((s) => {
        if (statusFilter === 'active' && s.status === 'archived') return false;
        if (statusFilter === 'archived' && s.status !== 'archived') return false;
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          s.opportunity_title.toLowerCase().includes(q) ||
          (s.last_message_preview || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aPinned = pinnedIds.includes(a.id);
        const bPinned = pinnedIds.includes(b.id);
        if (aPinned && !bPinned) return -1;
        if (!aPinned && bPinned) return 1;
        return new Date(b.last_active_at).getTime() - new Date(a.last_active_at).getTime();
      });
  }, [sessions, statusFilter, searchQuery, pinnedIds]);

  const activeContextCount =
    (includeProfileContext ? 1 : 0) + (includeMemoryContext ? memories.length : 0);

  return (
    <div ref={containerRef} className="flex h-full w-full overflow-hidden bg-cream select-text">
      {/* Hidden file input for screenshot attachments */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* ── PANEL 2: Conversation List ── */}
      {!isExpanded && (
        <div
          style={{ width: `${splitWidth}px` }}
          className="flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden transition-all duration-75 relative z-10"
        >
          {/* Header */}
          <div className="p-3.5 border-b border-card-border flex-shrink-0">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-burnt-orange" />
                <h1 className="text-sm font-bold text-charcoal tracking-tight">Inquiries & Chats</h1>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-cream text-slate border border-card-border/60">
                  {sessions.length}
                </span>
              </div>
              <button
                type="button"
                onClick={handleStartFreshInquiry}
                title="Start a new inquiry"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-burnt-orange text-white hover:bg-burnt-orange/90 transition-all shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            </div>

            {/* Search */}
            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search conversations..."
                className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
              />
            </div>

            {/* Status Segmented Tabs */}
            <div className="flex items-center gap-1 p-0.5 bg-cream rounded-lg text-[11px] font-medium text-slate">
              {(['all', 'active', 'archived'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`flex-1 py-1 rounded-md capitalize transition-colors ${
                    statusFilter === st
                      ? 'bg-card-white text-charcoal shadow-xs font-semibold'
                      : 'hover:text-charcoal'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Sessions List */}
          <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
            {loading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="p-3 rounded-xl bg-cream/60 animate-pulse space-y-2">
                    <div className="h-3 bg-card-border/80 rounded w-3/4" />
                    <div className="h-2.5 bg-card-border/50 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div className="p-6 text-center text-xs text-slate">
                <AlertCircle className="w-5 h-5 text-red-500 mx-auto mb-2" />
                <p className="font-semibold text-charcoal">Unable to load conversations</p>
                <p className="text-slate/70 mt-1 line-clamp-2">{loadError}</p>
                <button
                  type="button"
                  onClick={loadSessions}
                  className="mt-3 px-3 py-1.5 bg-cream border border-card-border rounded-lg text-xs font-semibold text-charcoal hover:bg-card-white transition-colors"
                >
                  Retry
                </button>
              </div>
            ) : filteredSessions.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate">
                {statusFilter === 'archived'
                  ? 'No archived conversations.'
                  : searchQuery
                  ? `No conversations match "${searchQuery}".`
                  : 'No conversations yet. Start a new one with the New button.'}
              </div>
            ) : (
              filteredSessions.map((sess) => {
                const isSelected = sess.id === selectedSessionId && !isCreatingNew;
                const isPinned = pinnedIds.includes(sess.id);
                const isRenamingThis = renamingSessionId === sess.id;
                const isMenuOpen = menuOpenId === sess.id;
                const dateStr = new Date(sess.last_active_at).toLocaleDateString([], {
                  month: 'short',
                  day: 'numeric',
                });

                return (
                  <div
                    key={sess.id}
                    onClick={() => handleSelectSession(sess.id)}
                    onTouchStart={() => handleTouchStart(sess.id)}
                    onTouchEnd={handleTouchEnd}
                    className={`p-3.5 cursor-pointer transition-colors relative group text-left ${
                      isSelected
                        ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                        : 'hover:bg-cream-fill'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        {isRenamingThis ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleCommitRename(sess.id);
                                if (e.key === 'Escape') setRenamingSessionId(null);
                              }}
                              autoFocus
                              className="w-full bg-card-white border border-burnt-orange rounded px-1.5 py-0.5 text-xs text-charcoal focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleCommitRename(sess.id)}
                              className="p-1 text-green-600 hover:bg-green-50 rounded"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingSessionId(null)}
                              className="p-1 text-slate hover:bg-cream rounded"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isPinned && (
                              <Pin className="w-3 h-3 text-burnt-orange flex-shrink-0 fill-burnt-orange" />
                            )}
                            <span className="text-xs font-semibold text-charcoal truncate">
                              {sess.opportunity_title}
                            </span>
                          </div>
                        )}
                        <p className="text-[11px] text-slate/80 line-clamp-1 mt-0.5">
                          {sess.last_message_preview || 'No messages yet'}
                        </p>
                      </div>

                      {/* Right metadata & Three-dot menu button */}
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <span className="text-[10px] text-slate/50">{dateStr}</span>
                        <div className="relative" data-inquiry-menu>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuOpenId(isMenuOpen ? null : sess.id);
                            }}
                            className={`p-1 rounded-md text-slate hover:text-charcoal hover:bg-cream transition-colors ${
                              isMenuOpen ? 'bg-cream text-charcoal' : 'opacity-60 group-hover:opacity-100'
                            }`}
                            title="Conversation actions"
                            aria-haspopup="true"
                            aria-expanded={isMenuOpen}
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          {/* Action Dropdown Menu */}
                          {isMenuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-full mt-1 w-36 bg-card-white border border-card-border rounded-xl shadow-lg z-30 py-1 text-xs animate-fade-in"
                            >
                              <button
                                type="button"
                                onClick={(e) => handleTogglePin(e, sess.id)}
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-cream text-charcoal text-left"
                              >
                                <Pin className="w-3.5 h-3.5 text-burnt-orange" />
                                <span>{isPinned ? 'Unpin' : 'Pin to top'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRenamingSessionId(sess.id);
                                  setRenameText(sess.opportunity_title);
                                  setMenuOpenId(null);
                                }}
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-cream text-charcoal text-left"
                              >
                                <Edit2 className="w-3.5 h-3.5 text-slate" />
                                <span>Rename</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleToggleArchive(e, sess)}
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-cream text-charcoal text-left"
                              >
                                {sess.status === 'archived' ? (
                                  <>
                                    <ArchiveRestore className="w-3.5 h-3.5 text-slate" />
                                    <span>Unarchive</span>
                                  </>
                                ) : (
                                  <>
                                    <Archive className="w-3.5 h-3.5 text-slate" />
                                    <span>Archive</span>
                                  </>
                                )}
                              </button>
                              <div className="my-1 border-t border-card-border/60" />
                              <button
                                type="button"
                                onClick={(e) => handlePromptDelete(e, sess)}
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-red-50 text-red-600 text-left"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ── DRAGGABLE DIVIDER (RULER) ── */}
      {!isExpanded && (
        <div
          onMouseDown={handleMouseDown}
          className={`w-1.5 hover:w-2 transition-all bg-card-border hover:bg-burnt-orange/50 cursor-col-resize flex-shrink-0 flex items-center justify-center group ${
            isDragging ? 'bg-burnt-orange w-2' : ''
          }`}
          title="Drag to resize chat view"
        >
          <div className="h-8 w-0.5 rounded-full bg-slate/30 group-hover:bg-white" />
        </div>
      )}

      {/* ── PANEL 3: Right Workspace ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden relative">
        <IllustratedBackground />

        {/* CASE 1: Existing Conversation Selected */}
        {selectedSessionId && currentSession && !isCreatingNew ? (
          <>
            {/* Header */}
            <div className="h-[56px] px-6 bg-card-white border-b border-card-border flex items-center justify-between flex-shrink-0 relative z-10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {isHeaderRenaming ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={headerRenameText}
                          onChange={(e) => setHeaderRenameText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCommitHeaderRename();
                            if (e.key === 'Escape') setIsHeaderRenaming(false);
                          }}
                          autoFocus
                          className="bg-cream border border-burnt-orange rounded px-2 py-0.5 text-xs text-charcoal font-semibold focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleCommitHeaderRename}
                          className="p-1 text-green-600 hover:bg-green-50 rounded"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsHeaderRenaming(false)}
                          className="p-1 text-slate hover:bg-cream rounded"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 group">
                        <h2
                          onClick={() => setIsHeaderRenaming(true)}
                          className="text-sm font-bold text-charcoal truncate cursor-pointer hover:underline"
                          title="Click to rename"
                        >
                          {currentSession.opportunity_title}
                        </h2>
                        <button
                          type="button"
                          onClick={() => setIsHeaderRenaming(true)}
                          className="opacity-0 group-hover:opacity-100 p-1 text-slate/60 hover:text-charcoal rounded"
                          title="Rename conversation"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    <span className="text-[11px] text-slate/70">
                      ({currentSession.current_stage || 'inquiry'})
                    </span>
                  </div>
                  {currentSession.opportunity_link && (
                    <a
                      href={currentSession.opportunity_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-burnt-orange hover:underline truncate block"
                    >
                      {currentSession.opportunity_link}
                    </a>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExpanded(!isExpanded)}
                  title={isExpanded ? 'Restore split pane' : 'Expand full-width'}
                  className="p-2 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill transition-colors"
                >
                  {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/chat/${currentSession.id}`)}
                  title="Open dedicated chat page"
                  className="p-2 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Conversation Messages */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 relative z-10">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl p-4 text-sm leading-relaxed shadow-xs ${
                        isUser
                          ? 'bg-burnt-orange text-white'
                          : msg.isError
                          ? 'bg-red-50 text-red-800 border border-red-200'
                          : 'bg-card-white text-charcoal border border-card-border'
                      }`}
                    >
                      {/* Attachments preview inside message bubble if present */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {msg.attachments.map((att, i) => (
                            <div
                              key={i}
                              className="rounded-lg overflow-hidden border border-white/20 bg-black/10 max-w-[140px]"
                            >
                              {att.previewUrl && (
                                <img
                                  src={att.previewUrl}
                                  alt={att.name}
                                  className="h-20 w-full object-cover"
                                />
                              )}
                              <span className="block px-2 py-0.5 text-[10px] truncate text-white/90">
                                {att.name}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {isUser ? (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      ) : msg.isError ? (
                        <div className="space-y-2">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                            <span className="leading-relaxed">{msg.content}</span>
                          </div>
                          {lastFailedRequestRef.current && (
                            <button
                              type="button"
                              onClick={handleRetryLastFailed}
                              className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 transition-colors shadow-2xs mt-1"
                            >
                              <RotateCw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <RichMessageContent content={msg.content} role={msg.role} />
                      )}
                    </div>
                    <span className="text-[10px] text-slate/50 mt-1 px-1">
                      {msg.createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                );
              })}
              {sending && (
                <div className="flex items-center py-1">
                  <WorkingIndicator
                    label={workingLabel}
                    onStop={handleStopInquiry}
                  />
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply Composer */}
            <div className="p-4 bg-card-white border-t border-card-border flex-shrink-0 relative z-10">
              {/* Attachment error banner */}
              {attachmentError && (
                <div className="mb-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center justify-between">
                  <span>{attachmentError}</span>
                  <button
                    type="button"
                    onClick={() => setAttachmentError(null)}
                    className="p-0.5 hover:bg-red-100 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Audio error banner */}
              {audioError && (
                <div className="mb-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between">
                  <span>{audioError}</span>
                  <button
                    type="button"
                    onClick={() => setAudioError(null)}
                    className="p-0.5 hover:bg-amber-100 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Active Recording State Bar */}
              {isRecording && (
                <div className="mb-2.5 p-2.5 bg-red-50/80 border border-red-200 rounded-xl flex items-center justify-between animate-pulse">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
                    <span className="text-xs font-semibold text-red-800">
                      Listening ({recordingSeconds}s)...
                    </span>
                    <span className="text-xs text-slate/80 truncate italic">
                      {liveTranscript || 'Speak your message...'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => stopRecording(true)}
                      className="px-2.5 py-1 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 flex items-center gap-1"
                    >
                      <Square className="w-3 h-3" />
                      <span>Done</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stopRecording(false)}
                      className="px-2 py-1 text-slate hover:text-charcoal text-xs rounded-lg hover:bg-cream"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Transcribing Audio State Indicator */}
              {isTranscribing && (
                <div className="mb-2">
                  <WorkingIndicator label="Transcribing audio" />
                </div>
              )}

              {/* Removable Screenshot Attachment Previews */}
              {attachments.length > 0 && (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 p-1.5 pr-2 bg-cream border border-card-border rounded-xl text-xs"
                    >
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-8 h-8 rounded-lg object-cover"
                      />
                      <div className="min-w-0 max-w-[120px]">
                        <p className="truncate font-medium text-charcoal">{att.name}</p>
                        <p className="text-[10px] text-slate">
                          {(att.size / 1024).toFixed(0)} KB
                          {geminiConfigured ? (
                            <span className="ml-1 text-emerald-600 font-medium">· Vision</span>
                          ) : (
                            <span className="ml-1 text-amber-600 font-medium" title="GEMINI_API_KEY needed for vision">· Stored</span>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(att.id)}
                        className="p-1 text-slate hover:text-charcoal hover:bg-card-white rounded-md"
                        title="Remove attachment"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Composer Form */}
              <div className="flex flex-col bg-cream border border-card-border rounded-2xl p-2.5 focus-within:ring-1 focus-within:ring-burnt-orange focus-within:border-burnt-orange transition-all">
                <textarea
                  rows={2}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder="Ask a question, describe something, or paste a link…"
                  className="w-full bg-transparent text-xs text-charcoal placeholder:text-slate/60 focus:outline-none resize-none p-1"
                />

                <div className="flex items-center justify-between pt-2 border-t border-card-border/60">
                  <div className="flex items-center gap-1.5">
                    {/* Attachment Button */}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach screenshot (PNG, JPG, WebP)"
                      className="p-1.5 text-slate hover:text-charcoal hover:bg-card-white rounded-lg transition-colors"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                    </button>

                    {/* Microphone Dictation Button */}
                    <button
                      type="button"
                      onClick={isRecording ? () => stopRecording(true) : startRecording}
                      title="Dictate message (transcribes to editable text)"
                      className={`p-1.5 rounded-lg transition-colors ${
                        isRecording
                          ? 'bg-red-100 text-red-600'
                          : 'text-slate hover:text-charcoal hover:bg-card-white'
                      }`}
                    >
                      {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    </button>

                    {/* Small Context Control Popover */}
                    <div className="relative" ref={contextControlRef}>
                      <button
                        type="button"
                        onClick={() => setIsContextOpen(!isContextOpen)}
                        className="flex items-center gap-1.5 px-2 py-1 text-xs text-slate hover:text-charcoal hover:bg-card-white border border-card-border rounded-lg transition-colors"
                        title="Inspect and adjust active context"
                      >
                        <Sliders className="w-3.5 h-3.5 text-burnt-orange" />
                        <span>Context</span>
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            activeContextCount > 0 ? 'bg-emerald-500' : 'bg-slate/40'
                          }`}
                        />
                      </button>

                      {isContextOpen && (
                        <div className="absolute left-0 bottom-full mb-2 w-72 bg-card-white border border-card-border rounded-xl shadow-xl z-40 p-3 text-xs animate-fade-in text-left">
                          <div className="flex items-center justify-between pb-2 mb-2 border-b border-card-border/60">
                            <span className="font-semibold text-charcoal">Active Context</span>
                            <button
                              type="button"
                              onClick={() => setIsContextOpen(false)}
                              className="text-slate hover:text-charcoal p-0.5 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="space-y-2">
                            <label className="flex items-start gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-cream transition-colors">
                              <input
                                type="checkbox"
                                checked={includeProfileContext}
                                onChange={(e) => setIncludeProfileContext(e.target.checked)}
                                className="mt-0.5 rounded text-burnt-orange focus:ring-burnt-orange"
                              />
                              <div className="flex-1">
                                <span className="font-medium text-charcoal block">Living Profile</span>
                                <span className="text-[10px] text-slate/80">
                                  Ground inquiries in your background, role, and goals.
                                </span>
                              </div>
                            </label>

                            <label className="flex items-start gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-cream transition-colors">
                              <input
                                type="checkbox"
                                checked={includeMemoryContext}
                                onChange={(e) => setIncludeMemoryContext(e.target.checked)}
                                className="mt-0.5 rounded text-burnt-orange focus:ring-burnt-orange"
                              />
                              <div className="flex-1">
                                <span className="font-medium text-charcoal block">Saved Memories</span>
                                <span className="text-[10px] text-slate/80">
                                  {memories.length > 0
                                    ? `${memories.length} saved memory facts included.`
                                    : 'No memory facts saved yet (add in Settings).'}
                                </span>
                              </div>
                            </label>
                          </div>

                          <div className="mt-2.5 pt-2 border-t border-card-border/60 text-[10px] text-slate/70">
                            {includeProfileContext || (includeMemoryContext && memories.length > 0)
                              ? 'Context will be passed with your message.'
                              : 'No personal context attached to this inquiry.'}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSendMessage}
                    disabled={(!inputText.trim() && attachments.length === 0) || sending}
                    className="px-3.5 py-1.5 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors disabled:opacity-50 flex items-center gap-1.5 shadow-xs"
                  >
                    <span>Send</span>
                    <Send className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : isCreatingNew ? (
          /* CASE 2: Fresh Inquiry Workspace */
          <div className="flex-1 flex flex-col items-center justify-center p-6 md:p-12 text-center relative z-10 max-w-xl mx-auto w-full">
            {/* Single Simplified Heading */}
            <h2 className="text-xl md:text-2xl font-bold text-charcoal mb-4">
              Ask CLNCH anything
            </h2>

            {/* Unified Composer Container */}
            <div className="w-full bg-card-white border border-card-border rounded-2xl p-3 shadow-md focus-within:ring-2 focus-within:ring-burnt-orange/20 transition-all text-left">
              {/* Attachment error banner */}
              {attachmentError && (
                <div className="mb-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center justify-between">
                  <span>{attachmentError}</span>
                  <button
                    type="button"
                    onClick={() => setAttachmentError(null)}
                    className="p-0.5 hover:bg-red-100 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Audio error banner */}
              {audioError && (
                <div className="mb-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between">
                  <span>{audioError}</span>
                  <button
                    type="button"
                    onClick={() => setAudioError(null)}
                    className="p-0.5 hover:bg-amber-100 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Active Recording State Bar */}
              {isRecording && (
                <div className="mb-2.5 p-2.5 bg-red-50/80 border border-red-200 rounded-xl flex items-center justify-between animate-pulse">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
                    <span className="text-xs font-semibold text-red-800">
                      Listening ({recordingSeconds}s)...
                    </span>
                    <span className="text-xs text-slate/80 truncate italic">
                      {liveTranscript || 'Speak your inquiry...'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => stopRecording(true)}
                      className="px-2.5 py-1 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 flex items-center gap-1"
                    >
                      <Square className="w-3 h-3" />
                      <span>Done</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stopRecording(false)}
                      className="px-2 py-1 text-slate hover:text-charcoal text-xs rounded-lg hover:bg-cream"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Transcribing Audio State Indicator */}
              {isTranscribing && (
                <div className="mb-2">
                  <WorkingIndicator label="Transcribing audio" />
                </div>
              )}

              {/* Removable Screenshot Attachment Previews */}
              {attachments.length > 0 && (
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 p-1.5 pr-2 bg-cream border border-card-border rounded-xl text-xs"
                    >
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-9 h-9 rounded-lg object-cover"
                      />
                      <div className="min-w-0 max-w-[130px]">
                        <p className="truncate font-medium text-charcoal">{att.name}</p>
                        <p className="text-[10px] text-slate">
                          {(att.size / 1024).toFixed(0)} KB
                          {geminiConfigured ? (
                            <span className="ml-1 text-emerald-600 font-medium">· Vision</span>
                          ) : (
                            <span className="ml-1 text-amber-600 font-medium" title="GEMINI_API_KEY needed for visual analysis">· Stored</span>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(att.id)}
                        className="p-1 text-slate hover:text-charcoal hover:bg-card-white rounded-md"
                        title="Remove attachment"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Textarea */}
              <textarea
                rows={3}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Ask a question, describe something, or paste a link…"
                className="w-full bg-transparent text-xs text-charcoal placeholder:text-slate/60 focus:outline-none resize-none p-1"
              />

              {/* Lower Toolbar */}
              <div className="flex items-center justify-between pt-2.5 border-t border-card-border/60">
                <div className="flex items-center gap-1.5">
                  {/* Screenshot Attachment Button */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach screenshot (PNG, JPG, WebP)"
                    className="p-1.5 text-slate hover:text-charcoal hover:bg-cream rounded-lg transition-colors"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                  </button>

                  {/* Dictation Button */}
                  <button
                    type="button"
                    onClick={isRecording ? () => stopRecording(true) : startRecording}
                    title="Dictate inquiry (transcribes to editable text)"
                    className={`p-1.5 rounded-lg transition-colors ${
                      isRecording
                        ? 'bg-red-100 text-red-600'
                        : 'text-slate hover:text-charcoal hover:bg-cream'
                    }`}
                  >
                    {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  </button>

                  {/* Small Context Control Popover */}
                  <div className="relative" ref={contextControlRef}>
                    <button
                      type="button"
                      onClick={() => setIsContextOpen(!isContextOpen)}
                      className="flex items-center gap-1.5 px-2 py-1 text-xs text-slate hover:text-charcoal hover:bg-cream border border-card-border rounded-lg transition-colors"
                      title="Inspect and adjust active context"
                    >
                      <Sliders className="w-3.5 h-3.5 text-burnt-orange" />
                      <span>Context</span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          activeContextCount > 0 ? 'bg-emerald-500' : 'bg-slate/40'
                        }`}
                      />
                    </button>

                    {isContextOpen && (
                      <div className="absolute left-0 bottom-full mb-2 w-72 bg-card-white border border-card-border rounded-xl shadow-xl z-40 p-3 text-xs animate-fade-in text-left">
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-card-border/60">
                          <span className="font-semibold text-charcoal">Active Context</span>
                          <button
                            type="button"
                            onClick={() => setIsContextOpen(false)}
                            className="text-slate hover:text-charcoal p-0.5 rounded"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="space-y-2">
                          <label className="flex items-start gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-cream transition-colors">
                            <input
                              type="checkbox"
                              checked={includeProfileContext}
                              onChange={(e) => setIncludeProfileContext(e.target.checked)}
                              className="mt-0.5 rounded text-burnt-orange focus:ring-burnt-orange"
                            />
                            <div className="flex-1">
                              <span className="font-medium text-charcoal block">Living Profile</span>
                              <span className="text-[10px] text-slate/80">
                                Ground inquiries in your background, role, and goals.
                              </span>
                            </div>
                          </label>

                          <label className="flex items-start gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-cream transition-colors">
                            <input
                              type="checkbox"
                              checked={includeMemoryContext}
                              onChange={(e) => setIncludeMemoryContext(e.target.checked)}
                              className="mt-0.5 rounded text-burnt-orange focus:ring-burnt-orange"
                            />
                            <div className="flex-1">
                              <span className="font-medium text-charcoal block">Saved Memories</span>
                              <span className="text-[10px] text-slate/80">
                                {memories.length > 0
                                  ? `${memories.length} saved memory facts included.`
                                  : 'No memory facts saved yet (add in Settings).'}
                              </span>
                            </div>
                          </label>
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-card-border/60 text-[10px] text-slate/70">
                          {includeProfileContext || (includeMemoryContext && memories.length > 0)
                            ? 'Context will be passed with your inquiry.'
                            : 'No personal context attached to this inquiry.'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Send Button */}
                <button
                  type="button"
                  onClick={handleSendMessage}
                  disabled={(!inputText.trim() && attachments.length === 0) || sending}
                  className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors disabled:opacity-50 flex items-center gap-1.5 shadow-xs"
                >
                  <span>Send</span>
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* 3 Compact Rectangular Suggestion Chips with Refresh Icon */}
            <div className="flex flex-wrap items-center gap-2 mt-4 justify-center">
              {currentSuggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleApplySuggestion(item.prompt)}
                  className="px-3 py-1.5 text-xs text-charcoal/90 hover:text-charcoal bg-card-white border border-card-border hover:border-burnt-orange/60 rounded-lg transition-all shadow-xs text-left"
                >
                  {item.label}
                </button>
              ))}

              <button
                type="button"
                onClick={handleRotateSuggestions}
                aria-label="More suggestions"
                title="More suggestions"
                className="p-1.5 text-slate/70 hover:text-charcoal bg-card-white border border-card-border hover:border-burnt-orange/60 rounded-lg transition-all shadow-xs"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          /* CASE 3: Quiet State When No Conversation is Selected */
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center relative z-10 max-w-sm mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-card-white border border-card-border flex items-center justify-center text-slate/70 mb-3 shadow-xs">
              <MessageSquare className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-charcoal mb-1">
              Select a conversation or start a new one.
            </h3>
            <p className="text-xs text-slate/70 mb-5 leading-relaxed">
              Pick an inquiry from the history on the left, or launch a fresh inquiry to explore topics.
            </p>
            <button
              type="button"
              onClick={handleStartFreshInquiry}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-all shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Start New Inquiry</span>
            </button>
          </div>
        )}
      </div>

      {/* ── DELETE CONFIRMATION MODAL ── */}
      {sessionToDelete && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-card-white rounded-2xl border border-card-border p-6 max-w-sm w-full shadow-2xl">
            <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center mb-3">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-charcoal mb-1">Delete Conversation?</h3>
            <p className="text-xs text-slate mb-4 leading-relaxed">
              Are you sure you want to delete &quot;{sessionToDelete.opportunity_title}&quot;? All messages in this inquiry will be permanently removed.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSessionToDelete(null)}
                className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate hover:bg-cream transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-xs"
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
