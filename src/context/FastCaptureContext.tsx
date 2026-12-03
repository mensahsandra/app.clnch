import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, CheckCircle2, AlertCircle, Link2 } from 'lucide-react';
import {
  extractOpportunity,
  extractionToOpportunity,
} from '../services/intelligenceService';
import { useOpportunities } from './OpportunitiesContext';
import { useAuth } from './AuthContext';
import { supabase } from '../services/supabase';
import { analytics } from '../services/analytics';
import { createConversationSession, appendSessionMessage } from '../services/sessionService';
import type { Opportunity } from '../types';

type CaptureStatus = 'idle' | 'processing' | 'success' | 'error';

interface CaptureContext {
  description?: string;
  categoryHints?: string[];
  screenshots?: File[];
}

interface FastCaptureContextValue {
  status: CaptureStatus;
  message: string;
  captureFromClipboard: () => Promise<void>;
  captureUrl: (url: string, context?: CaptureContext) => Promise<void>;
}

const FastCaptureContext = createContext<FastCaptureContextValue | null>(null);

function extractUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (match) return match[0].replace(/[.,;:!?)]+$/, '');
  if (/^[\w-]+\.(com|org|net|io|dev|co|edu|gov)(\/\S*)?$/i.test(text.trim())) {
    return `https://${text.trim()}`;
  }
  return null;
}

