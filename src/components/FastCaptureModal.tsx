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
  Compass,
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
  Sparkles,
} from 'lucide-react';
import type { InteractiveCaptureProgress } from '../context/FastCaptureContext';

export interface CaptureData {
  title?: string;
  link?: string;
  description?: string;
  categoryHints?: string[];
  screenshots?: File[];
  screenshotPreviews?: string[];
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
}

const CAPTURE_OPTIONS: CaptureOption[] = [
  { id: 'webpage', label: 'A webpage', title: 'Webpage', icon: Globe },
  { id: 'screenshot', label: 'A screenshot', title: 'Screenshot', icon: ImageIcon },
  { id: 'document', label: 'A document', title: 'Document', icon: FileText },
  { id: 'opportunity', label: 'An opportunity', title: 'Opportunity', icon: Compass },
  { id: 'conversation', label: 'A conversation', title: 'Conversation', icon: MessageSquare },
  { id: 'idea', label: 'An idea', title: 'Idea', icon: Lightbulb },
];

const NOTE_TAGS = ['Find Scholarships', 'Career Search'] as const;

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
        headerTitle: 'Webpage',
        primaryPlaceholder: 'Paste a webpage link or excerpt.',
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
  const [selectedKind, setSelectedKind] = useState<CaptureKind | null>(null);
  const [primaryInput, setPrimaryInput] = useState('');
  const [whyNote, setWhyNote] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>(['Find Scholarships']);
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
    setPrimaryInput('');
    setWhyNote('');
    setSelectedTags(['Find Scholarships']);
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
    setCapturedWhyNote(trimmedWhy);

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
        noteSegments.push(`Why it mattered: ${trimmedWhy}`);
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
            <CheckCircle2 className="w-4 h-4 text-[#215B52]" strokeWidth={2} />
          )}
          {stepState === 'active' && (
            <Loader2 className="w-4 h-4 text-[#215B52] animate-spin" strokeWidth={2} />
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
        className="fixed bottom-24 right-4 sm:right-6 z-[150] w-[calc(100vw-2rem)] sm:w-[376px] h-[516px] max-h-[calc(100dvh-7.5rem)] animate-note-unfold"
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
            className="absolute top-3.5 right-7 z-20 w-7 h-7 rounded-md flex items-center justify-center text-[#6B726B] hover:text-[#252C27] hover:bg-[#ECE4D2]/80 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#215B52] disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>

          {!selectedKind ? (
            /* ── STATE 1: INITIAL NOTE PAD MENU (CAPTURE FLOAT HOME) ── */
            <div className="flex flex-col h-full px-6 pt-5 pb-4 overflow-y-auto no-scrollbar">
              <div className="pr-8">
                <h2
                  id="capture-pad-title"
                  className="font-note-serif text-[22px] font-semibold leading-tight text-[#252C27]"
                >
                  {activeGreeting.heading}
                </h2>
                <p className="text-[12.5px] leading-snug text-[#5D655E] mt-1">
                  {activeGreeting.helper}
                </p>
              </div>

              <nav
                aria-label="What are you capturing?"
                className="mt-4 flex flex-col gap-0.5"
              >
                {CAPTURE_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleChooseOption(option.id)}
                      className="group w-full flex items-center gap-3 px-2.5 py-2 -mx-2.5 rounded-xl text-left text-[14px] font-medium text-[#252C27] hover:bg-[#EFE8D7]/85 active:bg-[#E9E0CB] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#215B52] cursor-pointer"
                    >
                      <Icon
                        className="w-[17px] h-[17px] text-[#215B52] group-hover:text-[#194941] flex-shrink-0 transition-colors"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span className="flex-1 truncate">{option.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="h-px bg-[#E3DAC8] my-2.5" aria-hidden="true" />

              <div>
                <button
                  type="button"
                  onClick={handlePasteAnythingClick}
                  className="w-full flex items-start gap-3 px-2.5 py-2 -mx-2.5 rounded-xl text-left hover:bg-[#EFE8D7]/85 active:bg-[#E9E0CB] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#215B52] cursor-pointer"
                >
                  <Clipboard
                    className="w-[17px] h-[17px] text-[#43532B] flex-shrink-0 mt-0.5"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#252C27] leading-snug">
                      Paste anything
                    </div>
                    <div className="text-[11.5px] text-[#5D655E] leading-snug mt-0.5">
                      A link or copied text is a good start.
                    </div>
                  </div>
                </button>
              </div>

              <p className="mt-auto pt-2 text-[11px] text-[#616961] leading-snug">
                Why did it matter? (Add context after capture)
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
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-[#215B52]">
                              <Sparkles className="w-3 h-3" aria-hidden="true" />
                              {progressState.extraction.category || 'Analysis'}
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
                                  <Calendar className="w-3 h-3 text-[#215B52]" />
                                  {progressState.extraction.deadline}
                                </span>
                              )}
                              {progressState.extraction.location && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-[#215B52]" />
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
                            <p className="text-[11px] font-medium uppercase tracking-wide text-[#215B52]">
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
                            <span className="font-medium text-[#252C27]">Why it mattered:</span>{' '}
                            {capturedWhyNote}
                          </p>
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
                      className="w-full py-2.5 px-4 rounded-xl bg-[#215B52] hover:bg-[#194941] active:scale-[0.99] text-white text-[14px] font-medium shadow-[0_2px_8px_rgba(33,91,82,0.18)] transition-all flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#215B52] cursor-pointer"
                    >
                      <span>View in chat</span>
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={handleBackToHomeMenu}
                      className="w-full py-2 px-4 rounded-xl border border-[#DDD4C2] bg-[#F0E9D8]/70 hover:bg-[#E7DEC9] text-[#252C27] text-[13.5px] font-medium transition-colors flex items-center justify-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#215B52] cursor-pointer"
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
                      className="w-full py-2.5 px-4 rounded-xl bg-[#215B52] hover:bg-[#194941] text-white text-[13.5px] font-medium transition-colors cursor-pointer"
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
                    className="w-full py-2.5 px-4 rounded-xl bg-[#215B52]/70 text-white text-[13.5px] font-medium flex items-center justify-center gap-2 cursor-not-allowed"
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
                  className="w-7 h-7 -ml-1.5 rounded-md flex items-center justify-center text-[#5D655E] hover:text-[#252C27] hover:bg-[#ECE4D2]/80 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#215B52] cursor-pointer"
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
                      ? 'border-[#215B52] bg-[#EBF3EE]'
                      : 'border-[#DDD4C2] bg-[#FBF9F3] focus-within:border-[#215B52]'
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
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-[#43532B] hover:text-[#215B52] hover:bg-[#EFE8D7] transition-colors focus-visible:outline-2 focus-visible:outline-[#215B52] cursor-pointer"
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
                          <FileText className="w-3.5 h-3.5 text-[#215B52] flex-shrink-0" />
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

                {/* Prominent "Why did this matter?" Note Area */}
                <div className="space-y-1">
                  <label
                    htmlFor="capture-why-note"
                    className="block text-[13px] font-medium text-[#252C27]"
                  >
                    Why did this matter?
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
                    className="w-full rounded-xl border border-[#DDD4C2] bg-[#FBF9F3] px-3 py-2.5 text-[13.5px] leading-relaxed text-[#252C27] placeholder:text-[#848B84] focus:outline-none focus:border-[#215B52] resize-none transition-colors"
                  />
                </div>

                {/* Soft Pill-Shaped Goal Tags */}
                <div
                  role="group"
                  aria-label="Connect to goals"
                  className="flex flex-wrap items-center gap-2 pt-0.5"
                >
                  {NOTE_TAGS.map((tag) => {
                    const isSelected = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleTag(tag)}
                        className={`rounded-full px-3 py-1 text-[12px] font-medium border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#215B52] cursor-pointer ${
                          isSelected
                            ? 'bg-[#DCEAE3] text-[#1D4E46] border-[#9EC5B9]'
                            : 'bg-[#F0E9D8] text-[#4F5751] border-[#DDD4C2] hover:border-[#BFC9B2] hover:text-[#252C27]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>

                {errorMsg && (
                  <p className="text-[11.5px] text-[#8E3A24] leading-snug" role="alert">
                    {errorMsg}
                  </p>
                )}
              </div>

              {/* Primary Teal CTA at the Bottom */}
              <div className="pt-3 flex-shrink-0">
                <button
                  type="submit"
                  disabled={!canKeep || isSubmitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#215B52] hover:bg-[#194941] active:scale-[0.99] text-white text-[14px] font-medium shadow-[0_2px_8px_rgba(33,91,82,0.18)] transition-all disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#215B52] cursor-pointer"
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
