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
  checkCaptureUrl,
  retrieveCaptureSource,
  analyzeCaptureSource,
  type CheckUrlPreview,
  type ExtractionResult,
} from '../services/intelligenceService';
import { useOpportunities } from './OpportunitiesContext';
import { useAuth } from './AuthContext';
import { useOnboarding } from './OnboardingContext';
import { supabase } from '../services/supabase';
import { analytics } from '../services/analytics';
import { createConversationSession, appendSessionMessage } from '../services/sessionService';
import {
  classifyContentDomain,
  getActiveStoredGoals,
  linkItemToGoal,
  matchClassificationToGoal,
  unlinkItemFromGoal,
  type ContentClassification,
  type StoredGoal,
} from '../services/goalService';
import type { Opportunity } from '../types';
import { persistCaptureRecord } from '../services/workspacePersistence';
import { savePendingCapture } from '../services/pendingCapture';

type CaptureStatus = 'idle' | 'processing' | 'success' | 'error';

export type InteractiveCaptureStage =
  | 'checking_url'
  | 'processing_source'
  | 'analyzing'
  | 'complete'
  | 'error';

export interface InteractiveCaptureProgress {
  stage: InteractiveCaptureStage;
  hostname?: string;
  normalizedUrl?: string;
  sourceType?: 'x_post' | 'webpage';
  preview?: CheckUrlPreview;
  sourceProvider?: string;
  sourceSnippet?: string;
  extraction?: ExtractionResult;
  opportunity?: Opportunity;
  sessionId?: string;
  matchedGoal?: StoredGoal | null;
  classification?: ContentClassification;
  error?: string;
}

interface CaptureContext {
  description?: string;
  categoryHints?: string[];
  screenshots?: File[];
  goalChoice?: 'auto' | 'none' | string;
}

interface FastCaptureContextValue {
  status: CaptureStatus;
  message: string;
  captureFromClipboard: () => Promise<void>;
  captureUrl: (url: string, context?: CaptureContext) => Promise<void>;
  captureUrlInteractive: (
    url: string,
    context?: CaptureContext,
    onProgress?: (progress: InteractiveCaptureProgress) => void
  ) => Promise<{
    sessionId: string;
    opportunity: Opportunity;
    extraction: ExtractionResult;
    matchedGoal: StoredGoal | null;
    classification: ContentClassification;
  }>;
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
  const { profile } = useOnboarding();
  const navigate = useNavigate();

  const dismiss = useCallback(() => {
    setStatus('idle');
    setMessage('');
  }, []);

  const persistCapturedOpportunity = useCallback(
    async (extraction: ExtractionResult, url: string, context?: CaptureContext) => {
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
            source_domain: (() => {
              try {
                return new URL(url).hostname.replace(/^www\./, '');
              } catch {
                return null;
              }
            })(),
            source_title: oppFields.title || null,
            source_content: extraction.page_content || oppFields.description || null,
            original_capture_note: context?.description?.trim() || null,
            user_notes: context?.description?.trim() || null,
            capture_channel: 'web',
            verification_status: extraction.source === 'gemini' ? 'details_extracted' : 'source_captured',
            memory_state: oppFields.deadline ? 'saved' : 'needs_checking',
            captured_at: new Date().toISOString(),
          })
          .select()
          .maybeSingle();

