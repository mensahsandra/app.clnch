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
  ArrowLeft,
  Globe,
  Image as ImageIcon,
  FileText,
  GraduationCap,
  MessageSquare,
  Lightbulb,
  Clipboard,
  Upload,
  Loader2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  Calendar,
  MapPin,
  Ticket,
  HelpCircle,
  Shuffle,
  Target,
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
  | 'idea'
  | 'paste';

interface CaptureOption {
  id: Exclude<CaptureKind, 'paste'>;
  label: string;
  title: string;
  icon: typeof Globe;
  iconBgClass: string;
  iconTextClass: string;
  cardClass: string;
}

const CAPTURE_OPTIONS: CaptureOption[] = [
  {
    id: 'webpage',
    label: 'A webpage/link',
    title: 'Webpage / Link',
    icon: Globe,
    iconBgClass: 'bg-[#C7E2D9]',
    iconTextClass: 'text-[#1D5B52]',
    cardClass: 'bg-[#E3EFEA] border-[#C5DDD5] hover:bg-[#D8EAE3]',
  },
  {
    id: 'screenshot',
    label: 'A screenshot',
    title: 'Screenshot',
    icon: ImageIcon,
    iconBgClass: 'bg-[#F8E2CE]',
    iconTextClass: 'text-[#9A5226]',
    cardClass: 'bg-[#FCF9F2] border-[#E8E0D0] hover:bg-[#F5EFE2]',
  },
  {
    id: 'document',
    label: 'A document',
    title: 'Document',
    icon: FileText,
    iconBgClass: 'bg-[#E2EAD5]',
    iconTextClass: 'text-[#3F5C30]',
    cardClass: 'bg-[#FCF9F2] border-[#E8E0D0] hover:bg-[#F5EFE2]',
  },
  {
    id: 'opportunity',
    label: 'An opportunity',
    title: 'Opportunity',
    icon: GraduationCap,
    iconBgClass: 'bg-[#FADFC9]',
    iconTextClass: 'text-[#A24B28]',
    cardClass: 'bg-[#FCF9F2] border-[#E8E0D0] hover:bg-[#F5EFE2]',
  },
  {
    id: 'conversation',
    label: 'A conversation',
    title: 'Conversation',
    icon: MessageSquare,
    iconBgClass: 'bg-[#DCEAF0]',
    iconTextClass: 'text-[#285366]',
    cardClass: 'bg-[#FCF9F2] border-[#E8E0D0] hover:bg-[#F5EFE2]',
  },
  {
    id: 'idea',
    label: 'An idea',
    title: 'Idea',
    icon: Lightbulb,
    iconBgClass: 'bg-[#FCEAC2]',
    iconTextClass: 'text-[#8E5B13]',
    cardClass: 'bg-[#FCF9F2] border-[#E8E0D0] hover:bg-[#F5EFE2]',
  },
];

const WHY_IT_MATTERS_POOL = [
  'Finding scholarships',
  'Career search',
  'Funding',
  'Research',
  'Curiosity',
  'Analysis',
  'Searching',
  'Fun',
  'Just thought it resonates',
  'Worth revisiting later',
  'Opportunity to apply',
  'Future project idea',
] as const;