function CaptureToast({
  status,
  message,
  onDismiss,
}: {
  status: CaptureStatus;
  message: string;
  onDismiss: () => void;
}) {
  if (status === 'idle') return null;

  const styles = {
    processing: 'bg-charcoal text-white border-charcoal',
    success: 'bg-green-50 text-green-800 border-green-200',
    error: 'bg-red-50 text-red-800 border-red-200',
  };

  return (
    <div
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] flex items-center gap-3 px-4 py-3 rounded-xl border shadow-xl text-sm font-medium max-w-md animate-slide-in ${styles[status as keyof typeof styles] ?? styles.processing}`}
      style={{ marginLeft: 28 }}
    >
      {status === 'processing' && <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />}
      {status === 'success' && <CheckCircle2 className="w-4 h-4 flex-shrink-0" />}
      {status === 'error' && <AlertCircle className="w-4 h-4 flex-shrink-0" />}
      <span className="flex-1">{message}</span>
      {status !== 'processing' && (
        <button onClick={onDismiss} className="text-xs opacity-60 hover:opacity-100">
          Dismiss
        </button>
      )}
    </div>
  );
}

export function FastCaptureProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CaptureStatus>('idle');
  const [message, setMessage] = useState('');
  const { addOpportunity } = useOpportunities();
  const { user } = useAuth();
  const navigate = useNavigate();

  const dismiss = useCallback(() => {
    setStatus('idle');
    setMessage('');
  }, []);

  const runCapture = useCallback(
    async (url: string, context?: CaptureContext) => {
      setStatus('processing');
      setMessage(`Understanding ${new URL(url).hostname}…`);

      try {
        const extraction = await extractOpportunity(url, {
          description: context?.description,
          categoryHints: context?.categoryHints,
        });

        const oppFields = extractionToOpportunity(extraction);

        // Persist to Supabase
        let oppId = `fc-${Date.now()}`;

        if (user) {
          const { data, error: insertError } = await supabase
            .from('opportunities')
            .insert({
              title: oppFields.title,
              link: oppFields.link,
              organization: oppFields.org,
              category: oppFields.category,
              requirements: oppFields.requirements ?? [],
              deadline: oppFields.deadline || null,
              status: 'saved',
              location: oppFields.location || null,
              description: oppFields.description || null,
              award_value: oppFields.award_value || null,
              eligibility_regions: oppFields.eligibility_regions || [],
              application_url: oppFields.application_url || null,
              urgency: oppFields.urgency || 'Low',
              user_id: user.id,
            })
            .select()
            .maybeSingle();

          if (!insertError && data) {
            oppId = data.id;
          }
        }

        const opp: Opportunity = {
          id: oppId,
          title: oppFields.title || 'Untitled Opportunity',
          org: oppFields.org || new URL(url).hostname,
          category: oppFields.category || 'fellowship',
          status: 'saved',
          urgency: oppFields.urgency || 'Low',
          daysLeft: oppFields.daysLeft ?? 30,
          deadline: oppFields.deadline,
          link: oppFields.link || url,
          requirements: oppFields.requirements,
          location: oppFields.location,
          description: oppFields.description,
        };

        addOpportunity(opp);

        // Build conversational and natural initial response
        const messageParts = [
          `I've analyzed **${opp.title}** from **${opp.org}**.`,
          opp.description
            ? opp.description.trim()
            : `This is a ${opp.category || 'program'} offering from ${opp.org}.`,
        ];

        const highlights: string[] = [];
        if (opp.deadline) highlights.push(`Deadline: **${opp.deadline}**`);
        if (opp.award_value) highlights.push(`Funding: **${opp.award_value}**`);
        if (opp.location) highlights.push(`Location: **${opp.location}**`);
        if (opp.requirements && opp.requirements.length > 0) {
          highlights.push(`${opp.requirements.length} key requirements identified`);
        }

        if (highlights.length > 0) {
          messageParts.push(`Key particulars: ${highlights.join(' · ')}.`);
        }

        messageParts.push(
          `Take a look at the web preview below. We can check eligibility, assess how closely your background aligns, or start preparing your application.`
        );

        const welcomeText = messageParts.join('\n\n');

        // Create persistent CLNCH conversation session for this captured opportunity
        const session = await createConversationSession({
          title: `${opp.org} — ${opp.title}`,
          org: opp.org,
          link: opp.link,
          opportunityId: opp.id,
          stage: 'understand',
          initialMessage: welcomeText,
        });

        await appendSessionMessage(session.id, 'assistant', welcomeText);

        analytics.trackCaptureEvent('succeeded', {
          category: opp.category,
          hostname: (() => {
            try {
              return new URL(url).hostname;
            } catch {
              return undefined;
            }
          })(),
        });

        setStatus('success');
        setMessage(`Captured: ${opp.title}`);
        navigate(`/chat/${session.id}`);
        setTimeout(dismiss, 4000);
      } catch (err) {
        analytics.trackCaptureEvent('failed', {
          error_message: err instanceof Error ? err.message : 'Capture failed',
        });
        analytics.trackError('fast_capture', err);
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Capture failed');
        setTimeout(dismiss, 5000);
      }
    },
    [addOpportunity, user, navigate, dismiss]
  );

  const captureUrl = useCallback(
    async (url: string, context?: CaptureContext) => {
      const normalized = extractUrlFromText(url);
      if (!normalized) {
        setStatus('error');
        setMessage('No valid URL found');
        setTimeout(dismiss, 3000);
        return;
      }
      await runCapture(normalized, context);
    },
    [runCapture, dismiss]
  );

  const captureFromClipboard = useCallback(async () => {
    analytics.trackCaptureEvent('clipboard_attempted');
    try {
      const text = await navigator.clipboard.readText();
      const url = extractUrlFromText(text);
      if (!url) {
        setStatus('error');
        setMessage('No link in clipboard — copy a URL first');
        setTimeout(dismiss, 3000);
        return;
      }
      await runCapture(url);
    } catch (err) {
      analytics.trackError('fast_capture_clipboard', err);
      setStatus('error');
      setMessage('Allow clipboard access to use Fast-Capture');
      setTimeout(dismiss, 4000);
    }
  }, [runCapture, dismiss]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shared =
      params.get('capture') ||
      params.get('url') ||
      params.get('link') ||
      params.get('text') ||
      params.get('title');
    if (shared) {
      captureUrl(shared);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [captureUrl]);

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text') ?? '';
      const url = extractUrlFromText(text);
      const ke = e as unknown as KeyboardEvent;
      if (url && (ke.metaKey || ke.ctrlKey) && ke.shiftKey) {
        e.preventDefault();
        captureUrl(url);
      }
    };

    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [captureUrl]);

  return (
    <FastCaptureContext.Provider value={{ status, message, captureFromClipboard, captureUrl }}>
      {children}
      <CaptureToast status={status} message={message} onDismiss={dismiss} />
    </FastCaptureContext.Provider>
  );
}

export function useFastCapture() {
  const ctx = useContext(FastCaptureContext);
  if (!ctx) throw new Error('useFastCapture must be used within FastCaptureProvider');
  return ctx;
}

export function FastCaptureIcon() {
  return <Link2 className="w-4 h-4" />;
}
