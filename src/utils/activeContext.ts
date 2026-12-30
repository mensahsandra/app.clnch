import type { Opportunity } from '../types';
import type { ContentUnderstanding } from '../types/intelligence';
import { extractSourceDomain, sanitizeSafeHttpUrl } from '../../shared/opportunityMemory';

export type ActiveContextType =
  | 'website'
  | 'screenshot'
  | 'image'
  | 'pdf'
  | 'document'
  | 'opportunity'
  | 'social_post'
  | 'idea'
  | 'selected_text'
  | 'attachment';

export interface ActiveChatContext {
  id: string;
  type: ActiveContextType;
  /** Original source URL when applicable (validated http/https). */
  url?: string;
  /** Original image/file data URL or blob URL when applicable. */
  mediaUrl?: string;
  /** Original filename for images, PDFs, or documents. */
  filename?: string;
  /** MIME type when originating from an attachment. */
  mimeType?: string;
  /** Explicit file size in bytes when available. */
  size?: number;
  /** User-supplied context or caption typed alongside a share (distinct from AI descriptions). */
  userProvidedContext?: string;
  /** Authentic metadata title (e.g. opportunity title, page title, idea title). Never fabricated. */
  title?: string;
  /** Author / handle / organisation metadata when available. */
  author?: string;
  /** Full body text for posts, ideas, selected text, or text documents. */
  textContent?: string;
  /** Optional opportunity record for structured opportunity view. */
  opportunity?: Opportunity;
  /** Optional AI-extracted content metadata (kept distinct from userProvidedContext). */
  contentUnderstanding?: ContentUnderstanding | null;
  /** ISO timestamp when captured or opened. */
  capturedAt?: string;
}

export interface ContextOverflowAction {
  id: 'open_external' | 'copy_link' | 'copy_text' | 'view_image' | 'download' | 'share';
  label: string;
}

/**
 * Strictly checks whether a filename looks like a screenshot capture.
 */
export function isScreenshotFilename(name?: string | null): boolean {
  if (!name) return false;
  return /\b(screenshot|screen[\s_-]*shot|screen[\s_-]*capture|snip|capture_\d+)\b/i.test(name);
}

/**
 * Checks whether an HTTP(S) URL is safe to embed or open externally (excluding same-origin app loops).
 */
export function isSafeExternalWebUrl(url?: string | null): string | null {
  const safe = sanitizeSafeHttpUrl(url);
  if (!safe) return null;
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(safe);
      if (parsed.origin === window.location.origin) return null;
    } catch {
      return null;
    }
  }
  return safe;
}

/**
 * Returns a concise readable domain (without www.) for website pills.
 */
export function formatReadableDomain(url?: string | null): string {
  const domain = extractSourceDomain(url || undefined);
  if (domain) return domain.replace(/^www\./i, '');
  return (url || '').trim();
}

/**
 * Checks whether a user message is actually a generic fallback prompt rather than
 * real user-supplied context for a screenshot.
 */
function isAutoFallbackPrompt(text?: string | null): boolean {
  if (!text) return true;
  const normalized = text.trim().toLowerCase();
  return (
    normalized.length === 0 ||
    normalized === 'analyze attached screenshot.' ||
    normalized === 'analyze attached screenshot' ||
    normalized === 'analyze this attachment.' ||
    normalized === 'analyze this attachment'
  );
}

function cleanUserContext(text?: string | null): string | undefined {
  if (!text || isAutoFallbackPrompt(text)) return undefined;
  return text.trim().replace(/\s+/g, ' ');
}

function isSocialPostUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return (
      host === 'x.com' ||
      host === 'twitter.com' ||
      host === 'mobile.twitter.com' ||
      host === 'threads.net' ||
      host === 'linkedin.com' ||
      host === 'instagram.com'
    );
  } catch {
    return false;
  }
}

/**
 * Metadata-first dynamic content pill label resolver.
 * IMPORTANT: Never invents descriptions for screenshots or attachments.
 * A screenshot without accompanying user context always returns "Screenshot".
 */