function pickRandomReasonIdeas(count = 6): string[] {
  const pool = [...WHY_IT_MATTERS_POOL];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

type GreetingWindow = 'morning' | 'afternoon' | 'evening';

interface GreetingPair {
  heading: string;
  helper: string;
}

const CAPTURE_GREETINGS: Record<GreetingWindow, readonly [GreetingPair, GreetingPair]> = {
  morning: [
    {
      heading: 'Catch the spark',
      helper: 'Keep the find that got you thinking.',
    },
    {
      heading: 'Follow that thought',
      helper: 'Save what sparked it.',
    },
  ],
  afternoon: [
    {
      heading: 'Stop the scroll',
      helper: 'Save what you found and why it matters.',
    },
    {
      heading: 'Hold onto that',
      helper: 'Save it before you move on.',
    },
  ],
  evening: [
    {
      heading: 'Save your spot',
      helper: 'Pick up right here tomorrow.',
    },
    {
      heading: 'One last find',
      helper: 'Leave tomorrow a starting point.',
    },
  ],
};

const GREETING_SESSION_STORAGE_KEY = 'clnch_capture_greeting_opens_v1';
const fallbackSessionOpenCounts: Record<GreetingWindow, number> = {
  morning: 0,
  afternoon: 0,
  evening: 0,
};

function getLocalGreetingWindow(now: Date = new Date()): GreetingWindow {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  return 'evening';
}

function readSessionGreetingCounts(): Record<GreetingWindow, number> {
  try {
    const raw = window.sessionStorage.getItem(GREETING_SESSION_STORAGE_KEY);
    if (!raw) return { ...fallbackSessionOpenCounts };
    const parsed = JSON.parse(raw) as Partial<Record<GreetingWindow, unknown>>;
    return {
      morning: typeof parsed.morning === 'number' && parsed.morning >= 0 ? parsed.morning : 0,
      afternoon: typeof parsed.afternoon === 'number' && parsed.afternoon >= 0 ? parsed.afternoon : 0,
      evening: typeof parsed.evening === 'number' && parsed.evening >= 0 ? parsed.evening : 0,
    };
  } catch {
    return { ...fallbackSessionOpenCounts };
  }
}

function writeSessionGreetingCounts(counts: Record<GreetingWindow, number>): void {
  fallbackSessionOpenCounts.morning = counts.morning;
  fallbackSessionOpenCounts.afternoon = counts.afternoon;
  fallbackSessionOpenCounts.evening = counts.evening;
  try {
    window.sessionStorage.setItem(GREETING_SESSION_STORAGE_KEY, JSON.stringify(counts));
  } catch {
    /* ignore storage unavailability */
  }
}

function pickGreetingForPanelOpen(): GreetingPair {
  const windowKey = getLocalGreetingWindow();
  const counts = readSessionGreetingCounts();
  const openCountInWindow = counts[windowKey] ?? 0;
  const pairIndex = openCountInWindow % 2 === 0 ? 0 : 1;
  counts[windowKey] = openCountInWindow + 1;
  writeSessionGreetingCounts(counts);
  return CAPTURE_GREETINGS[windowKey][pairIndex];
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
  if (normalized === 'events' || normalized === 'event') {
    return 'OPPORTUNITY';
  }
  return cleaned.toUpperCase();
}

function getKindMeta(kind: CaptureKind): {
  headerTitle: string;
  primaryPlaceholder: string;
  whyPlaceholder: string;
  acceptFiles: string;
  showUploadTrigger: boolean;
} {
  switch (kind) {
    case 'opportunity':
      return {
        headerTitle: 'Opportunity',
        primaryPlaceholder: 'Paste a link or upload a screenshot.',
        whyPlaceholder: 'e.g., Check if my two years of work qualify before the cutoff.',
        acceptFiles: 'image/*,.pdf,.txt,.md',
        showUploadTrigger: true,
      };
    case 'webpage':
      return {
        headerTitle: 'Link',
        primaryPlaceholder: 'Paste a link or excerpt.',
        whyPlaceholder: 'e.g., Worth revisiting for the summer fellowship timeline.',
        acceptFiles: 'image/*',
        showUploadTrigger: true,
      };
    case 'screenshot':
      return {
        headerTitle: 'Screenshot',
        primaryPlaceholder: 'Drop a screenshot or paste an image link.',
        whyPlaceholder: 'e.g., Save the eligibility table from this slide.',
        acceptFiles: 'image/*',
        showUploadTrigger: true,
      };
    case 'document':
      return {
        headerTitle: 'Document',
        primaryPlaceholder: 'Upload a file or paste key text from it.',
        whyPlaceholder: 'e.g., Draft requirements to cross-check before submitting.',
        acceptFiles: '.pdf,.txt,.md,.doc,.docx,image/*',
        showUploadTrigger: true,
      };
    case 'conversation':
      return {
        headerTitle: 'Conversation',
        primaryPlaceholder: 'Paste or jot down the takeaway or link.',
        whyPlaceholder: 'e.g., Follow up with the advisor contact they mentioned.',
        acceptFiles: 'image/*,.txt,.md',
        showUploadTrigger: false,
      };
    case 'idea':
      return {
        headerTitle: 'Idea',
        primaryPlaceholder: 'Jot down the thought while it is fresh.',
        whyPlaceholder: 'e.g., Could turn this into my personal statement angle.',
        acceptFiles: 'image/*,.txt,.md',
        showUploadTrigger: false,
      };
    case 'paste':
    default:
      return {
        headerTitle: 'Paste anything',
        primaryPlaceholder: 'Paste a link, copied text, or drop a screenshot.',
        whyPlaceholder: 'e.g., Keep this handy next to my active goals.',
        acceptFiles: 'image/*,.pdf,.txt,.md',
        showUploadTrigger: true,
      };
  }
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

  const [selectedKind, setSelectedKind] = useState<CaptureKind | null>(null);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [primaryInput, setPrimaryInput] = useState('');
  const [whyNote, setWhyNote] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [goalChoice, setGoalChoice] = useState<'auto' | 'none' | string>('auto');
  const [showReasonIdeas, setShowReasonIdeas] = useState(false);
  const [reasonIdeas, setReasonIdeas] = useState<string[]>(() => pickRandomReasonIdeas(6));
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<Array<{ name: string; url?: string }>>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [progressState, setProgressState] = useState<InteractiveCaptureProgress | null>(null);
  const [isUrlCapture, setIsUrlCapture] = useState(false);
  const [capturedWhyNote, setCapturedWhyNote] = useState<string>('');
  const [activeGreeting, setActiveGreeting] = useState<GreetingPair>(
    () => CAPTURE_GREETINGS[getLocalGreetingWindow()][0]
  );

  const wasOpenRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const primaryInputRef = useRef<HTMLTextAreaElement>(null);
  const whyInputRef = useRef<HTMLTextAreaElement>(null);

  const resetState = useCallback(() => {
    setSelectedKind(null);
    setShowHowItWorks(false);
    setPrimaryInput('');
    setWhyNote('');
    setSelectedTags([]);
    setGoalChoice('auto');
    setShowReasonIdeas(false);
    setReasonIdeas(pickRandomReasonIdeas(6));
    setAttachedFiles([]);
    setFilePreviews([]);
    setIsDragging(false);
    setIsSubmitting(false);
    setErrorMsg(null);
    setProgressState(null);
    setIsUrlCapture(false);
    setCapturedWhyNote('');
  }, []);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      setActiveGreeting(pickGreetingForPanelOpen());
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      resetState();
    }
  }, [isOpen, resetState]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (isOpen && selectedKind && !progressState) {
      const timer = setTimeout(() => {
        primaryInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isOpen, selectedKind, progressState]);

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
              { name: file.name, url: typeof ev.target?.result === 'string' ? ev.target.result : undefined },
            ]);
          };
          reader.readAsDataURL(file);
        } else {
          setFilePreviews((prev) => [...prev, { name: file.name }]);
          if (file.type === 'text/plain' || file.name.endsWith('.md') || file.name.endsWith('.txt')) {
            file.text().then((txt) => {
              if (txt.trim() && !primaryInput.trim()) {
                setPrimaryInput(txt.trim().slice(0, 1500));
              }
            }).catch(() => {
              /* ignore non-readable file text */
            });
          }
        }
      });
    },
    [attachedFiles.length, primaryInput]
  );

  // Allow Ctrl+V / Cmd+V directly onto the sheet even while on State 1
  useEffect(() => {
    if (!isOpen || isSubmitting || progressState) return;

    const handleGlobalPaste = (e: ClipboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (selectedKind && (activeTag === 'INPUT' || activeTag === 'TEXTAREA')) {
        const items = e.clipboardData?.items;
        if (items) {
          for (let i = 0; i < items.length; i += 1) {
            if (items[i].kind === 'file' && items[i].type.startsWith('image/')) {
              const file = items[i].getAsFile();
              if (file) {
                e.preventDefault();
                addFiles([file]);
                return;
              }
            }
          }
        }
        return;
      }

      const items = e.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i += 1) {
          if (items[i].kind === 'file' && items[i].type.startsWith('image/')) {
            const file = items[i].getAsFile();
            if (file) {
              e.preventDefault();
              if (!selectedKind) setSelectedKind('opportunity');
              addFiles([file]);
              setTimeout(() => whyInputRef.current?.focus(), 80);
              return;
            }
          }
        }
      }

      const pastedText = e.clipboardData?.getData('text')?.trim();
      if (pastedText && !selectedKind) {
        e.preventDefault();
        setSelectedKind(extractUrlCandidate(pastedText) ? 'opportunity' : 'paste');
        setPrimaryInput(pastedText);
        setTimeout(() => whyInputRef.current?.focus(), 80);
      }
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [isOpen, isSubmitting, progressState, selectedKind, addFiles]);

  if (!isOpen) return null;

  const handleChooseOption = (kind: Exclude<CaptureKind, 'paste'>) => {
    setErrorMsg(null);
    setSelectedKind(kind);
  };

  const handlePasteAnythingClick = async () => {
    setErrorMsg(null);
    setSelectedKind('paste');

    try {
      if (navigator.clipboard?.readText) {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          setPrimaryInput(text);
          setTimeout(() => whyInputRef.current?.focus(), 80);
          return;
        }
      }
    } catch {
      // Clipboard permission may be restricted inside iframe; open input directly
    }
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
      setPrimaryInput(droppedText.trim());
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    addFiles(files);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeAttachment = (index: number) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
    setFilePreviews((prev) => prev.filter((_, i) => i !== index));
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleKeepIt = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmedPrimary = primaryInput.trim();
    const trimmedWhy = whyNote.trim();

    if (!trimmedPrimary && !trimmedWhy && attachedFiles.length === 0) {
      setErrorMsg('Add a link, file, or quick note first.');
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    setCapturedWhyNote(trimmedWhy || selectedTags.join(', '));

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
        hostname: selectedKind ? getKindMeta(selectedKind).headerTitle : 'Note',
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
      if (trimmedWhy) {
        noteSegments.push(`Why it matters: ${trimmedWhy}`);
      } else if (selectedTags.length > 0) {
        noteSegments.push(`Why it matters: ${selectedTags.join(', ')}`);
      }

      const kindTitle = selectedKind ? getKindMeta(selectedKind).headerTitle : 'Note';
      const derivedTitle = urlCandidate
        ? `Captured from ${extractDomain(urlCandidate)}`
        : attachedFiles[0]?.name.replace(/\.[^/.]+$/, '') ||
          trimmedWhy.split('\n')[0].slice(0, 48) ||
          trimmedPrimary.split('\n')[0].slice(0, 48) ||
          `${kindTitle} note`;

      const data: CaptureData = {
        title: derivedTitle,
        link: urlCandidate ?? undefined,
        description: noteSegments.join('\n\n') || undefined,
        categoryHints: selectedTags.length > 0 ? selectedTags : undefined,
        screenshots: imageFiles.length > 0 ? imageFiles : undefined,
        screenshotPreviews: filePreviews
          .map((p) => p.url)
          .filter((u): u is string => Boolean(u)),
        captureKind: selectedKind ?? undefined,
        whyNote: trimmedWhy || (selectedTags.length > 0 ? selectedTags.join(', ') : undefined),
        attachedFileNames: nonImageNames.length > 0 ? nonImageNames : undefined,
        goalChoice,
        destination: 'new_chat',
        sourceInfo: {
          origin: urlCandidate ? extractDomain(urlCandidate) : kindTitle,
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

  const handleBackToHomeMenu = () => {
    resetState();
    setActiveGreeting(pickGreetingForPanelOpen());
  };

  const handleEditAndRetry = () => {
    setProgressState(null);
    setErrorMsg(null);
    setIsSubmitting(false);
  };

  const activeKind = selectedKind || 'opportunity';
  const kindMeta = getKindMeta(activeKind);
  const canKeep =
    primaryInput.trim().length > 0 ||
    whyNote.trim().length > 0 ||
    selectedTags.length > 0 ||
    attachedFiles.length > 0;

  const renderStepStatus = (
    stepState: 'pending' | 'active' | 'done' | 'error',
    label: string,
    detail?: string
  ) => {
    return (
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex-shrink-0">
          {stepState === 'done' && (
            <CheckCircle2 className="w-4 h-4 text-[#0066D6]" strokeWidth={2} />
          )}
          {stepState === 'active' && (
            <Loader2 className="w-4 h-4 text-[#0066D6] animate-spin" strokeWidth={2} />
          )}
          {stepState === 'error' && (
            <AlertCircle className="w-4 h-4 text-[#8E3A24]" strokeWidth={2} />
          )}
          {stepState === 'pending' && (
            <span className="block w-4 h-4 rounded-full border border-[#CFC5B1] bg-[#F5EFE2]" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p
            className={`text-[13px] font-medium leading-tight ${
              stepState === 'pending'
                ? 'text-[#848B84]'
                : stepState === 'error'
                  ? 'text-[#8E3A24]'
                  : 'text-[#252C27]'
            }`}
          >
            {label}
          </p>
          {detail && (
            <p className="text-[11.5px] text-[#5D655E] leading-snug mt-0.5 truncate">
              {detail}
            </p>
          )}
        </div>
      </div>
    );
  };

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
          if (!isSubmitting) onClose();
        }}
        className="fixed inset-0 z-[140] bg-[#1D221D]/10 animate-fade-in"
      />

      {/* Tactile Warm Ivory Note-Paper Sheet unfolding above bottom-right FAB */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-pad-title"
        className="fixed bottom-24 right-4 sm:right-6 z-[150] w-[calc(100vw-2rem)] sm:w-[376px] h-[548px] max-h-[calc(100dvh-7rem)] animate-note-unfold"
        style={{
          filter:
            'drop-shadow(0 16px 34px rgba(32, 26, 18, 0.14)) drop-shadow(0 3px 10px rgba(32, 26, 18, 0.06))',
        }}
      >
        <div
          className="relative w-full h-full bg-[#FAF5EA] border border-[#E2D9C7] rounded-tl-[16px] rounded-bl-[16px] rounded-br-[16px] flex flex-col overflow-hidden"
          style={{
            clipPath:
              'polygon(0 0, calc(100% - 22px) 0, 100% 22px, 100% 100%, 0 100%)',
          }}
        >
          {/* Tiny Top-Right Dog-Ear Fold */}
          <svg
            width="22"
            height="22"
            viewBox="0 0 22 22"
            fill="none"
            aria-hidden="true"
            className="absolute top-0 right-0 pointer-events-none select-none z-20"
          >
            <path
              d="M0 0 L22 22 L0 22 Z"
              fill="rgba(37, 44, 39, 0.06)"
              transform="translate(-1.5, 2)"
            />
            <path
              d="M0 0 L22 22 L3 22 C1.343 22 0 20.657 0 19 Z"
              fill="#EFE6D3"
              stroke="#DDD3BF"
              strokeWidth="1"
              strokeLinejoin="round"
            />
          </svg>

          {/* Subtle close control clear of the dog-ear */}
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close capture note"
            className="absolute top-3.5 right-7 z-20 w-7 h-7 rounded-md flex items-center justify-center text-[#6B726B] hover:text-[#252C27] hover:bg-[#ECE4D2]/80 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>

          {showHowItWorks ? (
            /* ── HOW IT WORKS GUIDE ── */
            <div className="flex flex-col h-full px-6 pt-5 pb-5">
              <div className="flex items-center gap-2 pr-8 mb-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setShowHowItWorks(false)}
                  aria-label="Back to capture options"
                  className="w-7 h-7 -ml-1.5 rounded-md flex items-center justify-center text-[#5D655E] hover:text-[#252C27] hover:bg-[#ECE4D2]/80 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
                </button>
                <h2
                  id="capture-pad-title"
                  className="font-note-serif text-[21px] font-semibold leading-tight text-[#252C27]"
                >
                  How CLNCH capture works
                </h2>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-3.5 pr-0.5">
                {/* Visual illustration */}
                <div className="rounded-xl border border-[#DDD4C2] overflow-hidden bg-[#070807] shadow-xs">
                  <img
                    src="/assets/aistudio/image_0be9ed55.png"
                    alt="Share to CLNCH: copy a link, take a photo or screenshot, or write or paste text"
                    className="w-full h-auto block object-cover"
                  />
                </div>

                {/* Step 1 */}
                <div className="rounded-xl border border-[#E2D9C7] bg-[#F6EFE0]/70 p-3 space-y-1">
                  <p className="text-[12.5px] font-semibold text-[#0066D6]">
                    1. Bring anything in
                  </p>
                  <p className="text-[12.5px] text-[#3E453F] leading-relaxed">
                    Copy a link, capture a photo or screenshot, or simply write or paste words.
                  </p>
                </div>

                {/* Step 2 */}
                <div className="rounded-xl border border-[#E2D9C7] bg-[#F6EFE0]/70 p-3 space-y-1.5">
                  <p className="text-[12.5px] font-semibold text-[#0066D6]">
                    2. Let CLNCH make it easier to…
                  </p>
                  <ul className="space-y-1.5 text-[12px] text-[#3E453F] leading-snug">
                    <li className="flex items-start gap-2">
                      <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#0066D6] flex-shrink-0" />
                      <span>
                        <strong className="font-medium text-[#252C27]">Remember why it matters</strong> — save your quick reason before moving on.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#0066D6] flex-shrink-0" />
                      <span>
                        <strong className="font-medium text-[#252C27]">Pull out key details</strong> — extract deadlines, requirements, and context automatically.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#0066D6] flex-shrink-0" />
                      <span>
                        <strong className="font-medium text-[#252C27]">Pick up right in chat</strong> — open a focused thread ready to assess fit or take action.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#0066D6] flex-shrink-0" />
                      <span>
                        <strong className="font-medium text-[#252C27]">Recover it later</strong> — keep links, ideas, and active goals connected in one place.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="pt-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setShowHowItWorks(false)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0066D6] hover:bg-[#0052B0] text-white text-[14px] font-medium shadow-[0_2px_8px_rgba(0,102,214,0.22)] transition-colors cursor-pointer"
                >
                  Got it
                </button>
              </div>
            </div>
          ) : !selectedKind ? (
            /* ── STATE 1: INITIAL NOTE PAD MENU (CAPTURE FLOAT HOME) ── */
            <div className="flex flex-col h-full px-6 pt-5 pb-4 overflow-y-auto no-scrollbar">
              {/* Top header with ? help icon on the left and greeting/helper on its right */}
              <div className="flex items-start gap-2.5 pr-8">
                <button
                  type="button"
                  onClick={() => setShowHowItWorks(true)}
                  aria-label="How fast capture works"
                  title="How it works"
                  className="w-7 h-7 -ml-1 mt-0.5 rounded-full flex items-center justify-center flex-shrink-0 text-[#0066D6] hover:text-[#0052B0] hover:bg-[#E5F3FC]/85 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer"
                >
                  <HelpCircle className="w-[18px] h-[18px]" strokeWidth={1.7} />
                </button>

                <div className="min-w-0 flex-1">
                  <h2
                    id="capture-pad-title"
                    className="font-note-serif text-[21px] font-semibold leading-tight text-[#252C27]"
                  >
                    {activeGreeting.heading}
                  </h2>
                  <p className="text-[12.5px] leading-snug text-[#5D655E] mt-1">
                    {activeGreeting.helper}
                  </p>
                </div>
              </div>

              <nav
                aria-label="What are you capturing?"
                className="mt-3.5 flex flex-col gap-2"
              >
                {CAPTURE_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleChooseOption(option.id)}
                      className={`group w-full flex items-center gap-3 px-2.5 py-2 rounded-[12px] border text-left text-[14.5px] font-semibold text-[#252C27] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer ${option.cardClass}`}
                    >
                      <span
                        className={`w-8 h-8 rounded-[9px] flex items-center justify-center flex-shrink-0 ${option.iconBgClass} ${option.iconTextClass}`}
                        aria-hidden="true"
                      >
                        <Icon className="w-[17px] h-[17px]" strokeWidth={1.7} />
                      </span>
                      <span className="flex-1 truncate">{option.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="h-px bg-[#E3DAC8] my-3" aria-hidden="true" />

              <div>
                <button
                  type="button"
                  onClick={handlePasteAnythingClick}
                  className="w-full flex items-center gap-3 px-2 py-1.5 -mx-2 rounded-[12px] text-left hover:bg-[#EFE8D7]/80 active:bg-[#E9E0CB] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer"
                >
                  <span
                    className="w-9 h-9 rounded-[10px] bg-[#E2EAD7] text-[#3F5B31] flex items-center justify-center flex-shrink-0"
                    aria-hidden="true"
                  >
                    <Clipboard className="w-[18px] h-[18px]" strokeWidth={1.7} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-[#252C27] leading-snug">
                      Paste anything
                    </div>
                    <div className="text-[11.5px] text-[#5D655E] leading-snug mt-0.5">
                      A link or copied text is a good start.
                    </div>
                  </div>
                </button>
              </div>

              <p className="mt-auto pt-2 text-[11px] text-[#616961] leading-snug">
                Why it matters? (Add context now or after capture)
              </p>
            </div>
          ) : progressState ? (
            /* ── STATE 3: LIVE CHECKING -> PROCESSING -> ANALYSIS -> VIEW IN CHAT + BACK ── */
            <div className="flex flex-col h-full px-6 pt-5 pb-5">
              <div className="pr-8 mb-3 flex-shrink-0">
                <h2
                  id="capture-pad-title"
                  className="font-note-serif text-[21px] font-semibold leading-tight text-[#252C27]"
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
                  <p className="text-[12px] text-[#5D655E] mt-0.5 truncate">
                    {progressState.hostname}
                  </p>
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-3 pr-0.5">
                {/* Progressive Stage Checklist */}
                {isUrlCapture ? (
                  (() => {
                    const { step1, step2, step3 } = getUrlStepStates();
                    return (
                      <div className="rounded-xl border border-[#E2D9C7] bg-[#F6EFE0]/70 p-3 space-y-2.5">
                        {renderStepStatus(
                          step1,
                          step1 === 'active' ? 'Checking URL…' : 'URL checked',
                          progressState.preview?.author
                            ? `Verified ${progressState.hostname || 'link'} · ${progressState.preview.author}`
                            : progressState.hostname
                              ? `Verified ${progressState.hostname}`
                              : undefined
                        )}
                        {renderStepStatus(
                          step2,
                          step2 === 'active'
                            ? 'Processing source…'
                            : step2 === 'done'
                              ? 'Source processed'
                              : 'Process source',
                          step2 === 'active'
                            ? `Checking content from ${progressState.hostname || 'source'}…`
                            : step2 === 'done'
                              ? progressState.sourceProvider
                                ? `Retrieved via ${progressState.sourceProvider.replace(/_/g, ' ')}`
                                : 'Content retrieved'
                              : undefined
                        )}
                        {renderStepStatus(
                          step3,
                          step3 === 'active'
                            ? 'Analyzing source…'
                            : step3 === 'done'
                              ? 'Analysis complete'
                              : 'Analyze & open conversation',
                          step3 === 'active'
                            ? 'Summarizing key details and saving thread…'
                            : step3 === 'done'
                              ? 'Saved to workspace & chat created'
                              : undefined
                        )}
                      </div>
                    );
                  })()
                ) : (
                  <div className="rounded-xl border border-[#E2D9C7] bg-[#F6EFE0]/70 p-3 space-y-2">
                    {renderStepStatus(
                      progressState.stage === 'complete'
                        ? 'done'
                        : progressState.stage === 'error'
                          ? 'error'
                          : 'active',
                      progressState.stage === 'complete'
                        ? 'Saved & opened conversation'
                        : 'Saving to workspace…'
                    )}
                  </div>
                )}

                {/* Live Source & Analysis Preview Card (shown in the process & after completion) */}
                {(progressState.preview || progressState.extraction || capturedWhyNote) &&
                  progressState.stage !== 'error' && (
                    <div className="rounded-xl border border-[#DDD4C2] bg-[#FBF9F3] p-3.5 space-y-2">
                      {progressState.extraction ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-[#0066D6]">
                              <Ticket className="w-3 h-3" aria-hidden="true" />
                              {formatCaptureCategoryLabel(progressState.extraction.category)}
                            </span>
                            {progressState.extraction.organization && (
                              <span className="text-[11px] text-[#5D655E] truncate max-w-[170px]">
                                {progressState.extraction.organization}
                              </span>
                            )}
                          </div>

                          <h3 className="text-[14px] font-semibold text-[#252C27] leading-snug">
                            {progressState.extraction.title}
                          </h3>

                          {progressState.extraction.description && (
                            <p className="text-[12.5px] text-[#454D47] leading-relaxed line-clamp-4">
                              {progressState.extraction.description}
                            </p>
                          )}

                          {(progressState.extraction.deadline ||
                            progressState.extraction.award_value ||
                            progressState.extraction.location) && (
                            <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[11.5px] text-[#5D655E]">
                              {progressState.extraction.deadline && (
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-[#0066D6]" />
                                  {progressState.extraction.deadline}
                                </span>
                              )}
                              {progressState.extraction.location && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-[#0066D6]" />
                                  {progressState.extraction.location}
                                </span>
                              )}
                              {progressState.extraction.award_value && (
                                <span className="font-medium text-[#252C27]">
                                  {progressState.extraction.award_value}
                                </span>
                              )}
                            </div>
                          )}

                          {progressState.extraction.requirements &&
                            progressState.extraction.requirements.length > 0 && (
                              <p className="text-[11px] text-[#5D655E] pt-0.5">
                                {progressState.extraction.requirements.length} key requirement
                                {progressState.extraction.requirements.length === 1 ? '' : 's'} identified
                              </p>
                            )}
                        </>
                      ) : (
                        <>
                          {(progressState.preview?.siteName || progressState.preview?.author) && (
                            <p className="text-[11px] font-medium uppercase tracking-wide text-[#0066D6]">
                              {progressState.preview.author || progressState.preview.siteName}
                            </p>
                          )}
                          {progressState.preview?.title && (
                            <h3 className="text-[13.5px] font-semibold text-[#252C27] leading-snug line-clamp-2">
                              {progressState.preview.title}
                            </h3>
                          )}
                          {(progressState.sourceSnippet || progressState.preview?.snippet) && (
                            <p className="text-[12px] text-[#5D655E] leading-relaxed line-clamp-3">
                              {progressState.sourceSnippet || progressState.preview?.snippet}
                            </p>
                          )}
                        </>
                      )}

                      {capturedWhyNote && (
                        <div className="pt-1.5 mt-1 border-t border-[#EAE2D1]">
                          <p className="text-[11px] text-[#5D655E]">
                            <span className="font-medium text-[#252C27]">Why it matters:</span>{' '}
                            {capturedWhyNote}
                          </p>
                        </div>
                      )}

                      {progressState.stage === 'complete' && (
                        <div className="pt-1.5 mt-1 border-t border-[#EAE2D1] flex items-center gap-1.5 text-[11px]">
                          <Target className="w-3.5 h-3.5 text-[#0066D6] flex-shrink-0" aria-hidden="true" />
                          {progressState.matchedGoal ? (
                            <span className="text-[#252C27]">
                              Linked to <strong className="font-semibold">{progressState.matchedGoal.title}</strong>
                            </span>
                          ) : progressState.classification && progressState.classification.domain !== 'other' ? (
                            <span className="text-[#5D655E]">
                              Classified as <strong className="font-medium text-[#252C27]">{progressState.classification.label}</strong> · Kept unlinked (you can link or create a goal in chat)
                            </span>
                          ) : (
                            <span className="text-[#5D655E]">
                              Saved as an independent capture
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                {progressState.stage === 'error' && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#DFB9AF] bg-[#FBF1EE] p-3.5 text-[12.5px] text-[#8E3A24] leading-relaxed"
                  >
                    {progressState.error || 'Could not process this link. Try again.'}
                  </div>
                )}
              </div>

              {/* Bottom Controls: View in chat + Back underneath */}
              <div className="pt-3 flex-shrink-0 flex flex-col gap-2">
                {progressState.stage === 'complete' && progressState.sessionId && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (progressState.sessionId) {
                          onOpenChat?.(progressState.sessionId);
                        }
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#0066D6] hover:bg-[#0052B0] active:scale-[0.99] text-white text-[14px] font-medium shadow-[0_2px_8px_rgba(0,102,214,0.22)] transition-all flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066D6] cursor-pointer"
                    >
                      <span>View in chat</span>
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={handleBackToHomeMenu}
                      className="w-full py-2 px-4 rounded-xl border border-[#DDD4C2] bg-[#F0E9D8]/70 hover:bg-[#E7DEC9] text-[#252C27] text-[13.5px] font-medium transition-colors flex items-center justify-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066D6] cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back</span>
                    </button>
                  </>
                )}

                {progressState.stage === 'error' && (
                  <>
                    <button
                      type="button"
                      onClick={handleEditAndRetry}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#0066D6] hover:bg-[#0052B0] text-white text-[13.5px] font-medium transition-colors cursor-pointer"
                    >
                      Edit &amp; try again
                    </button>
                    <button
                      type="button"
                      onClick={handleBackToHomeMenu}
                      className="w-full py-2 px-4 rounded-xl border border-[#DDD4C2] bg-[#F0E9D8]/70 hover:bg-[#E7DEC9] text-[#252C27] text-[13.5px] font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back</span>
                    </button>
                  </>
                )}

                {progressState.stage !== 'complete' && progressState.stage !== 'error' && (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 rounded-xl bg-[#8BBCEB] text-white text-[13.5px] font-medium flex items-center justify-center gap-2 cursor-not-allowed"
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
            /* ── STATE 2: QUICK STICKY-PAD NOTE INPUT ── */
            <form
              onSubmit={handleKeepIt}
              className="flex flex-col h-full px-6 pt-5 pb-5"
            >
              <div className="flex items-center gap-2 pr-8 mb-3.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedKind(null);
                    setErrorMsg(null);
                  }}
                  disabled={isSubmitting}
                  aria-label="Back to capture options"
                  className="w-7 h-7 -ml-1.5 rounded-md flex items-center justify-center text-[#5D655E] hover:text-[#252C27] hover:bg-[#ECE4D2]/80 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
                </button>
                <h2
                  id="capture-pad-title"
                  className="font-note-serif text-[22px] font-semibold leading-tight text-[#252C27]"
                >
                  {kindMeta.headerTitle}
                </h2>
              </div>

              <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto no-scrollbar">
                {/* Large Link / Screenshot / Note Input Area */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isDragging) setIsDragging(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                  }}
                  onDrop={handleDrop}
                  className={`relative rounded-xl border transition-colors ${
                    isDragging
                      ? 'border-[#0066D6] bg-[#E5F3FC]'
                      : 'border-[#DDD4C2] bg-[#FBF9F3] focus-within:border-[#0066D6]'
                  }`}
                >
                  <textarea
                    ref={primaryInputRef}
                    rows={3}
                    value={primaryInput}
                    onChange={(e) => setPrimaryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canKeep) {
                        e.preventDefault();
                        void handleKeepIt();
                      }
                    }}
                    placeholder={kindMeta.primaryPlaceholder}
                    aria-label={kindMeta.headerTitle}
                    className="w-full bg-transparent px-3 pt-2.5 pb-7 text-[13.5px] leading-relaxed text-[#252C27] placeholder:text-[#848B84] focus:outline-none resize-none"
                  />

                  {kindMeta.showUploadTrigger && (
                    <div className="absolute right-2 bottom-1.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-[#004B9E] hover:text-[#0066D6] hover:bg-[#E5F3FC] transition-colors focus-visible:outline-2 focus-visible:outline-[#0066D6] cursor-pointer"
                      >
                        <Upload className="w-3 h-3" strokeWidth={1.6} aria-hidden="true" />
                        <span>Upload</span>
                      </button>
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={kindMeta.acceptFiles}
                    multiple
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>

                {/* Attached file / screenshot chips */}
                {filePreviews.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {filePreviews.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg bg-[#EFE8D7] border border-[#DDD4C2] text-[11px] text-[#252C27] max-w-full"
                      >
                        {item.url ? (
                          <img
                            src={item.url}
                            alt={item.name}
                            className="w-5 h-5 rounded object-cover flex-shrink-0"
                          />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-[#0066D6] flex-shrink-0" />
                        )}
                        <span className="truncate max-w-[140px]">{item.name}</span>
                        <button
                          type="button"
                          onClick={() => removeAttachment(idx)}
                          aria-label={`Remove ${item.name}`}
                          className="text-[#666E67] hover:text-[#252C27] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Prominent "Why it matters?" Note Area */}
                <div className="space-y-1">
                  <label
                    htmlFor="capture-why-note"
                    className="block text-[13px] font-medium text-[#252C27]"
                  >
                    Why it matters?
                  </label>
                  <textarea
                    id="capture-why-note"
                    ref={whyInputRef}
                    rows={3}
                    value={whyNote}
                    onChange={(e) => setWhyNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canKeep) {
                        e.preventDefault();
                        void handleKeepIt();
                      }
                    }}
                    placeholder={kindMeta.whyPlaceholder}
                    className="w-full rounded-xl border border-[#DDD4C2] bg-[#FBF9F3] px-3 py-2.5 text-[13.5px] leading-relaxed text-[#252C27] placeholder:text-[#848B84] focus:outline-none focus:border-[#0066D6] resize-none transition-colors"
                  />
                </div>

                {/* Small Idea Icon + Randomized Why-It-Matters Selector */}
                <div className="space-y-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowReasonIdeas((prev) => {
                          const next = !prev;
                          if (next) {
                            setReasonIdeas(pickRandomReasonIdeas(6));
                          }
                          return next;
                        });
                      }}
                      aria-expanded={showReasonIdeas}
                      aria-label="Suggest reasons why it matters"
                      title="Suggest reasons why it matters"
                      className={`inline-flex items-center justify-center w-7 h-7 rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer ${
                        showReasonIdeas
                          ? 'bg-[#E5F3FC] text-[#004B9E] border-[#8CCCF2]'
                          : 'bg-[#F0E9D8] text-[#43532B] border-[#DDD4C2] hover:border-[#8CCCF2] hover:text-[#0066D6]'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5" strokeWidth={1.7} />
                    </button>

                    {selectedTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={true}
                        onClick={() => toggleTag(tag)}
                        className="rounded-full px-3 py-1 text-[12px] font-medium border bg-[#E5F3FC] text-[#004B9E] border-[#8CCCF2] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>

                  {showReasonIdeas && (
                    <div
                      role="group"
                      aria-label="Random ideas for why it matters"
                      className="rounded-xl border border-[#E2D9C7] bg-[#F6EFE0]/80 p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <span className="text-[11px] font-medium text-[#5D655E]">
                          Pick a quick reason
                        </span>
                        <button
                          type="button"
                          onClick={() => setReasonIdeas(pickRandomReasonIdeas(6))}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0066D6] hover:text-[#0052B0] cursor-pointer"
                        >
                          <Shuffle className="w-3 h-3" />
                          <span>More</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {reasonIdeas.map((idea) => {
                          const isSelected = selectedTags.includes(idea);
                          return (
                            <button
                              key={idea}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => toggleTag(idea)}
                              className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0066D6] cursor-pointer ${
                                isSelected
                                  ? 'bg-[#E5F3FC] text-[#004B9E] border-[#8CCCF2]'
                                  : 'bg-[#FBF9F3] text-[#4F5751] border-[#DDD4C2] hover:border-[#8CCCF2] hover:text-[#252C27]'
                              }`}
                            >
                              {idea}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {activeGoals.length > 0 && (
                  <div className="space-y-1 pt-0.5">
                    <label
                      htmlFor="capture-goal-select"
                      className="flex items-center gap-1.5 text-[12px] font-medium text-[#252C27]"
                    >
                      <Target className="w-3.5 h-3.5 text-[#0066D6]" aria-hidden="true" />
                      <span>Goal</span>
                    </label>
                    <select
                      id="capture-goal-select"
                      value={goalChoice}
                      onChange={(e) => setGoalChoice(e.target.value)}
                      className="w-full rounded-xl border border-[#DDD4C2] bg-[#FBF9F3] px-3 py-2 text-[12.5px] text-[#252C27] focus:outline-none focus:border-[#0066D6] transition-colors cursor-pointer"
                    >
                      <option value="auto">Auto-match (only if it fits an active goal)</option>
                      <option value="none">Keep unlinked</option>
                      {activeGoals.map((goal) => (
                        <option key={goal.id} value={goal.id}>
                          Link to: {goal.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {errorMsg && (
                  <p className="text-[11.5px] text-[#8E3A24] leading-snug" role="alert">
                    {errorMsg}
                  </p>
                )}
              </div>

              {/* Primary CLNCH Blue CTA at the Bottom */}
              <div className="pt-3 flex-shrink-0">
                <button
                  type="submit"
                  disabled={!canKeep || isSubmitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0066D6] hover:bg-[#0052B0] active:scale-[0.99] text-white text-[14px] font-medium shadow-[0_2px_8px_rgba(0,102,214,0.22)] transition-all disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066D6] cursor-pointer"
                >
                  {isSubmitting && (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>{isSubmitting ? 'Checking URL...' : 'Keep it'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
