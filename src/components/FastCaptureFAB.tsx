import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import FastCaptureModal, { type CaptureData } from './FastCaptureModal';
import { useFastCapture } from '../context/FastCaptureContext';
import { createConversationSession, appendSessionMessage } from '../services/sessionService';
import posthog, { isPostHogConfigured } from '../posthog';

export default function FastCaptureFAB() {
  const [modalOpen, setModalOpen] = useState(false);
  const { captureUrl } = useFastCapture();
  const navigate = useNavigate();

  const handleSubmit = async (data: CaptureData) => {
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
      if (isPostHogConfigured) {
        posthog.capture('capture_saved', {
          destination: 'existing_chat',
          has_link: Boolean(data.link),
          attachment_count: data.screenshots?.length ?? 0,
        });
      }
      navigate(`/chat/${data.targetSessionId}`);
      return;
    }

    // 2. Destination: New Chat with valid external URL and source preserved
    if (
      data.link &&
      !data.sourceInfo?.hasSourceRemoved &&
      (data.link.startsWith('http://') || data.link.startsWith('https://'))
    ) {
      await captureUrl(data.link, {
        description: data.description,
        categoryHints: data.categoryHints,
        screenshots: data.screenshots,
      });
      if (isPostHogConfigured) {
        posthog.capture('capture_saved', {
          destination: 'new_chat',
          has_link: true,
          attachment_count: data.screenshots?.length ?? 0,
        });
      }
      return;
    }

    // 3. Destination: New Chat for general notes, stripped sources, or text
    const displayTitle =
      data.title ||
      (data.description ? data.description.slice(0, 48).trim() : 'Captured Note');
    const sourceLabel =
      data.sourceInfo && !data.sourceInfo.hasSourceRemoved
        ? data.sourceInfo.origin || 'Web Capture'
        : 'Note & Research';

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
    if (isPostHogConfigured) {
      posthog.capture('capture_saved', {
        destination: 'new_chat',
        has_link: Boolean(data.link),
        attachment_count: data.screenshots?.length ?? 0,
      });
    }
    navigate(`/chat/${session.id}`);
  };

  return (
    <>
      <button
        type="button"
        data-tour="fast-capture"
        onClick={() => setModalOpen((prev) => !prev)}
        aria-expanded={modalOpen}
        aria-label={modalOpen ? 'Close capture pad' : 'Bring to CLNCH'}
        title="Bring to CLNCH"
        className="fixed bottom-6 right-6 z-[155] w-14 h-14 rounded-full active:scale-95 flex items-center justify-center group text-white shadow-lg transition-all duration-150 hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 cursor-pointer"
        style={{
          backgroundColor: modalOpen ? '#215B52' : 'var(--color-accent)',
          boxShadow: modalOpen
            ? '0 6px 22px rgba(33, 91, 82, 0.28)'
            : '0 4px 20px var(--color-accent-subtle, rgba(0, 0, 0, 0.25))',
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
      />
    </>
  );
}