export function resolveContextPillIdentity(context: ActiveChatContext): {
  label: string;
  fullText: string;
  subtitle?: string;
} {
  const userCtx = cleanUserContext(context.userProvidedContext);

  switch (context.type) {
    case 'website': {
      const domain = formatReadableDomain(context.url);
      const label = domain || context.title?.trim() || 'Website';
      return {
        label,
        fullText: context.url || context.title || label,
        subtitle: context.title && context.title !== label ? context.title : undefined,
      };
    }

    case 'screenshot': {
      if (userCtx) {
        return {
          label: userCtx,
          fullText: userCtx,
          subtitle: 'Screenshot',
        };
      }
      return {
        label: 'Screenshot',
        fullText: context.filename ? `Screenshot (${context.filename})` : 'Screenshot',
      };
    }

    case 'image': {
      if (userCtx) {
        return {
          label: userCtx,
          fullText: userCtx,
          subtitle: context.filename || 'Image',
        };
      }
      const cleanName = context.filename?.trim();
      if (cleanName && !/^blob:|^data:/i.test(cleanName)) {
        return {
          label: cleanName,
          fullText: cleanName,
          subtitle: 'Image',
        };
      }
      return {
        label: context.title?.trim() || 'Image',
        fullText: context.title?.trim() || 'Image',
      };
    }

    case 'pdf': {
      const name = context.filename?.trim() || context.title?.trim() || 'PDF document';
      return {
        label: name,
        fullText: name,
        subtitle: userCtx || 'PDF document',
      };
    }

    case 'document': {
      const name = context.filename?.trim() || context.title?.trim() || 'Document';
      return {
        label: name,
        fullText: name,
        subtitle: userCtx || 'Document',
      };
    }

    case 'opportunity': {
      const title =
        context.opportunity?.title?.trim() ||
        context.title?.trim() ||
        formatReadableDomain(context.url) ||
        'Opportunity';
      const org = context.opportunity?.org?.trim() || context.author?.trim();
      return {
        label: title,
        fullText: org ? `${title} — ${org}` : title,
        subtitle: context.url ? formatReadableDomain(context.url) : org,
      };
    }

    case 'social_post': {
      const author = context.author?.trim();
      const snippet = context.textContent?.trim().replace(/\s+/g, ' ');
      const label = author || snippet || context.title?.trim() || formatReadableDomain(context.url) || 'Social post';
      return {
        label,
        fullText: snippet || label,
        subtitle: author && snippet ? author : context.url ? formatReadableDomain(context.url) : 'Post',
      };
    }

    case 'idea': {
      const title = context.title?.trim() || userCtx || context.textContent?.trim().replace(/\s+/g, ' ') || 'Idea';
      return {
        label: title,
        fullText: context.textContent?.trim() || title,
        subtitle: 'Idea',
      };
    }

    case 'selected_text': {
      const snippet = context.textContent?.trim().replace(/\s+/g, ' ') || userCtx || 'Selected text';
      return {
        label: snippet,
        fullText: context.textContent?.trim() || snippet,
        subtitle: 'Selected text',
      };
    }

    case 'attachment':
    default: {
      const name = context.filename?.trim() || context.title?.trim() || userCtx || 'Attachment';
      return {
        label: name,
        fullText: name,
        subtitle: userCtx && userCtx !== name ? userCtx : undefined,
      };
    }
  }
}

/**
 * Returns only genuinely supported overflow menu actions for the active content type.
 */
export function getOverflowActionsForContext(
  context: ActiveChatContext,
  canShare: boolean = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
): ContextOverflowAction[] {
  const safeUrl = sanitizeSafeHttpUrl(context.url);
  const actions: ContextOverflowAction[] = [];

  if (context.type === 'website') {
    if (safeUrl) {
      actions.push({ id: 'open_external', label: 'Open in browser' });
      actions.push({ id: 'copy_link', label: 'Copy link' });
      if (canShare) actions.push({ id: 'share', label: 'Share' });
    }
    return actions;
  }

  if (context.type === 'screenshot' || context.type === 'image') {
    if (context.mediaUrl) {
      actions.push({ id: 'view_image', label: 'View image' });
      actions.push({ id: 'download', label: 'Save image' });
    }
    if (safeUrl) {
      actions.push({ id: 'copy_link', label: 'Copy link' });
    }
    if (canShare && (safeUrl || context.mediaUrl)) {
      actions.push({ id: 'share', label: 'Share' });
    }
    return actions;
  }

  if (context.type === 'pdf' || context.type === 'document') {
    if (context.mediaUrl || safeUrl) {
      actions.push({ id: 'open_external', label: 'Open document' });
      actions.push({ id: 'download', label: 'Download' });
    } else if (context.textContent) {
      actions.push({ id: 'copy_text', label: 'Copy text' });
    }
    if (canShare && (safeUrl || context.mediaUrl)) {
      actions.push({ id: 'share', label: 'Share' });
    }
    return actions;
  }

  if (context.type === 'opportunity' || context.type === 'social_post') {
    if (safeUrl) {
      actions.push({
        id: 'open_external',
        label: context.type === 'social_post' ? 'Open post' : 'Open in browser',
      });
      actions.push({ id: 'copy_link', label: 'Copy link' });
      if (canShare) actions.push({ id: 'share', label: 'Share' });
    } else if (context.textContent || context.opportunity?.description) {
      actions.push({ id: 'copy_text', label: 'Copy text' });
    }
    return actions;
  }

  // Idea / selected_text / attachment fallback
  if (context.textContent || context.userProvidedContext) {
    actions.push({ id: 'copy_text', label: 'Copy text' });
  }
  if (safeUrl) {
    actions.push({ id: 'open_external', label: 'Open link' });
    actions.push({ id: 'copy_link', label: 'Copy link' });
  }
  if (canShare && (safeUrl || context.textContent || context.userProvidedContext)) {
    actions.push({ id: 'share', label: 'Share' });
  }
  return actions;
}

/**
 * Builds an ActiveChatContext from a user-attached file (image, screenshot, PDF, or document).
 */
