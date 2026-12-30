import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type DragEvent,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  X,
  Globe,
  Image as ImageIcon,
  FileText,
  GraduationCap,
  MessageSquare,
  Lightbulb,
  Loader2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  ArrowUp,
  HelpCircle,
  Cloud,
  HardDrive,
  Archive,
  Tag,
  Plus,
  Plug,
  Mic,
  MicOff,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  MessageCircle,
  Folder,
  Share2,
  Check,
  Calendar,
  MapPin,
  Ticket,
} from 'lucide-react';
import type { InteractiveCaptureProgress } from '../context/FastCaptureContext';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { getActiveStoredGoals } from '../services/goalService';

export interface CaptureData {
  title?: string;
  link?: string;
  description?: string;
  categoryHints?: string[];
  screenshots?: File[];
  screenshotPreviews?: string[];
  attachedFiles?: File[];
  captureKind?: CaptureKind;
  whyNote?: string;
  attachedFileNames?: string[];
  goalChoice?: 'auto' | 'none' | string;
  destination: 'new_chat' | 'existing_chat';
  targetSessionId?: string;
  sourceInfo?: {
    origin?: string;
    capturedAt?: string;
    hasSourceRemoved?: boolean;
  };
}

interface FastCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    data: CaptureData,
    onProgress?: (progress: InteractiveCaptureProgress) => void
  ) => Promise<{ sessionId: string } | void>;
  onOpenChat?: (sessionId: string) => void;
}

type CaptureKind =
  | 'webpage'
  | 'screenshot'
  | 'document'
  | 'opportunity'
  | 'conversation'
  | 'post'
  | 'idea'
  | 'paste';

interface HelpCategoryItem {
  id: Exclude<CaptureKind, 'paste'>;
  title: string;
  description: string;
  icon: typeof Globe;
  tintClass: string;
  iconClass: string;
}

const HELP_CATEGORIES: HelpCategoryItem[] = [
  {
    id: 'webpage',
    title: 'Webpage / Link',
    description: 'A website, article, resource, or any URL.',
    icon: Globe,
    tintClass: 'bg-[#E8F3EE] border-[#CFE5DB]',
    iconClass: 'text-[#1D5B52] bg-[#CBE3D8]',
  },
  {
    id: 'screenshot',
    title: 'Screenshot',
    description: 'Capture something visible on your screen.',
    icon: ImageIcon,
    tintClass: 'bg-[#FDF0E5] border-[#F3D8C2]',
    iconClass: 'text-[#9A5226] bg-[#F8DFCA]',
  },
  {
    id: 'document',
    title: 'Document',
    description: 'A file such as a PDF, DOC, or presentation.',
    icon: FileText,
    tintClass: 'bg-[#EEF2E5] border-[#D8E2C6]',
    iconClass: 'text-[#3F5C30] bg-[#DCE7CA]',
  },
  {
    id: 'opportunity',
    title: 'Opportunity',
    description: 'A job, scholarship, grant, fellowship, or programme.',
    icon: GraduationCap,
    tintClass: 'bg-[#FCECE2] border-[#F0D1BE]',
    iconClass: 'text-[#A24B28] bg-[#F7DAC6]',
  },
  {
    id: 'conversation',
    title: 'Conversation',
    description: 'A chat, email, discussion, or exchange you want to keep.',
    icon: MessageSquare,
    tintClass: 'bg-[#E9F1F6] border-[#CFDFEA]',
    iconClass: 'text-[#285366] bg-[#D1E3EE]',
  },
  {
    id: 'post',
    title: 'Post',
    description: 'A social media post, article, or piece of content that interests you.',
    icon: Share2,
    tintClass: 'bg-[#F2ECFD] border-[#DDD0F7]',
    iconClass: 'text-[#5B35B5] bg-[#E3D8FB]',
  },
  {
    id: 'idea',
    title: 'Idea',
    description: 'A thought, plan, concept, or something you want to explore later.',
    icon: Lightbulb,
    tintClass: 'bg-[#FEF6E0] border-[#F2E0B2]',
    iconClass: 'text-[#8E5B13] bg-[#F9E6B3]',
  },
];

const CONTEXT_REASONS = [
  'Career search',
  'Research',
  'Future project idea',
  'Funding',
  'Opportunity to apply',
  'Education',
  "A post I'm interested in",
  'Personal reference',
  'Other',
] as const;

const ILLUSTRATION_COLLAPSED_STORAGE_KEY = 'clnch_capture_promo_collapsed_v1';

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(ILLUSTRATION_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeCollapsedPreference(collapsed: boolean): void {
  try {
    window.localStorage.setItem(ILLUSTRATION_COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    /* ignore storage unavailability */
  }
}

function extractDomain(urlStr: string): string {
  try {
    let clean = urlStr.trim();
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      clean = `https://${clean}`;
    }
    const u = new URL(clean);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return 'Captured note';
  }
}

function extractUrlCandidate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (urlMatch) {
    return urlMatch[0].replace(/[.,;:!?)]+$/, '');
  }

  if (
    !trimmed.includes('\n') &&
    trimmed.split(/\s+/).length === 1 &&
    /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/\S*)?$/.test(trimmed)
  ) {
    return `https://${trimmed}`;
  }

  return null;
}

function formatCaptureCategoryLabel(rawCategory?: string): string {
  const cleaned = (rawCategory || '').trim();
  if (!cleaned) return 'OPPORTUNITY';
  const normalized = cleaned.toLowerCase();
  if (normalized === 'events' || normalized === 'event') return 'OPPORTUNITY';
  return cleaned.toUpperCase();
}

