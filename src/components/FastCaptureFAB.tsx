import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import FastCaptureModal, { type CaptureData } from './FastCaptureModal';
import { useFastCapture, type InteractiveCaptureProgress } from '../context/FastCaptureContext';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { createConversationSession, appendSessionMessage } from '../services/sessionService';
import { saveStoredCaptureMeta, type CaptureMediaType } from '../services/captureService';
import {
  classifyContentDomain,
  getActiveStoredGoals,
  linkItemToGoal,
  matchClassificationToGoal,
  unlinkItemFromGoal,
  type StoredGoal,
} from '../services/goalService';
import { analytics } from '../services/analytics';
import { persistCaptureRecord } from '../services/workspacePersistence';
import { savePendingCapture } from '../services/pendingCapture';

export default function FastCaptureFAB() {
  const [modalOpen, setModalOpen] = useState(false);
  const { captureUrlInteractive } = useFastCapture();
  const { user } = useAuth();
  const { profile } = useOnboarding();
  const navigate = useNavigate();

  const handleSubmit = async (
    data: CaptureData,
    onProgress?: (progress: InteractiveCaptureProgress) => void
  ): Promise<{ sessionId: string }> => {
    analytics.trackCaptureEvent('submitted', {
      destination: data.destination,
      has_url: Boolean(data.link && !data.sourceInfo?.hasSourceRemoved),
      category_count: data.categoryHints?.length ?? 0,
      has_screenshots: Boolean(data.screenshots?.length),
    });

    // 1. Destination: Existing Chat
    if (data.destination === 'existing_chat' && data.targetSessionId) {
      const parts: string[] = [];
      if (data.title) parts.push(`### Captured: ${data.title}`);
      if (data.description) parts.push(data.description);
      if (data.link && !data.sourceInfo?.hasSourceRemoved) {
        parts.push(`**Source:** ${data.link}`);
      }
      if (data.categoryHints && data.categoryHints.length > 0) {
        parts.push(`**Category:** ${data.categoryHints.join(', ')}`);
      }
      const messageContent = parts.join('\n\n') || 'Captured new content into this conversation.';

      await appendSessionMessage(data.targetSessionId, 'user', messageContent);
      analytics.capture('capture_saved', {
        destination: 'existing_chat',
        has_link: Boolean(data.link),
        attachment_count: data.screenshots?.length ?? 0,
      });
      return { sessionId: data.targetSessionId };
    }

    // 2. Destination: New Chat with valid external URL and source preserved
    if (
      data.link &&
      !data.sourceInfo?.hasSourceRemoved &&
      (data.link.startsWith('http://') || data.link.startsWith('https://'))
    ) {
      const result = await captureUrlInteractive(
        data.link,
        {
          description: data.description,
          categoryHints: data.categoryHints,
          screenshots: data.screenshots,
          goalChoice: data.goalChoice,
        },
        onProgress
      );
      saveStoredCaptureMeta(user?.id, {
        id: `sess-${result.sessionId}`,
        sessionId: result.sessionId,
        opportunityId: result.opportunity?.id,
        captureType: 'link',
        title: result.opportunity?.title || data.title,
        reason: data.whyNote,
        summary: result.extraction?.description || result.opportunity?.description,
        sourceLabel: result.opportunity?.org || data.sourceInfo?.origin,
        sourceUrl: data.link,
        thumbnailDataUrl: data.screenshotPreviews?.[0],
        threadLabel: result.extraction?.category || result.opportunity?.category,
        createdAt: new Date().toISOString(),
      });
      analytics.capture('capture_saved', {
        destination: 'new_chat',
        has_link: true,
        attachment_count: data.screenshots?.length ?? 0,
      });
      return { sessionId: result.sessionId };
    }

    // 3. Destination: New Chat for general notes, stripped sources, or text
    const displayTitle =
      data.title ||
      (data.description ? data.description.slice(0, 48).trim() : 'Captured Note');
    const sourceLabel =
      data.sourceInfo && !data.sourceInfo.hasSourceRemoved
        ? data.sourceInfo.origin || 'Web Capture'
        : 'Note & Research';

    onProgress?.({
      stage: 'analyzing',
      hostname: sourceLabel,
      preview: {
        title: displayTitle,
        siteName: sourceLabel,
        snippet: data.description,
      },
    });

    const session = await createConversationSession({
      title: displayTitle,
      org: sourceLabel,
      link: data.sourceInfo?.hasSourceRemoved ? undefined : data.link,
      stage: 'inquiry',
      initialMessage: data.description || 'Captured note',
    });

    const parts: string[] = [];
    if (data.title) parts.push(`### ${data.title}`);
    if (data.description) parts.push(data.description);
    if (data.link && !data.sourceInfo?.hasSourceRemoved) {
      parts.push(`**Source URL:** ${data.link}`);
    }
    if (data.categoryHints && data.categoryHints.length > 0) {
      parts.push(`**Category:** ${data.categoryHints.join(', ')}`);
    }
    const messageContent = parts.join('\n\n') || 'Captured item into CLNCH workspace.';

    await appendSessionMessage(session.id, 'user', messageContent);
    analytics.capture('capture_saved', {
      destination: 'new_chat',
      has_link: Boolean(data.link),
      attachment_count: data.screenshots?.length ?? 0,
    });

    const filesToSend = [...(data.attachedFiles || []), ...(data.screenshots || [])].slice(0, 4);
    const attachments = await Promise.all(
      filesToSend.map(
        (file) =>
          new Promise<{ name: string; type: string; dataUrl: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                name: file.name,
                type: file.type || 'application/octet-stream',
                dataUrl: String(reader.result || ''),
              });
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          })
      )
    );
    savePendingCapture(session.id, {
      why: data.whyNote || data.description,
      attachments: attachments.length > 0 ? attachments : undefined,
      sourceUrl: data.link,
      title: displayTitle,
    });
    if (user?.id) {
      await persistCaptureRecord({
        userId: user.id,
        legacyId: `sess-${session.id}`,
        captureType: data.captureKind === 'screenshot' ? 'screenshot' : data.captureKind === 'document' ? 'document' : 'note',
        title: displayTitle,
        sourceUrl: data.link,
        sourceLabel,
        rawContent: data.description,
        userReason: data.whyNote || data.description,
        sessionId: session.id,
        fileName: data.attachedFileNames?.[0],
      });
    }

    const resolveCaptureType = (): CaptureMediaType => {
      if (data.captureKind === 'screenshot' || (data.screenshotPreviews && data.screenshotPreviews.length > 0)) {
        return 'screenshot';
      }
      if (data.captureKind === 'document' || (data.attachedFileNames && data.attachedFileNames.length > 0)) {
        return 'document';
      }
      if (data.captureKind === 'conversation') {
        return 'conversation';
      }
      if (data.link && !data.sourceInfo?.hasSourceRemoved) {
        return 'link';
      }
      return 'note';
    };

    const resolvedFileName = data.attachedFileNames?.[0];
    const resolvedFileExt = resolvedFileName?.split('.').pop()?.toUpperCase();

    saveStoredCaptureMeta(user?.id, {
      id: `sess-${session.id}`,
      sessionId: session.id,
      captureType: resolveCaptureType(),
      title: displayTitle,
      reason: data.whyNote || data.description,
      summary: data.description,
      sourceLabel,
      sourceUrl: data.sourceInfo?.hasSourceRemoved ? undefined : data.link,
      thumbnailDataUrl: data.screenshotPreviews?.[0],
      fileName: resolvedFileName,
      fileType: resolvedFileExt,
      threadLabel: data.categoryHints?.[0],
      createdAt: session.created_at || new Date().toISOString(),
    });

    const activeGoals = getActiveStoredGoals(user?.id, profile);
    const classification = classifyContentDomain({
      title: displayTitle,
      org: sourceLabel,
      category: data.categoryHints?.[0],
      description: data.description,
      url: data.link,
      whyNote: data.whyNote,
    });
    const goalChoice = data.goalChoice || 'auto';
    let matchedGoal: StoredGoal | null = null;
    if (goalChoice === 'none') {
      unlinkItemFromGoal(user?.id, 'session', session.id);
    } else if (goalChoice !== 'auto') {
      const chosen = activeGoals.find((g) => g.id === goalChoice) || null;
      if (chosen) {
        matchedGoal = chosen;
        linkItemToGoal(user?.id, {
          goalId: chosen.id,
          itemType: 'session',
          itemId: session.id,
          title: displayTitle,
          linkedBy: 'user',
        });
      }
    } else {
      const domainMatch = matchClassificationToGoal(activeGoals, classification);
      if (domainMatch) {
        matchedGoal = domainMatch;
        linkItemToGoal(user?.id, {
          goalId: domainMatch.id,
          itemType: 'session',
          itemId: session.id,
          title: displayTitle,
          linkedBy: 'auto_matched',
        });
      } else {
        unlinkItemFromGoal(user?.id, 'session', session.id);
      }
    }

    onProgress?.({
      stage: 'complete',
      hostname: sourceLabel,
      sessionId: session.id,
      matchedGoal,
      classification,
      preview: {
        title: displayTitle,
        siteName: sourceLabel,
        snippet: data.description || 'Saved to your workspace.',
      },
      extraction: {
        title: displayTitle,
        organization: sourceLabel,
        category: data.categoryHints?.[0] || 'note',
        requirements: [],
        description: data.description || 'Captured note saved to your conversation.',
        link: data.link || '',
        source: 'note',
      },
    });

    return { sessionId: session.id };
  };

  const handleOpenChat = (sessionId: string) => {
    setModalOpen(false);
    navigate(`/chat/${sessionId}`);
  };

  return (
    <>
      <button
        type="button"
        data-tour="fast-capture"
        onClick={() => {
          setModalOpen((prev) => {
            const next = !prev;
            if (next) analytics.trackCaptureEvent('modal_opened');
            return next;
          });
        }}
        aria-expanded={modalOpen}
        aria-label={modalOpen ? 'Close capture pad' : 'Bring to CLNCH'}
        title="Bring to CLNCH"
        className="fixed bottom-6 right-6 z-[155] w-14 h-14 rounded-full active:scale-95 flex items-center justify-center group text-white shadow-lg transition-all duration-150 hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 cursor-pointer"
        style={{
          backgroundColor: modalOpen ? '#003F8A' : 'var(--color-primary, #0066D6)',
          boxShadow: modalOpen
            ? '0 8px 24px rgba(0, 102, 214, 0.34)'
            : '0 6px 20px rgba(0, 102, 214, 0.26)',
        }}
      >
        <Plus
          className={`w-6 h-6 text-white transition-transform duration-200 ${
            modalOpen ? 'rotate-45' : 'group-hover:rotate-90'
          }`}
          strokeWidth={2.5}
        />
      </button>

      <FastCaptureModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        onOpenChat={handleOpenChat}
      />
    </>
  );
}