export function buildContextFromAttachment(
  attachment: {
    id?: string;
    name: string;
    type?: string;
    size?: number;
    previewUrl?: string;
    base64?: string;
    isPastedScreenshot?: boolean;
    textContent?: string;
  },
  userMessageText?: string
): ActiveChatContext {
  const mime = (attachment.type || '').toLowerCase();
  const nameLower = (attachment.name || '').toLowerCase();
  const userCtx = cleanUserContext(userMessageText);
  const mediaUrl = attachment.previewUrl || attachment.base64;

  let type: ActiveContextType = 'attachment';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(nameLower)) {
    type =
      attachment.isPastedScreenshot || isScreenshotFilename(attachment.name)
        ? 'screenshot'
        : 'image';
  } else if (mime === 'application/pdf' || nameLower.endsWith('.pdf')) {
    type = 'pdf';
  } else if (
    mime.startsWith('text/') ||
    /\.(txt|md|doc|docx|rtf|csv)$/i.test(nameLower)
  ) {
    type = 'document';
  }

  return {
    id: attachment.id || `att-${attachment.name}-${Date.now()}`,
    type,
    mediaUrl,
    filename: attachment.name,
    mimeType: attachment.type,
    size: attachment.size,
    userProvidedContext: userCtx,
    textContent: attachment.textContent,
    capturedAt: new Date().toISOString(),
  };
}

/**
 * Builds an ActiveChatContext from a shared URL, opportunity, or contentUnderstanding metadata.
 */
export function buildContextFromUrlOrSession(params: {
  url?: string | null;
  opportunity?: Opportunity | null;
  contentUnderstanding?: ContentUnderstanding | null;
  fallbackTitle?: string | null;
  fallbackOrg?: string | null;
  userProvidedContext?: string | null;
}): ActiveChatContext | null {
  const { url, opportunity, contentUnderstanding, fallbackTitle, fallbackOrg, userProvidedContext } = params;
  const safeUrl = isSafeExternalWebUrl(url || opportunity?.link || contentUnderstanding?.sourceUrl);

  if (safeUrl && isSocialPostUrl(safeUrl)) {
    return {
      id: `post-${safeUrl}`,
      type: 'social_post',
      url: safeUrl,
      title: contentUnderstanding?.title || opportunity?.title || fallbackTitle || undefined,
      author:
        contentUnderstanding?.organization ||
        opportunity?.org ||
        fallbackOrg ||
        undefined,
      textContent: contentUnderstanding?.summary || opportunity?.description || undefined,
      mediaUrl: sanitizeSafeHttpUrl(opportunity?.imageUrl) || undefined,
      userProvidedContext: cleanUserContext(userProvidedContext),
      contentUnderstanding,
    };
  }

  if (opportunity && (opportunity.title || opportunity.org)) {
    const isOpp = ['scholarship', 'fellowship', 'grant', 'accelerator', 'competition', 'programme', 'job', 'internship', 'conference'].includes(
      (opportunity.category || '').toLowerCase()
    );
    if (isOpp && !safeUrl) {
      return {
        id: `opp-${opportunity.id}`,
        type: 'opportunity',
        title: opportunity.title,
        author: opportunity.org,
        opportunity,
        userProvidedContext: cleanUserContext(userProvidedContext),
      };
    }
    if (safeUrl) {
      return {
        id: `web-${safeUrl}`,
        type: isOpp ? 'opportunity' : 'website',
        url: safeUrl,
        title: opportunity.title || contentUnderstanding?.title || fallbackTitle || undefined,
        author: opportunity.org || fallbackOrg || undefined,
        opportunity: isOpp ? opportunity : undefined,
        contentUnderstanding,
        userProvidedContext: cleanUserContext(userProvidedContext),
      };
    }
  }

  if (safeUrl) {
    return {
      id: `web-${safeUrl}`,
      type: 'website',
      url: safeUrl,
      title: contentUnderstanding?.title || fallbackTitle || undefined,
      author: contentUnderstanding?.organization || fallbackOrg || undefined,
      contentUnderstanding,
      userProvidedContext: cleanUserContext(userProvidedContext),
    };
  }

  if (contentUnderstanding?.summary) {
    return {
      id: `cu-${contentUnderstanding.title || 'context'}`,
      type: 'idea',
      title: contentUnderstanding.title || fallbackTitle || 'Context',
      textContent: contentUnderstanding.summary,
      contentUnderstanding,
      userProvidedContext: cleanUserContext(userProvidedContext),
    };
  }

  return null;
}

/**
 * Extracts the first valid external HTTP(S) URL from a text message.
 */
export function extractFirstExternalUrl(text?: string | null): string | null {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (!match) return null;
  const cleaned = match[0].replace(/[.,;:!?)]+$/, '');
  return isSafeExternalWebUrl(cleaned);
}

/**
 * Strips the shared URL from a message so any remaining words become authentic user context.
 */
export function stripUrlForUserContext(text?: string | null, url?: string | null): string | undefined {
  if (!text) return undefined;
  const stripped = url ? text.replace(url, '') : text;
  return cleanUserContext(stripped);
}