export default function FastCaptureModal({
  isOpen,
  onClose,
  onSubmit,
  onOpenChat,
}: FastCaptureModalProps) {
  const { user } = useAuth();
  const { profile } = useOnboarding();
  const activeGoals = getActiveStoredGoals(user?.id, profile);

  // Core capture composer state (preserved across help/menu open & close)
  const [selectedKind, setSelectedKind] = useState<CaptureKind | null>(null);
  const [storageMode, setStorageMode] = useState<'cloud' | 'local'>('cloud');
  const [goalChoice, setGoalChoice] = useState<'auto' | 'none' | string>('none');
  const [selectedContext, setSelectedContext] = useState<string | null>(null);
  const [customContext, setCustomContext] = useState('');
  const [primaryInput, setPrimaryInput] = useState('');
  const [whyNote, setWhyNote] = useState('');
  const [showWhyField, setShowWhyField] = useState(false);

  // Popover & overlay states
  const [showHelpPanel, setShowHelpPanel] = useState(false);
  const [showStorageMenu, setShowStorageMenu] = useState(false);
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [showContextMenu, setShowContextMenu] = useState(false);

  // Bottom dashed illustration card collapse state (persisted only when explicitly toggled)
  const [isCardCollapsed, setIsCardCollapsed] = useState<boolean>(() => readCollapsedPreference());

  // Attachments, voice & submission state
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<Array<{ name: string; url?: string }>>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [progressState, setProgressState] = useState<InteractiveCaptureProgress | null>(null);
  const [isUrlCapture, setIsUrlCapture] = useState(false);
  const [capturedWhyNote, setCapturedWhyNote] = useState<string>('');

  const wasOpenRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const primaryInputRef = useRef<HTMLInputElement>(null);
  const whyInputRef = useRef<HTMLTextAreaElement>(null);
  const storageMenuRef = useRef<HTMLDivElement>(null);
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  const closeMenus = useCallback(() => {
    setShowStorageMenu(false);
    setShowProjectMenu(false);
    setShowContextMenu(false);
  }, []);

  const resetState = useCallback(() => {
    setSelectedKind(null);
    setStorageMode('cloud');
    setGoalChoice('none');
    setSelectedContext(null);
    setCustomContext('');
    setPrimaryInput('');
    setWhyNote('');
    setShowWhyField(false);
    setShowHelpPanel(false);
    closeMenus();
    setAttachedFiles([]);
    setFilePreviews([]);
    setIsDragging(false);
    setIsListening(false);
    recognitionRef.current?.stop();
    setIsSubmitting(false);
    setErrorMsg(null);
    setProgressState(null);
    setIsUrlCapture(false);
    setCapturedWhyNote('');
  }, [closeMenus]);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      setIsCardCollapsed(readCollapsedPreference());
      setTimeout(() => primaryInputRef.current?.focus(), 80);
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      resetState();
    }
  }, [isOpen, resetState]);

  // Dismiss menus on outside click
  useEffect(() => {
    if (!isOpen || (!showStorageMenu && !showProjectMenu && !showContextMenu)) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (showStorageMenu && storageMenuRef.current && target && !storageMenuRef.current.contains(target)) {
        setShowStorageMenu(false);
      }
      if (showProjectMenu && projectMenuRef.current && target && !projectMenuRef.current.contains(target)) {
        setShowProjectMenu(false);
      }
      if (showContextMenu && contextMenuRef.current && target && !contextMenuRef.current.contains(target)) {
        setShowContextMenu(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen, showStorageMenu, showProjectMenu, showContextMenu]);

  // Escape closes the topmost overlay first without losing capture state
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showHelpPanel) {
        e.stopPropagation();
        setShowHelpPanel(false);
        return;
      }
      if (showStorageMenu || showProjectMenu || showContextMenu) {
        e.stopPropagation();
        closeMenus();
        return;
      }
      if (!isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showHelpPanel, showStorageMenu, showProjectMenu, showContextMenu, closeMenus, isSubmitting, onClose]);

  const addFiles = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0) return;
      const room = Math.max(0, 4 - attachedFiles.length);
      const nextFiles = incoming.slice(0, room);
      if (nextFiles.length === 0) return;

      setErrorMsg(null);
      setAttachedFiles((prev) => [...prev, ...nextFiles]);

      nextFiles.forEach((file) => {
        if (file.type.startsWith('image/')) {
          const reader = new FileReader();
          reader.onload = (ev) => {
            setFilePreviews((prev) => [
              ...prev,
              {
                name: file.name,
                url: typeof ev.target?.result === 'string' ? ev.target.result : undefined,
              },
            ]);
          };
          reader.readAsDataURL(file);
        } else {
          setFilePreviews((prev) => [...prev, { name: file.name }]);
          if (!selectedKind && (file.type === 'application/pdf' || /\.(pdf|doc|docx|txt|md)$/i.test(file.name))) {
            setSelectedKind('document');
          }
          if (file.type === 'text/plain' || file.name.endsWith('.md') || file.name.endsWith('.txt')) {
            file.text()
              .then((txt) => {
                if (txt.trim() && !primaryInput.trim()) {
                  setPrimaryInput(txt.trim().slice(0, 500));
                }
              })
              .catch(() => {
                /* ignore non-readable file text */
              });
          }
        }
      });
    },
    [attachedFiles.length, primaryInput, selectedKind]
  );

  // Global paste support for images/screenshots & URLs
  useEffect(() => {
    if (!isOpen || isSubmitting || progressState || showHelpPanel) return;

    const handleGlobalPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i += 1) {
          if (items[i].kind === 'file' && items[i].type.startsWith('image/')) {
            const file = items[i].getAsFile();
            if (file) {
              e.preventDefault();
              setSelectedKind((k) => k || 'screenshot');
              addFiles([file]);
              return;
            }
          }
        }
      }

      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

      const pastedText = e.clipboardData?.getData('text')?.trim();
      if (pastedText) {
        e.preventDefault();
        if (extractUrlCandidate(pastedText)) {
          setSelectedKind((k) => k || 'webpage');
        }
        setPrimaryInput((prev) => (prev ? `${prev} ${pastedText}` : pastedText));
      }
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [isOpen, isSubmitting, progressState, showHelpPanel, addFiles]);

  if (!isOpen) return null;

  const toggleCardCollapsed = () => {
    setIsCardCollapsed((prev) => {
      const next = !prev;
      writeCollapsedPreference(next);
      return next;
    });
  };

  const handlePasteFromClipboard = async () => {
    setErrorMsg(null);
    try {
      if (navigator.clipboard?.readText) {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          setPrimaryInput((prev) => (prev ? `${prev} ${text}` : text));
          if (extractUrlCandidate(text)) setSelectedKind((k) => k || 'webpage');
          primaryInputRef.current?.focus();
          return;
        }
      }
    } catch {
      // Clipboard API may be blocked in restricted iframes; focus input cleanly
    }
    primaryInputRef.current?.focus();
  };

  const handleToggleVoice = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const SR =
      (
        window as typeof window & {
          SpeechRecognition?: typeof globalThis.SpeechRecognition;
          webkitSpeechRecognition?: typeof globalThis.SpeechRecognition;
        }
      ).SpeechRecognition ??
      (
        window as typeof window & {
          webkitSpeechRecognition?: typeof globalThis.SpeechRecognition;
        }
      ).webkitSpeechRecognition;

    if (!SR) {
      setErrorMsg('Voice input is not supported in this browser.');
      return;
    }

    setErrorMsg(null);
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e: SpeechRecognitionEvent) => {
      const transcript = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join('');
      setPrimaryInput(transcript);
    };
    rec.onend = () => setIsListening(false);
    rec.onerror = () => setIsListening(false);
    recognitionRef.current = rec;
    rec.start();
    setIsListening(true);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isSubmitting) return;

    const files = Array.from(e.dataTransfer.files) as File[];
    if (files.length > 0) {
      addFiles(files);
      return;
    }

    const droppedText =
      e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (droppedText.trim()) {
      setPrimaryInput((prev) => (prev ? `${prev} ${droppedText.trim()}` : droppedText.trim()));
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    addFiles(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeAttachment = (index: number) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
    setFilePreviews((prev) => prev.filter((_, i) => i !== index));
  };

  const resolvedContextLabel =
    selectedContext === 'Other'
      ? customContext.trim() || 'Other'
      : selectedContext || customContext.trim() || null;

  const selectedGoal =
    goalChoice !== 'none' && goalChoice !== 'auto'
      ? activeGoals.find((g) => g.id === goalChoice)
      : undefined;

  const projectButtonLabel = selectedGoal
    ? selectedGoal.title
    : goalChoice === 'auto'
      ? 'Auto-match'
      : 'No project';

  const canKeep =
    primaryInput.trim().length > 0 ||
    whyNote.trim().length > 0 ||
    attachedFiles.length > 0;

  const handleKeepIt = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmedPrimary = primaryInput.trim();
    const trimmedWhy = whyNote.trim();

    if (!trimmedPrimary && !trimmedWhy && attachedFiles.length === 0) {
      setErrorMsg('Add a link, file, or quick note first.');
      return;
    }

    setErrorMsg(null);
    closeMenus();
    setIsSubmitting(true);

    const effectiveWhy = [resolvedContextLabel, trimmedWhy].filter(Boolean).join(' — ');
    setCapturedWhyNote(effectiveWhy);

    const urlCandidate = extractUrlCandidate(trimmedPrimary);
    setIsUrlCapture(Boolean(urlCandidate));

    if (urlCandidate) {
      setProgressState({
        stage: 'checking_url',
        hostname: extractDomain(urlCandidate),
        normalizedUrl: urlCandidate,
      });
    } else {
      setProgressState({
        stage: 'analyzing',
        hostname: resolvedContextLabel || (selectedKind ? selectedKind : 'Note'),
      });
    }

    try {
      const imageFiles = attachedFiles.filter((f) => f.type.startsWith('image/'));
      const nonImageNames = attachedFiles
        .filter((f) => !f.type.startsWith('image/'))
        .map((f) => f.name);

      const noteSegments: string[] = [];
      if (trimmedPrimary && !urlCandidate) {
        noteSegments.push(trimmedPrimary);
      } else if (trimmedPrimary && urlCandidate && trimmedPrimary !== urlCandidate) {
        const remainder = trimmedPrimary.replace(urlCandidate, '').trim();
        if (remainder) noteSegments.push(remainder);
      }
      if (nonImageNames.length > 0) {
        noteSegments.push(`Attached: ${nonImageNames.join(', ')}`);
      }
      if (effectiveWhy) {
        noteSegments.push(`Why it matters: ${effectiveWhy}`);
      }

      const inferredKind: CaptureKind =
        selectedKind ||
        (urlCandidate
          ? 'webpage'
          : imageFiles.length > 0
            ? 'screenshot'
            : nonImageNames.length > 0
              ? 'document'
              : 'idea');

      const derivedTitle = urlCandidate
        ? `Captured from ${extractDomain(urlCandidate)}`
        : attachedFiles[0]?.name.replace(/\.[^/.]+$/, '') ||
          trimmedPrimary.split('\n')[0].slice(0, 48) ||
          trimmedWhy.split('\n')[0].slice(0, 48) ||
          resolvedContextLabel ||
          'Captured note';

      const data: CaptureData = {
        title: derivedTitle,
        link: urlCandidate ?? undefined,
        description: noteSegments.join('\n\n') || undefined,
        categoryHints: resolvedContextLabel ? [resolvedContextLabel] : undefined,
        screenshots: imageFiles.length > 0 ? imageFiles : undefined,
        attachedFiles: attachedFiles.length > 0 ? attachedFiles : undefined,
        screenshotPreviews: filePreviews
          .map((p) => p.url)
          .filter((u): u is string => Boolean(u)),
        captureKind: inferredKind,
        whyNote: effectiveWhy || undefined,
        attachedFileNames: nonImageNames.length > 0 ? nonImageNames : undefined,
        goalChoice: goalChoice === 'none' ? 'none' : goalChoice,
        destination: 'new_chat',
        sourceInfo: {
          origin: urlCandidate ? extractDomain(urlCandidate) : storageMode === 'cloud' ? 'Cloud' : 'Local',
          capturedAt: new Date().toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }),
          hasSourceRemoved: false,
        },
      };

      const res = await onSubmit(data, (progress) => {
        setProgressState(progress);
      });

      if (res && typeof res === 'object' && 'sessionId' in res && res.sessionId) {
        setProgressState((prev) =>
          prev?.stage === 'complete'
            ? prev
            : {
                ...(prev || {}),
                stage: 'complete',
                sessionId: res.sessionId,
              }
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not keep note. Try again.';
      setProgressState((prev) => ({
        ...(prev || {}),
        stage: 'error',
        error: message,
      }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBackToComposer = () => {
    resetState();
    setTimeout(() => primaryInputRef.current?.focus(), 60);
  };

  const handleEditAndRetry = () => {
    setProgressState(null);
    setErrorMsg(null);
    setIsSubmitting(false);
  };

  const renderStepStatus = (
    stepState: 'pending' | 'active' | 'done' | 'error',
    label: string,
    detail?: string
  ) => (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 flex-shrink-0">
        {stepState === 'done' && <CheckCircle2 className="w-4 h-4 text-[#C26A3E]" strokeWidth={2} />}
        {stepState === 'active' && <Loader2 className="w-4 h-4 text-[#C26A3E] animate-spin" strokeWidth={2} />}
        {stepState === 'error' && <AlertCircle className="w-4 h-4 text-[#8E3A24]" strokeWidth={2} />}
        {stepState === 'pending' && (
          <span className="block w-4 h-4 rounded-full border border-[#DEC9B8] bg-[#FFF5EC]" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p
          className={`text-[13px] font-medium leading-tight ${
            stepState === 'pending'
              ? 'text-[#8C7B70]'
              : stepState === 'error'
                ? 'text-[#8E3A24]'
                : 'text-[#241B35]'
          }`}
        >
          {label}
        </p>
        {detail && (
          <p className="text-[11.5px] text-[#6E605B] leading-snug mt-0.5 truncate">{detail}</p>
        )}
      </div>
    </div>
  );

  const getUrlStepStates = () => {
    const stage = progressState?.stage;
    const step1: 'pending' | 'active' | 'done' | 'error' =
      stage === 'checking_url'
        ? 'active'
        : stage === 'error' && !progressState?.preview
          ? 'error'
          : 'done';
    const step2: 'pending' | 'active' | 'done' | 'error' =
      stage === 'checking_url'
        ? 'pending'
        : stage === 'processing_source'
          ? 'active'
          : stage === 'error' && progressState?.preview && !progressState?.sourceSnippet
            ? 'error'
            : 'done';
    const step3: 'pending' | 'active' | 'done' | 'error' =
      stage === 'checking_url' || stage === 'processing_source'
        ? 'pending'
        : stage === 'analyzing'
          ? 'active'
          : stage === 'error'
            ? 'error'
            : 'done';
    return { step1, step2, step3 };
  };

  return (
    <>
      {/* Quiet outside-click backdrop */}
      <div
        aria-hidden="true"
        onClick={() => {
          if (showHelpPanel) {
            setShowHelpPanel(false);
          } else if (!isSubmitting) {
            onClose();
          }
        }}
        className="fixed inset-0 z-[140] bg-[#1E1612]/28 backdrop-blur-[2px] animate-fade-in"
      />

      {/* Approved Cream-and-Peach Paper-Note Fast Capture Modal with Dog-Ear Corner */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-pad-title"
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragging(false);
        }}
        onDrop={handleDrop}
        className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 bottom-4 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 z-[150] w-auto sm:w-[640px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-2rem)] animate-note-unfold motion-reduce:animate-none"
        style={{
          filter:
            'drop-shadow(0 24px 48px rgba(30, 20, 14, 0.22)) drop-shadow(0 6px 16px rgba(30, 20, 14, 0.1))',
        }}
      >
        <div
          className={`relative w-full max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden rounded-[26px] border transition-colors motion-reduce:transition-none ${
            isDragging ? 'border-[#C97B4B] ring-2 ring-[#C97B4B]/25' : 'border-[#F0DDD0]'
          }`}
          style={{
            background:
              'radial-gradient(120% 90% at 92% 10%, rgba(255, 224, 203, 0.72) 0%, rgba(255, 245, 238, 0.96) 52%, #FFF7F1 100%)',
            clipPath:
              'polygon(0 0, calc(100% - 34px) 0, 100% 34px, 100% 100%, 0 100%)',
          }}
        >
          {/* Physical Paper-Note Dog-Ear Fold (Top-Right) */}
          <svg
            width="34"
            height="34"
            viewBox="0 0 34 34"
            fill="none"
            aria-hidden="true"
            className="absolute top-0 right-0 pointer-events-none select-none z-20"
          >
            <path
              d="M0 0 L34 34 L0 34 Z"
              fill="rgba(56, 36, 22, 0.08)"
              transform="translate(-2.5, 3)"
            />
            <path
              d="M0 0 L34 34 L6 34 C2.686 34 0 31.314 0 28 Z"
              fill="#FBECE1"
              stroke="#EAD3C2"
              strokeWidth="1"
              strokeLinejoin="round"
            />
          </svg>

          {/* Subtle close control clear of the dog-ear */}
          <button
            type="button"
            onClick={() => {
              if (showHelpPanel) {
                setShowHelpPanel(false);
              } else if (!isSubmitting) {
                onClose();
              }
            }}
            disabled={isSubmitting}
            aria-label={showHelpPanel ? 'Close help panel' : 'Close capture modal'}
            className="absolute top-4 sm:top-5 right-11 sm:right-12 z-30 w-8 h-8 rounded-full flex items-center justify-center text-[#786B64] hover:text-[#241B35] hover:bg-[#F3E2D5]/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C97B4B]/40 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-[18px] h-[18px]" strokeWidth={1.7} />
          </button>

          {/* Subtle decorative wave tint matching the approved cream-and-peach sheet */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 top-16 w-72 h-72 rounded-full opacity-40"
            style={{
              background:
                'radial-gradient(circle, rgba(255, 206, 178, 0.55) 0%, rgba(255, 232, 217, 0) 70%)',
            }}
          />

          {/* ── LIVE PROGRESS / COMPLETION VIEW ── */}
          {progressState ? (
            <div className="relative z-10 flex flex-col px-6 sm:px-8 pt-6 sm:pt-8 pb-6 sm:pb-8 overflow-y-auto no-scrollbar">
              <div className="pr-10 mb-5 flex-shrink-0">
                <h2
                  id="capture-pad-title"
                  className="font-note-serif text-[26px] font-semibold leading-tight text-[#241B35]"
                >
                  {progressState.stage === 'complete'
                    ? 'Ready in conversation'
                    : progressState.stage === 'error'
                      ? 'Could not complete capture'
                      : progressState.stage === 'checking_url'
                        ? 'Checking URL...'
                        : progressState.stage === 'processing_source'
                          ? 'Processing source...'
                          : 'Analyzing source...'}
                </h2>
                {progressState.hostname && (
                  <p className="text-[13px] text-[#6E605B] mt-1 truncate">
                    {progressState.hostname}
                  </p>
                )}
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-[#EFE0D3] bg-white/80 p-4 space-y-3">
                  {isUrlCapture ? (
                    (() => {
                      const { step1, step2, step3 } = getUrlStepStates();
                      return (
                        <>
                          {renderStepStatus(step1, 'Checking URL', progressState.hostname)}
                          {renderStepStatus(
                            step2,
                            'Processing source',
                            progressState.preview?.siteName || progressState.preview?.title
                          )}
                          {renderStepStatus(
                            step3,
                            'Analyzing details',
                            progressState.stage === 'complete'
                              ? 'Prepared for conversation'
                              : undefined
                          )}
                        </>
                      );
                    })()
                  ) : (
                    <>
                      {renderStepStatus('done', 'Capture saved', capturedWhyNote || undefined)}
                      {renderStepStatus(
                        progressState.stage === 'complete'
                          ? 'done'
                          : progressState.stage === 'error'
                            ? 'error'
                            : 'active',
                        'Preparing conversation',
                        progressState.stage === 'complete'
                          ? 'Connected in context'
                          : undefined
                      )}
                    </>
                  )}
                </div>

                {progressState.preview && (
                  <div className="rounded-2xl border border-[#EFE0D3] bg-white/85 p-4 space-y-1.5">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#9A5226]">
                      {formatCaptureCategoryLabel(progressState.preview.category)}
                    </p>
                    <p className="text-sm font-semibold text-[#241B35] leading-snug">
                      {progressState.preview.title || progressState.hostname}
                    </p>
                    {(progressState.preview.deadline || progressState.preview.location || progressState.preview.awardValue) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#6E605B] pt-1">
                        {progressState.preview.deadline && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {progressState.preview.deadline}
                          </span>
                        )}
                        {progressState.preview.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {progressState.preview.location}
                          </span>
                        )}
                        {progressState.preview.awardValue && (
                          <span className="inline-flex items-center gap-1">
                            <Ticket className="w-3 h-3" />
                            {progressState.preview.awardValue}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {progressState.stage === 'error' && progressState.error && (
                  <p className="text-xs text-[#8E3A24] leading-relaxed" role="alert">
                    {progressState.error}
                  </p>
                )}
              </div>

              <div className="pt-6 flex items-center gap-2.5 flex-shrink-0">
                {progressState.stage === 'complete' && progressState.sessionId && (
                  <>
                    <button
                      type="button"
                      onClick={handleBackToComposer}
                      className="px-4 py-2.5 rounded-xl border border-[#E6D2C2] bg-white/80 text-[#241B35] text-sm font-medium hover:bg-[#FAF0E8] transition-colors cursor-pointer"
                    >
                      Save another
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChat?.(progressState.sessionId!);
                        onClose();
                      }}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#241B35] hover:bg-[#35294C] text-white text-sm font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>View in chat</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </>
                )}

                {progressState.stage === 'error' && (
                  <>
                    <button
                      type="button"
                      onClick={handleEditAndRetry}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#FCD5BA] hover:bg-[#F8C4A0] text-[#5B2E14] text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Edit &amp; retry
                    </button>
                  </>
                )}

                {progressState.stage !== 'complete' && progressState.stage !== 'error' && (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 rounded-xl bg-[#F4D9C5] text-[#7D4F32] text-sm font-medium flex items-center justify-center gap-2 cursor-not-allowed"
                  >
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>
                      {progressState.stage === 'checking_url'
                        ? 'Checking URL...'
                        : progressState.stage === 'processing_source'
                          ? 'Processing source...'
                          : 'Analyzing...'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* ── MAIN APPROVED CREAM-AND-PEACH FAST CAPTURE INTERFACE ── */
            <form
              onSubmit={handleKeepIt}
              className="relative z-10 flex flex-col px-6 sm:px-9 pt-7 sm:pt-9 pb-7 sm:pb-9 overflow-y-auto no-scrollbar"
            >
              {/* 1. HEADER SECTION (Spacious, relaxed, uncluttered) */}
              <div className="flex items-start gap-3.5 sm:gap-4 pr-10">
                <button
                  type="button"
                  onClick={() => {
                    closeMenus();
                    setShowHelpPanel(true);
                  }}
                  aria-label="What can you add?"
                  aria-expanded={showHelpPanel}
                  title="What can you add?"
                  className="mt-1 w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-[#2E2257] hover:text-[#1D1540] hover:bg-[#F3E2D5]/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B35B5]/35 cursor-pointer"
                >
                  <HelpCircle className="w-7 h-7" strokeWidth={1.75} />
                </button>

                <div className="min-w-0">
                  <h2
                    id="capture-pad-title"
                    className="font-note-serif text-[26px] sm:text-[31px] font-bold leading-[1.12] tracking-[-0.015em] text-[#241B35]"
                  >
                    Save your spot
                  </h2>
                  <p className="text-[14.5px] sm:text-[15.5px] text-[#5B5263] leading-snug mt-1.5">
                    Pick up right here tomorrow.
                  </p>
                </div>
              </div>

              {/* Generous breathing room between header and composer */}
              <div className="mt-7 sm:mt-9" />

              {/* 2. COMPOSER SECTION (Exact Cloud, No project, Context selectors + input + action bar) */}
              <div className="rounded-[24px] bg-white/88 border border-white shadow-[0_8px_28px_rgba(128,84,56,0.08)] p-3 sm:p-4 space-y-3.5">
                {/* Selector row: Cloud | No project | Context */}
                <div className="flex flex-wrap items-center gap-y-2 gap-x-1 sm:gap-x-2 px-1">
                  {/* Cloud / Local selector */}
                  <div ref={storageMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setShowProjectMenu(false);
                        setShowContextMenu(false);
                        setShowStorageMenu((p) => !p);
                      }}
                      aria-haspopup="menu"
                      aria-expanded={showStorageMenu}
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[13.5px] font-medium text-[#241B35] hover:bg-[#FAF1EA] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {storageMode === 'cloud' ? (
                        <Cloud className="w-[18px] h-[18px] text-[#241B35]" strokeWidth={1.75} />
                      ) : (
                        <HardDrive className="w-[18px] h-[18px] text-[#241B35]" strokeWidth={1.75} />
                      )}
                      <span>{storageMode === 'cloud' ? 'Cloud' : 'Local'}</span>
                      <ChevronsUpDown className="w-3.5 h-3.5 text-[#7A6F72]" />
                    </button>

                    {showStorageMenu && (
                      <div
                        role="menu"
                        className="absolute left-0 top-full mt-1.5 w-44 rounded-2xl border border-[#EEDBD0] bg-[#FFFBF7] shadow-[0_12px_28px_rgba(40,26,18,0.14)] p-1.5 z-40"
                      >
                        {(['cloud', 'local'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setStorageMode(mode);
                              setShowStorageMenu(false);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#241B35] hover:bg-[#F9EBE1] transition-colors cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2">
                              {mode === 'cloud' ? (
                                <Cloud className="w-4 h-4" />
                              ) : (
                                <HardDrive className="w-4 h-4" />
                              )}
                              {mode === 'cloud' ? 'Cloud' : 'Local'}
                            </span>
                            {storageMode === mode && <Check className="w-3.5 h-3.5 text-[#A24B28]" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <span className="hidden sm:block h-5 w-px bg-[#EFE0D6]" aria-hidden="true" />

                  {/* Project / Goal selector */}
                  <div ref={projectMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setShowStorageMenu(false);
                        setShowContextMenu(false);
                        setShowProjectMenu((p) => !p);
                      }}
                      aria-haspopup="menu"
                      aria-expanded={showProjectMenu}
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[13.5px] font-medium text-[#241B35] hover:bg-[#FAF1EA] transition-colors cursor-pointer max-w-[175px]"
                    >
                      <Archive className="w-[18px] h-[18px] text-[#241B35] flex-shrink-0" strokeWidth={1.75} />
                      <span className="truncate">{projectButtonLabel}</span>
                      <ChevronsUpDown className="w-3.5 h-3.5 text-[#7A6F72] flex-shrink-0" />
                    </button>

                    {showProjectMenu && (
                      <div
                        role="menu"
                        className="absolute left-0 top-full mt-1.5 w-56 rounded-2xl border border-[#EEDBD0] bg-[#FFFBF7] shadow-[0_12px_28px_rgba(40,26,18,0.14)] p-1.5 z-40 max-h-60 overflow-y-auto"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setGoalChoice('none');
                            setShowProjectMenu(false);
                          }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#241B35] hover:bg-[#F9EBE1] transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Archive className="w-3.5 h-3.5 text-[#7A6F72]" />
                            No project
                          </span>
                          {goalChoice === 'none' && <Check className="w-3.5 h-3.5 text-[#A24B28]" />}
                        </button>
                        {activeGoals.length > 0 && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setGoalChoice('auto');
                              setShowProjectMenu(false);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#241B35] hover:bg-[#F9EBE1] transition-colors cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2">
                              <Folder className="w-3.5 h-3.5 text-[#7A6F72]" />
                              Auto-match goal
                            </span>
                            {goalChoice === 'auto' && <Check className="w-3.5 h-3.5 text-[#A24B28]" />}
                          </button>
                        )}
                        {activeGoals.map((goal) => (
                          <button
                            key={goal.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setGoalChoice(goal.id);
                              setShowProjectMenu(false);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#241B35] hover:bg-[#F9EBE1] transition-colors cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <Folder className="w-3.5 h-3.5 text-[#A24B28] flex-shrink-0" />
                              <span className="truncate">{goal.title}</span>
                            </span>
                            {goalChoice === goal.id && (
                              <Check className="w-3.5 h-3.5 text-[#A24B28] flex-shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <span className="hidden sm:block h-5 w-px bg-[#EFE0D6]" aria-hidden="true" />

                  {/* Context Selector (Soft Peach Tag Selector with all 9 options + custom input) */}
                  <div ref={contextMenuRef} className="relative ml-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setShowStorageMenu(false);
                        setShowProjectMenu(false);
                        setShowContextMenu((p) => !p);
                      }}
                      aria-haspopup="menu"
                      aria-expanded={showContextMenu}
                      className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FFDCC4] hover:bg-[#FCD0B2] text-[#4E2813] text-[13.5px] font-semibold transition-colors cursor-pointer max-w-[190px]"
                    >
                      <Tag className="w-4 h-4 text-[#8E3F18] flex-shrink-0" strokeWidth={1.9} />
                      <span className="truncate">{resolvedContextLabel || 'Context'}</span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#8E3F18] flex-shrink-0" />
                    </button>

                    {showContextMenu && (
                      <div
                        role="menu"
                        aria-label="Why are you sharing this?"
                        className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-3rem)] rounded-2xl border border-[#EEDBD0] bg-[#FFFBF7] shadow-[0_16px_36px_rgba(40,26,18,0.16)] p-2 z-50 space-y-1 max-h-[320px] overflow-y-auto"
                      >
                        <div className="flex items-center justify-between px-2.5 pt-1 pb-1">
                          <span className="text-[11px] font-semibold text-[#7D6D65]">
                            Why are you saving this?
                          </span>
                          {resolvedContextLabel && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedContext(null);
                                setCustomContext('');
                              }}
                              className="text-[11px] font-medium text-[#A24B28] hover:underline cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>

                        {CONTEXT_REASONS.map((reason) => {
                          const isSelected = selectedContext === reason;
                          return (
                            <button
                              key={reason}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setSelectedContext(isSelected ? null : reason);
                                if (reason !== 'Other') {
                                  setShowContextMenu(false);
                                }
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-[13px] font-medium transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#FFE5D3] text-[#4E2813]'
                                  : 'text-[#241B35] hover:bg-[#FAF0E8]'
                              }`}
                            >
                              <span>{reason}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#A24B28] flex-shrink-0" />}
                            </button>
                          );
                        })}

                        <div className="pt-1.5 mt-1 border-t border-[#F0E1D5] px-1">
                          <input
                            type="text"
                            value={customContext}
                            onChange={(e) => {
                              setCustomContext(e.target.value);
                              if (e.target.value.trim() && selectedContext !== 'Other') {
                                setSelectedContext('Other');
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                setShowContextMenu(false);
                              }
                            }}
                            placeholder="Optional custom reason..."
                            className="w-full rounded-xl border border-[#EAD7C9] bg-white px-3 py-1.5 text-[12.5px] text-[#241B35] placeholder:text-[#988A84] focus:outline-none focus:border-[#C97B4B]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Primary input bar */}
                <div className="rounded-2xl bg-[#F0E5DE]/85 px-4 py-3 flex items-center gap-2 focus-within:ring-2 focus-within:ring-[#C97B4B]/28 transition-shadow">
                  <input
                    ref={primaryInputRef}
                    type="text"
                    value={primaryInput}
                    onChange={(e) => setPrimaryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && canKeep && !isSubmitting) {
                        e.preventDefault();
                        void handleKeepIt();
                      }
                    }}
                    placeholder="Hold to speak or type / for more"
                    aria-label="Capture input"
                    className="w-full bg-transparent text-[15px] text-[#241B35] placeholder:text-[#9A8C85] focus:outline-none"
                  />
                </div>

                {/* Optional quick note area toggled via chat icon */}
                {showWhyField && (
                  <textarea
                    ref={whyInputRef}
                    rows={2}
                    value={whyNote}
                    onChange={(e) => setWhyNote(e.target.value)}
                    placeholder="Add a short note on why this matters..."
                    aria-label="Why this matters"
                    className="w-full rounded-2xl border border-[#EFE0D3] bg-[#FFFBF7] px-3.5 py-2.5 text-[13.5px] text-[#241B35] placeholder:text-[#9A8C85] focus:outline-none focus:border-[#C97B4B] resize-none"
                  />
                )}

                {/* Attached file previews */}
                {filePreviews.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 px-1">
                    {filePreviews.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-full bg-[#F9EBE1] border border-[#EED7C7] text-[11.5px] text-[#3B261C] max-w-full"
                      >
                        {item.url ? (
                          <img
                            src={item.url}
                            alt={item.name}
                            className="w-5 h-5 rounded-full object-cover flex-shrink-0"
                          />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-[#9A5226] flex-shrink-0" />
                        )}
                        <span className="truncate max-w-[140px]">{item.name}</span>
                        <button
                          type="button"
                          onClick={() => removeAttachment(idx)}
                          aria-label={`Remove ${item.name}`}
                          className="text-[#8E6A58] hover:text-[#3B261C] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {errorMsg && (
                  <p className="px-2 text-xs text-[#8E3A24]" role="alert">
                    {errorMsg}
                  </p>
                )}

                {/* Composer bottom controls: + | plug  ...  chat | mic | send */}
                <div className="flex items-center justify-between px-1 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Attach screenshot, image, or document"
                      title="Attach file"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-[#241B35] hover:bg-[#F8EAE0] transition-colors cursor-pointer"
                    >
                      <Plus className="w-5 h-5" strokeWidth={1.8} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboard()}
                      aria-label="Paste from clipboard"
                      title="Paste link or text"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-[#241B35] hover:bg-[#F8EAE0] transition-colors cursor-pointer"
                    >
                      <Plug className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.txt,.md,.ppt,.pptx"
                      multiple
                      className="hidden"
                      onChange={handleFileChange}
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowWhyField((p) => {
                          const next = !p;
                          if (next) setTimeout(() => whyInputRef.current?.focus(), 40);
                          return next;
                        });
                      }}
                      aria-label="Add a quick note"
                      aria-pressed={showWhyField}
                      title="Add note"
                      className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        showWhyField
                          ? 'bg-[#FFE5D3] text-[#7A3818]'
                          : 'text-[#241B35] hover:bg-[#F8EAE0]'
                      }`}
                    >
                      <MessageCircle className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                      title={isListening ? 'Stop listening' : 'Speak'}
                      className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isListening
                          ? 'bg-red-100 text-red-600 animate-pulse'
                          : 'text-[#241B35] hover:bg-[#F8EAE0]'
                      }`}
                    >
                      {isListening ? (
                        <MicOff className="w-[18px] h-[18px]" strokeWidth={1.8} />
                      ) : (
                        <Mic className="w-[18px] h-[18px]" strokeWidth={1.8} />
                      )}
                    </button>

                    <button
                      type="submit"
                      disabled={!canKeep || isSubmitting}
                      aria-label="Save capture"
                      title="Save"
                      className={`w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer disabled:cursor-not-allowed ${
                        canKeep
                          ? 'bg-[#F8C29B] hover:bg-[#F3B07F] text-[#4E2813] shadow-[0_3px_10px_rgba(196,110,58,0.28)]'
                          : 'bg-[#FDDDC6] text-[#7D4B30]/75 opacity-80'
                      }`}
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowUp className="w-5 h-5" strokeWidth={2} />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* 3. GENEROUS COMPOSER-TO-CARD SPACING (No horizontal divider) */}
              <div className="mt-8 sm:mt-10" />

              {/* 4. COLLAPSIBLE BOTTOM DASHED ILLUSTRATION CARD */}
              <div className="relative rounded-[22px] border border-dashed border-[#E8C9B5] bg-[#FFF4EB]/65 transition-all duration-200 motion-reduce:transition-none">
                {/* Subtle chevron control in upper-right */}
                <button
                  type="button"
                  onClick={toggleCardCollapsed}
                  aria-expanded={!isCardCollapsed}
                  aria-label={
                    isCardCollapsed
                      ? 'Expand illustration card'
                      : 'Collapse illustration card'
                  }
                  title={isCardCollapsed ? 'Expand' : 'Collapse'}
                  className="absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-full flex items-center justify-center text-[#9A7A68] hover:text-[#4E2813] hover:bg-[#F9E3D3]/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C97B4B]/35 cursor-pointer"
                >
                  {isCardCollapsed ? (
                    <ChevronDown className="w-4 h-4" strokeWidth={2} />
                  ) : (
                    <ChevronUp className="w-4 h-4" strokeWidth={2} />
                  )}
                </button>

                {isCardCollapsed ? (
                  <button
                    type="button"
                    onClick={toggleCardCollapsed}
                    className="w-full flex items-center gap-2.5 px-4 py-3 pr-11 text-left cursor-pointer"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-[#7B42F6] to-[#5B1CF5] flex-shrink-0" />
                    <span className="text-[13px] font-semibold text-[#2E2257] truncate">
                      Every input becomes a conversation.
                    </span>
                    <span className="hidden sm:inline text-[12px] text-[#7D6E68] truncate">
                      Your ideas, connected in context.
                    </span>
                  </button>
                ) : (
                  <div className="px-4 sm:px-6 py-5 sm:py-6 flex flex-col sm:flex-row items-center gap-5 sm:gap-6">
                    {/* Left illustration matching approved screenshot */}
                    <div className="flex flex-col items-center justify-center flex-1 min-w-0 gap-3">
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFD8B8] text-[#6B3314] text-[11.5px] font-semibold shadow-[0_3px_10px_rgba(224,132,68,0.2)]">
                          <Folder className="w-3.5 h-3.5 text-[#DF6E24]" />
                          Link
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E4D1FF] text-[#3F1F86] text-[11.5px] font-semibold shadow-[0_3px_10px_rgba(122,72,240,0.2)]">
                          <FileText className="w-3.5 h-3.5 text-[#7036F2]" />
                          Audio
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFC6BA] text-[#7A2A1A] text-[11.5px] font-semibold shadow-[0_3px_10px_rgba(218,104,80,0.2)]">
                          <ImageIcon className="w-3.5 h-3.5 text-[#CC4428]" />
                          Capture
                        </span>
                      </div>

                      <div className="flex items-center justify-center gap-3">
                        {/* Clean inline landscape photo illustration */}
                        <div className="w-[92px] h-[54px] -rotate-3 rounded-xl border-2 border-white shadow-[0_6px_16px_rgba(40,30,20,0.12)] overflow-hidden bg-gradient-to-b from-[#BCE2F7] via-[#E9F5D8] to-[#74B368] relative flex-shrink-0">
                          <span className="absolute top-2 right-3 w-2.5 h-2.5 rounded-full bg-[#FFE28A]" />
                          <svg viewBox="0 0 92 54" className="w-full h-full block" aria-hidden="true">
                            <path d="M0 39 L24 19 L46 37 L66 22 L92 40 L92 54 L0 54 Z" fill="#5D9A89" opacity="0.7" />
                            <path d="M0 44 L30 28 L56 44 L76 31 L92 44 L92 54 L0 54 Z" fill="#467E56" />
                          </svg>
                        </div>

                        <svg width="34" height="20" viewBox="0 0 34 20" fill="none" aria-hidden="true" className="flex-shrink-0">
                          <path
                            d="M2 5 C12 6, 20 11, 29 14"
                            stroke="#6C33F5"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                          <path
                            d="M24 9 L30 14 L23 17"
                            stroke="#6C33F5"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>

                        {/* Purple conversation bubble */}
                        <div className="relative flex-shrink-0">
                          <div className="w-12 h-9 rounded-xl bg-gradient-to-br from-[#7B3DF5] to-[#5215F2] shadow-[0_6px_16px_rgba(92,29,242,0.3)] flex items-center justify-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                          </div>
                          <span className="block w-2.5 h-2.5 bg-[#5819F2] rotate-45 -mt-1.5 ml-2.5 rounded-[1px]" />
                        </div>
                      </div>
                    </div>

                    <div className="hidden sm:block w-px h-20 bg-[#EBD2C1]" aria-hidden="true" />

                    {/* Right message copy */}
                    <div className="text-center sm:text-left sm:w-[190px] flex-shrink-0 pr-2">
                      <p className="text-[16px] font-bold leading-[1.2] text-[#24184E]">
                        Every input becomes a conversation.
                      </p>
                      <p className="text-[12.5px] leading-snug text-[#6F6575] mt-2">
                        Your ideas, connected in context.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </form>
          )}

          {/* ── INTERACTIVE HELP PANEL OVERLAY ("What can you add?") ── */}
          {showHelpPanel && (
            <div
              role="region"
              aria-label="What can you add?"
              onClick={(e) => {
                if (e.target === e.currentTarget) setShowHelpPanel(false);
              }}
              className="absolute inset-0 z-40 bg-[#FFF7F1]/97 backdrop-blur-sm flex flex-col px-6 sm:px-8 pt-6 sm:pt-8 pb-6 overflow-y-auto no-scrollbar animate-fade-in motion-reduce:animate-none"
            >
              <div className="pr-10 mb-5 flex-shrink-0">
                <h3 className="font-note-serif text-[25px] sm:text-[28px] font-bold leading-tight text-[#241B35]">
                  What can you add?
                </h3>
                <p className="text-[14px] text-[#5F5461] leading-relaxed mt-1.5">
                  Share or save anything that matters, and CLNCH will keep it in context.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
                {HELP_CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setSelectedKind(cat.id);
                        setShowHelpPanel(false);
                        setTimeout(() => primaryInputRef.current?.focus(), 60);
                      }}
                      className={`flex items-start gap-3 p-3 rounded-2xl border text-left transition-transform active:scale-[0.99] cursor-pointer ${cat.tintClass}`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${cat.iconClass}`}
                        aria-hidden="true"
                      >
                        <Icon className="w-[18px] h-[18px]" strokeWidth={1.8} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-[#241B35] leading-snug">
                          {cat.title}
                        </p>
                        <p className="text-[12px] text-[#5D5258] leading-snug mt-0.5">
                          {cat.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setShowHelpPanel(false)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#241B35] hover:bg-[#35294C] text-white text-[14px] font-semibold transition-colors cursor-pointer"
                >
                  Got it
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