        if (!insertError && data) {
          oppId = data.id;
        } else if (insertError) {
          const fallback = await supabase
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
          if (!fallback.error && fallback.data) {
            oppId = fallback.data.id;
          }
        }
      }

      const opp: Opportunity = {
        id: oppId,
        title: oppFields.title || 'Untitled Opportunity',
        org: oppFields.org || new URL(url).hostname,
        category: oppFields.category || 'fellowship',
        status: 'saved',
        urgency: oppFields.urgency || 'Low',
        daysLeft: oppFields.daysLeft ?? 0,
        deadline: oppFields.deadline,
        link: oppFields.link || url,
        requirements: oppFields.requirements,
        location: oppFields.location,
        description: oppFields.description,
        award_value: oppFields.award_value,
        createdAt: new Date().toISOString(),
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

      if (context?.description?.trim()) {
        await appendSessionMessage(session.id, 'user', context.description.trim());
      }
      await appendSessionMessage(session.id, 'assistant', welcomeText);

      if (user?.id) {
        await persistCaptureRecord({
          userId: user.id,
          legacyId: `sess-${session.id}`,
          captureType: context?.screenshots?.length ? 'screenshot' : 'link',
          title: opp.title,
          sourceUrl: url,
          sourceLabel: opp.org,
          rawContent: extraction.page_content || opp.description,
          userReason: context?.description,
          sessionId: session.id,
          opportunityId: opp.id.startsWith('fc-') ? undefined : opp.id,
        });
      }

      if (context?.screenshots?.length) {
        const attachments = await Promise.all(
          context.screenshots.slice(0, 4).map(
            (file) =>
              new Promise<{ name: string; type: string; dataUrl: string }>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () =>
                  resolve({
                    name: file.name,
                    type: file.type || 'image/png',
                    dataUrl: String(reader.result || ''),
                  });
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(file);
              })
          )
        );
        savePendingCapture(session.id, {
          why: context.description,
          attachments,
          sourceUrl: url,
          title: opp.title,
        });
      } else if (context?.description) {
        savePendingCapture(session.id, {
          why: context.description,
          sourceUrl: url,
          title: opp.title,
        });
      }

      // Classify captured opportunity and link cleanly ONLY when user explicitly selects
      // a goal or when the classified domain strictly matches an existing user goal.
      const classification = classifyContentDomain({
        title: opp.title,
        org: opp.org,
        category: opp.category,
        description: opp.description,
        url: opp.link,
        whyNote: context?.description,
        requirements: opp.requirements,
        awardValue: opp.award_value,
      });

      const activeGoals = getActiveStoredGoals(user?.id, profile);
      const goalChoice = context?.goalChoice || 'auto';
      let matchedGoal: StoredGoal | null = null;

      if (goalChoice === 'none') {
        unlinkItemFromGoal(user?.id, 'opportunity', opp.id);
        unlinkItemFromGoal(user?.id, 'session', session.id);
      } else if (goalChoice !== 'auto') {
        const chosen = activeGoals.find((g) => g.id === goalChoice) || null;
        if (chosen) {
          matchedGoal = chosen;
          linkItemToGoal(user?.id, {
            goalId: chosen.id,
            itemType: 'opportunity',
            itemId: opp.id,
            title: opp.title,
            linkedBy: 'user',
          });
          linkItemToGoal(user?.id, {
            goalId: chosen.id,
            itemType: 'session',
            itemId: session.id,
            title: session.opportunity_title,
            linkedBy: 'user',
          });
        }
      } else {
        const domainMatch = matchClassificationToGoal(activeGoals, classification);
        if (domainMatch) {
          matchedGoal = domainMatch;
          linkItemToGoal(user?.id, {
            goalId: domainMatch.id,
            itemType: 'opportunity',
            itemId: opp.id,
            title: opp.title,
            linkedBy: 'auto_matched',
          });
          linkItemToGoal(user?.id, {
            goalId: domainMatch.id,
            itemType: 'session',
            itemId: session.id,
            title: session.opportunity_title,
            linkedBy: 'auto_matched',
          });
        } else {
          // Do not fall back to unrelated goals (e.g. Career Search for Academic or Funding items)
          unlinkItemFromGoal(user?.id, 'opportunity', opp.id);
          unlinkItemFromGoal(user?.id, 'session', session.id);
        }
      }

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

      return { session, opp, matchedGoal, classification };
    },
    [addOpportunity, user, profile]
  );

  const runCapture = useCallback(
    async (url: string, context?: CaptureContext) => {
      setStatus('processing');
      setMessage(`Understanding ${new URL(url).hostname}…`);

      try {
        const extraction = await extractOpportunity(url, {
          description: context?.description,
          categoryHints: context?.categoryHints,
        });

        const { session, opp } = await persistCapturedOpportunity(extraction, url, context);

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
    [persistCapturedOpportunity, navigate, dismiss]
  );

  const captureUrlInteractive = useCallback(
    async (
      url: string,
      context?: CaptureContext,
      onProgress?: (progress: InteractiveCaptureProgress) => void
    ) => {
      const normalized = extractUrlFromText(url);
      if (!normalized) {
        const msg = 'No valid URL found';
        onProgress?.({ stage: 'error', error: msg });
        throw new Error(msg);
      }

      const initialHostname = (() => {
        try {
          return new URL(normalized).hostname.replace(/^www\./, '');
        } catch {
          return undefined;
        }
      })();

      try {
        // Stage 1: Checking URL
        onProgress?.({
          stage: 'checking_url',
          hostname: initialHostname,
          normalizedUrl: normalized,
        });

        const checkRes = await checkCaptureUrl(normalized);

        // Stage 2: Processing source
        onProgress?.({
          stage: 'processing_source',
          hostname: checkRes.hostname,
          normalizedUrl: checkRes.normalizedUrl,
          sourceType: checkRes.sourceType,
          preview: checkRes.preview,
        });

        const retrieveRes = await retrieveCaptureSource({
          url: checkRes.normalizedUrl,
          prefetchedMarkdown: checkRes.prefetchedMarkdown,
          prefetchedMetadata: checkRes.prefetchedMetadata,
        });

        const cleanSnippet = (
          retrieveRes.metadata?.description ||
          checkRes.preview?.snippet ||
          retrieveRes.markdown.replace(/[#>*_`]/g, ' ').replace(/\s+/g, ' ').trim()
        ).slice(0, 260);

        const mergedPreview: CheckUrlPreview = {
          title: retrieveRes.metadata?.title || checkRes.preview?.title,
          author: checkRes.preview?.author,
          siteName: retrieveRes.metadata?.ogSiteName || checkRes.preview?.siteName || checkRes.hostname,
          snippet: cleanSnippet || undefined,
        };

        // Stage 3: Analyzing source
        onProgress?.({
          stage: 'analyzing',
          hostname: checkRes.hostname,
          normalizedUrl: checkRes.normalizedUrl,
          sourceType: checkRes.sourceType,
          preview: mergedPreview,
          sourceProvider: retrieveRes.source,
          sourceSnippet: cleanSnippet || undefined,
        });

        const extraction = await analyzeCaptureSource({
          url: checkRes.normalizedUrl,
          markdown: retrieveRes.markdown,
          metadata: retrieveRes.metadata,
          contextHints: {
            description: context?.description,
            categoryHints: context?.categoryHints,
          },
          retrievalMetadata: retrieveRes.retrievalMetadata,
        });

        const { session, opp, matchedGoal, classification } = await persistCapturedOpportunity(
          extraction,
          checkRes.normalizedUrl,
          context
        );

        onProgress?.({
          stage: 'complete',
          hostname: checkRes.hostname,
          normalizedUrl: checkRes.normalizedUrl,
          sourceType: checkRes.sourceType,
          preview: mergedPreview,
          sourceProvider: retrieveRes.source,
          sourceSnippet: cleanSnippet || undefined,
          extraction,
          opportunity: opp,
          sessionId: session.id,
          matchedGoal,
          classification,
        });

        return { sessionId: session.id, opportunity: opp, extraction, matchedGoal, classification };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Capture failed';
        analytics.trackCaptureEvent('failed', { error_message: msg });
        analytics.trackError('fast_capture_interactive', err);
        onProgress?.({
          stage: 'error',
          hostname: initialHostname,
          normalizedUrl: normalized,
          error: msg,
        });
        throw err;
      }
    },
    [persistCapturedOpportunity]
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
    <FastCaptureContext.Provider
      value={{ status, message, captureFromClipboard, captureUrl, captureUrlInteractive }}
    >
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
