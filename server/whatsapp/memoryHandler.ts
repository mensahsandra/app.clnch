import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildCleanOpportunitySummary,
  extractSourceDomain,
  formatFourBeatMemoryMessage,
  formatHonestDeadline,
  matchSavedOpportunities,
  normalizeOpportunityUrl,
  sanitizeSafeHttpUrl,
  type CanonicalOpportunityMemory,
  type FourBeatMemoryMessage,
  type OpportunityEvidenceRef,
  type OpportunityImageOrigin,
  type WhatsAppReplyButton,
} from '../../shared/opportunityMemory.ts';

export interface WhatsAppConfigStatus {
  configured: boolean;
  webhookVerifyConfigured: boolean;
  signatureVerificationConfigured: boolean;
  messagingConfigured: boolean;
  planeStickerConfigured: boolean;
  planeVideoFallbackConfigured: boolean;
  stickerAssetPath: string;
  videoFallbackAssetPath: string;
  missingEnvVars: string[];
  deliveryFormat: 'animated_webp_sticker' | 'looping_mp4_fallback' | 'text_only';
}

export function getWhatsAppConfigStatus(): WhatsAppConfigStatus {
  const missing: string[] = [];
  const hasVerify = Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim());
  const hasSecret = Boolean(process.env.WHATSAPP_APP_SECRET?.trim());
  const hasToken = Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim());
  const hasPhoneId = Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
  const hasSticker = Boolean(process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID?.trim());
  const hasVideo = Boolean(process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID?.trim());

  if (!hasVerify) missing.push('WHATSAPP_VERIFY_TOKEN');
  if (!hasSecret) missing.push('WHATSAPP_APP_SECRET');
  if (!hasToken) missing.push('WHATSAPP_ACCESS_TOKEN');
  if (!hasPhoneId) missing.push('WHATSAPP_PHONE_NUMBER_ID');

  const deliveryFormat: WhatsAppConfigStatus['deliveryFormat'] = hasSticker
    ? 'animated_webp_sticker'
    : hasVideo
    ? 'looping_mp4_fallback'
    : 'text_only';

  return {
    configured: hasVerify && hasSecret && hasToken && hasPhoneId,
    webhookVerifyConfigured: hasVerify,
    signatureVerificationConfigured: hasSecret,
    messagingConfigured: hasToken && hasPhoneId,
    planeStickerConfigured: hasSticker,
    planeVideoFallbackConfigured: hasVideo,
    stickerAssetPath: 'public/assets/clnch-plane-sticker.webp',
    videoFallbackAssetPath: 'public/assets/clnch-plane-loop.mp4',
    missingEnvVars: missing,
    deliveryFormat,
  };
}

/**
 * Verifies Meta WhatsApp Cloud API `X-Hub-Signature-256` against the raw request body.
 * Uses constant-time comparison and fails closed when the app secret is configured.
 */
export function verifyMetaWebhookSignature(
  rawBody: Buffer | string | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined = process.env.WHATSAPP_APP_SECRET
): { valid: boolean; reason?: string } {
  if (!appSecret?.trim()) {
    return { valid: false, reason: 'WHATSAPP_APP_SECRET is not configured.' };
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return { valid: false, reason: 'Missing or malformed X-Hub-Signature-256 header.' };
  }
  if (!rawBody) {
    return { valid: false, reason: 'Missing raw request body for signature verification.' };
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim();
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');

  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length !== expectedBuf.length || providedBuf.length === 0) {
    return { valid: false, reason: 'Webhook signature length mismatch.' };
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'Webhook signature verification failed.' };
  }
  return { valid: true };
}

/**
 * Extracts verified image provenance metadata from scraped page metadata without
 * ever inventing a source image or substituting stock photography.
 */
export function extractOpportunityImageProvenance(
  metadata: Record<string, unknown> | undefined | null
): {
  imageUrl?: string;
  imageOrigin: OpportunityImageOrigin;
  sourceTitle?: string;
} {
  if (!metadata || typeof metadata !== 'object') {
    return { imageOrigin: 'fallback_category' };
  }

  const pickString = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = metadata[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim()) {
        return value[0].trim();
      }
    }
    return undefined;
  };

  const sourceTitle = pickString('ogTitle', 'og:title', 'twitter:title', 'title');

  const ogCandidate = sanitizeSafeHttpUrl(pickString('ogImage', 'og:image', 'og:image:secure_url'));
  if (ogCandidate) {
    return { imageUrl: ogCandidate, imageOrigin: 'og_image', sourceTitle };
  }

  const twitterCandidate = sanitizeSafeHttpUrl(pickString('twitterImage', 'twitter:image', 'twitter:image:src'));
  if (twitterCandidate) {
    return { imageUrl: twitterCandidate, imageOrigin: 'twitter_image', sourceTitle };
  }

  const pageCandidate = sanitizeSafeHttpUrl(pickString('image', 'imageUrl', 'thumbnail'));
  if (pageCandidate) {
    return { imageUrl: pageCandidate, imageOrigin: 'page_image', sourceTitle };
  }

  return { imageOrigin: 'fallback_category', sourceTitle };
}

export function normalizePhoneE164(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `+${digits}`;
}

function extractFirstUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (!match) return null;
  return sanitizeSafeHttpUrl(match[0].replace(/[.,;:!?)]+$/, ''));
}

function stripUrlAndExtractNote(text: string, url: string | null): string {
  let cleaned = url ? text.replace(url, '') : text;
  cleaned = cleaned.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
  return cleaned;
}

function mapDbRowToMemory(row: Record<string, unknown>): CanonicalOpportunityMemory {
  const sourceUrl = (row.link as string | undefined) || undefined;
  return {
    id: String(row.id),
    userId: (row.user_id as string | undefined) || undefined,
    title: (row.title as string) || (row.organization as string) || 'Untitled Opportunity',
    organization: (row.organization as string) || 'Source not stated',
    category: (row.category as string) || 'programme',
    status: (row.status as string) || 'saved',
    memoryState: (row.memory_state as CanonicalOpportunityMemory['memoryState']) || undefined,
    verificationStatus:
      (row.verification_status as CanonicalOpportunityMemory['verificationStatus']) || 'source_captured',
    sourceUrl,
    sourceTitle: (row.source_title as string | undefined) || undefined,
    sourceDomain: (row.source_domain as string | undefined) || extractSourceDomain(sourceUrl),
    sourceContent: (row.source_content as string | undefined) || undefined,
    imageUrl: sanitizeSafeHttpUrl(row.image_url as string | undefined) || undefined,
    imageOrigin: (row.image_origin as OpportunityImageOrigin | undefined) || undefined,
    imageStoragePath: (row.image_storage_path as string | undefined) || undefined,
    imageCapturedAt: (row.image_captured_at as string | undefined) || undefined,
    amount: (row.award_value as string | undefined) || undefined,
    fundingType: (row.funding_type as string | undefined) || undefined,
    eligibility: (row.eligibility as string | undefined) || undefined,
    requirements: Array.isArray(row.requirements) ? (row.requirements as string[]) : undefined,
    deadline: (row.deadline as string | undefined) || undefined,
    deadlineText: (row.deadline_text as string | undefined) || undefined,
    location: (row.location as string | undefined) || undefined,
    eligibilityRegions: Array.isArray(row.eligibility_regions)
      ? (row.eligibility_regions as string[])
      : undefined,
    applicationUrl: sanitizeSafeHttpUrl(row.application_url as string | undefined) || undefined,
    description: (row.description as string | undefined) || undefined,
    evidenceRefs: Array.isArray(row.evidence_refs)
      ? (row.evidence_refs as OpportunityEvidenceRef[])
      : undefined,
    originalCaptureNote: (row.original_capture_note as string | undefined) || undefined,
    userNotes: (row.user_notes as string | undefined) || undefined,
    captureChannel: (row.capture_channel as CanonicalOpportunityMemory['captureChannel']) || 'web',
    capturedAt: (row.captured_at as string | undefined) || (row.created_at as string | undefined),
    createdAt: (row.created_at as string | undefined) || undefined,
    archived: row.status === 'archived',
  };
}

export interface IncomingWhatsAppMessage {
  id: string;
  from: string;
  type: 'text' | 'image' | 'document' | 'interactive' | 'unknown';
  text?: string;
  caption?: string;
  mediaId?: string;
  buttonReplyId?: string;
  buttonReplyTitle?: string;
  timestamp?: string;
}

export function extractIncomingWhatsAppMessages(payload: unknown): IncomingWhatsAppMessage[] {
  const results: IncomingWhatsAppMessage[] = [];
  if (!payload || typeof payload !== 'object') return results;
  const entries = (payload as { entry?: unknown[] }).entry;
  if (!Array.isArray(entries)) return results;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const messages = (change as { value?: { messages?: unknown[] } })?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const raw of messages) {
        if (!raw || typeof raw !== 'object') continue;
        const msg = raw as Record<string, any>;
        const id = typeof msg.id === 'string' ? msg.id : '';
        const from = typeof msg.from === 'string' ? msg.from : '';
        if (!id || !from) continue;

        if (msg.type === 'text' && typeof msg.text?.body === 'string') {
          results.push({ id, from, type: 'text', text: msg.text.body, timestamp: msg.timestamp });
        } else if (msg.type === 'image') {
          results.push({
            id,
            from,
            type: 'image',
            mediaId: msg.image?.id,
            caption: typeof msg.image?.caption === 'string' ? msg.image.caption : '',
            timestamp: msg.timestamp,
          });
        } else if (msg.type === 'document') {
          results.push({
            id,
            from,
            type: 'document',
            mediaId: msg.document?.id,
            caption: typeof msg.document?.caption === 'string' ? msg.document.caption : '',
            timestamp: msg.timestamp,
          });
        } else if (msg.type === 'interactive' && msg.interactive?.button_reply?.id) {
          results.push({
            id,
            from,
            type: 'interactive',
            buttonReplyId: String(msg.interactive.button_reply.id),
            buttonReplyTitle: String(msg.interactive.button_reply.title || ''),
            timestamp: msg.timestamp,
          });
        } else {
          results.push({ id, from, type: 'unknown', timestamp: msg.timestamp });
        }
      }
    }
  }
  return results;
}

export interface WhatsAppOutgoingMessage {
  kind: 'sticker' | 'video' | 'text' | 'interactive_buttons';
  to: string;
  text?: string;
  mediaId?: string;
  buttons?: WhatsAppReplyButton[];
}

export interface WhatsAppConversationDeps {
  supabase: SupabaseClient | null;
  scrapeUrlFn?: (url: string) => Promise<{
    title?: string;
    organization?: string;
    category?: string;
    description?: string;
    award_value?: string;
    funding_type?: string;
    eligibility?: string;
    requirements?: string[];
    deadline?: string;
    deadline_text?: string;
    location?: string;
    image_url?: string;
    image_origin?: OpportunityImageOrigin;
  }>;
  sendOutgoingFn?: (msg: WhatsAppOutgoingMessage) => Promise<{ ok: boolean; error?: string }>;
}

/**
 * Builds outgoing Meta Cloud API message envelopes with selective paper-plane
 * sticker (animated WebP) or looping MP4 acknowledgement — never flower emojis.
 */
export function buildWhatsAppEnvelopes(
  to: string,
  response: FourBeatMemoryMessage,
  extraCleanText?: string
): WhatsAppOutgoingMessage[] {
  const envelopes: WhatsAppOutgoingMessage[] = [];
  const config = getWhatsAppConfigStatus();

  if (response.includePlaneSignature) {
    if (config.planeStickerConfigured && process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID) {
      envelopes.push({
        kind: 'sticker',
        to,
        mediaId: process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID.trim(),
      });
    } else if (config.planeVideoFallbackConfigured && process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID) {
      envelopes.push({
        kind: 'video',
        to,
        mediaId: process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID.trim(),
      });
    }
  }

  if (response.buttons.length > 0) {
    envelopes.push({
      kind: 'interactive_buttons',
      to,
      text: response.body,
      buttons: response.buttons.slice(0, 3),
    });
  } else {
    envelopes.push({ kind: 'text', to, text: response.body });
  }

  if (extraCleanText) {
    envelopes.push({ kind: 'text', to, text: extraCleanText });
  }

  return envelopes;
}

export async function sendMetaWhatsAppMessage(
  envelope: WhatsAppOutgoingMessage
): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneId) {
    return { ok: false, error: 'WhatsApp Cloud API credentials are not configured.' };
  }

  const recipient = envelope.to.replace(/\D/g, '');
  let payload: Record<string, unknown>;

  if (envelope.kind === 'sticker' && envelope.mediaId) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'sticker',
      sticker: { id: envelope.mediaId },
    };
  } else if (envelope.kind === 'video' && envelope.mediaId) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'video',
      video: { id: envelope.mediaId },
    };
  } else if (envelope.kind === 'interactive_buttons' && envelope.buttons?.length) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: envelope.text || '' },
        action: {
          buttons: envelope.buttons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: b.id, title: b.title.slice(0, 20) },
          })),
        },
      },
    };
  } else {
    payload = {
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'text',
      text: { body: envelope.text || '', preview_url: false },
    };
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, error: `Meta API HTTP ${res.status}: ${errText.slice(0, 200)}` };
  }
  return { ok: true };
}

function parseButtonAction(buttonId: string): { action: string; opportunityId?: string } {
  const [action, opportunityId] = buttonId.split(':');
  return { action, opportunityId };
}

export async function processIncomingWhatsAppMessage(
  msg: IncomingWhatsAppMessage,
  deps: WhatsAppConversationDeps
): Promise<{ status: 'processed' | 'duplicate' | 'unlinked' | 'ignored'; replies: FourBeatMemoryMessage[]; envelopes: WhatsAppOutgoingMessage[] }> {
  const phoneE164 = normalizePhoneE164(msg.from);
  if (!phoneE164 || !deps.supabase) {
    const reply = formatFourBeatMemoryMessage({
      acknowledge: 'Not connected yet.',
      includePlaneSignature: false,
      extraBody: 'WhatsApp memory sync requires your Supabase connection and a linked WhatsApp number.',
      nextStep: 'Open CLNCH Settings on the web to connect your account.',
    });
    return {
      status: 'ignored',
      replies: [reply],
      envelopes: buildWhatsAppEnvelopes(msg.from, reply),
    };
  }

  // 1. Idempotency check so duplicate Meta webhook retries never duplicate records
  const { error: dedupError } = await deps.supabase
    .from('whatsapp_webhook_events')
    .insert({
      event_key: msg.id,
      phone_e164: phoneE164,
      status: 'received',
    });

  if (dedupError && (dedupError.code === '23505' || String(dedupError.message).toLowerCase().includes('duplicate'))) {
    return { status: 'duplicate', replies: [], envelopes: [] };
  }

  // 2. Strict identity ownership: only verified linked WhatsApp numbers access records
  const { data: linkRow } = await deps.supabase
    .from('whatsapp_links')
    .select('id, user_id, verified_at, pending_conversation_state')
    .eq('whatsapp_phone_e164', phoneE164)
    .maybeSingle();

  if (!linkRow?.user_id) {
    const unlinkedReply = formatFourBeatMemoryMessage({
      acknowledge: "I don't recognize this number yet.",
      includePlaneSignature: false,
      extraBody: 'To protect your saved opportunities and notes, CLNCH only reads memories for linked accounts.',
      nextStep: 'Sign in on app.clnch.tech and link this WhatsApp number from your profile settings.',
    });
    const envelopes = buildWhatsAppEnvelopes(phoneE164, unlinkedReply);
    if (deps.sendOutgoingFn) {
      for (const env of envelopes) await deps.sendOutgoingFn(env);
    }
    await deps.supabase
      .from('whatsapp_webhook_events')
      .update({ status: 'ignored' })
      .eq('event_key', msg.id);
    return { status: 'unlinked', replies: [unlinkedReply], envelopes };
  }

  const userId = String(linkRow.user_id);
  const convState = (linkRow.pending_conversation_state || {}) as {
    awaitingNoteForId?: string;
    awaitingReminderForId?: string;
    rejectedIds?: string[];
    lastQuery?: string;
  };

  const emitReply = async (
    response: FourBeatMemoryMessage,
    extraCleanText?: string,
    opportunityId?: string
  ) => {
    const envelopes = buildWhatsAppEnvelopes(phoneE164, response, extraCleanText);
    if (deps.sendOutgoingFn) {
      for (const env of envelopes) await deps.sendOutgoingFn(env);
    }
    await deps.supabase!
      .from('whatsapp_webhook_events')
      .update({ status: 'processed', user_id: userId, opportunity_id: opportunityId || null })
      .eq('event_key', msg.id);
    return { status: 'processed' as const, replies: [response], envelopes };
  };

  // Load ONLY this user's canonical opportunities
  const loadUserMemories = async (): Promise<CanonicalOpportunityMemory[]> => {
    const { data } = await deps.supabase!
      .from('opportunities')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);
    return (data || []).map((row) => mapDbRowToMemory(row as Record<string, unknown>));
  };

  // 3. Interactive button replies (real mutations, never decorative!)
  if (msg.type === 'interactive' && msg.buttonReplyId) {
    const { action, opportunityId } = parseButtonAction(msg.buttonReplyId);
    const memories = await loadUserMemories();
    const target = opportunityId ? memories.find((m) => m.id === opportunityId) : undefined;

    if (action === 'looks_right' && target) {
      await deps.supabase.from('opportunity_capture_events').insert({
        opportunity_id: target.id,
        user_id: userId,
        channel: 'whatsapp',
        event_type: 'confirmed_match',
        external_message_id: msg.id,
      });
      await deps.supabase
        .from('whatsapp_links')
        .update({ pending_conversation_state: { ...convState, rejectedIds: [] }, updated_at: new Date().toISOString() })
        .eq('id', linkRow.id);
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: "Locked in. I'll keep that thread.",
          includePlaneSignature: false,
          opportunity: target,
          nextStep: 'Reply anytime when you want to check readiness or update your note.',
        }),
        undefined,
        target.id
      );
    }

    if (action === 'not_that_one' && target) {
      const nextRejected = Array.from(new Set([...(convState.rejectedIds || []), target.id]));
      await deps.supabase.from('opportunity_capture_events').insert({
        opportunity_id: target.id,
        user_id: userId,
        channel: 'whatsapp',
        event_type: 'rejected_match',
        external_message_id: msg.id,
      });
      await deps.supabase
        .from('whatsapp_links')
        .update({
          pending_conversation_state: { ...convState, rejectedIds: nextRejected },
          updated_at: new Date().toISOString(),
        })
        .eq('id', linkRow.id);

      const retry = convState.lastQuery
        ? matchSavedOpportunities(convState.lastQuery, memories, nextRejected)
        : { status: 'not_found' as const, candidates: [] };

      const altText =
        retry.candidates.length > 0
          ? `Other saved records that could match:\n${retry.candidates.map((c, i) => `${i + 1}. ${c.title} (${c.sourceDomain || c.organization})`).join('\n')}`
          : 'I skipped that record and did not pick another guess.';

      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'Got it, not that one.',
          includePlaneSignature: false,
          extraBody: altText,
          nextStep: 'Tell me the organization or a word from the title and I will look again.',
        }),
        undefined,
        target.id
      );
    }

    if (action === 'edit_note' && target) {
      await deps.supabase
        .from('whatsapp_links')
        .update({
          pending_conversation_state: { ...convState, awaitingNoteForId: target.id, awaitingReminderForId: undefined },
          updated_at: new Date().toISOString(),
        })
        .eq('id', linkRow.id);
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'Sure — send your updated note.',
          includePlaneSignature: false,
          opportunity: target,
          extraBody: 'I will save your updated note without deleting your original capture message.',
          nextStep: 'Reply with the note you want to keep.',
        }),
        undefined,
        target.id
      );
    }

    if (action === 'remind_me' && target) {
      await deps.supabase
        .from('whatsapp_links')
        .update({
          pending_conversation_state: { ...convState, awaitingReminderForId: target.id, awaitingNoteForId: undefined },
          updated_at: new Date().toISOString(),
        })
        .eq('id', linkRow.id);
      const dl = formatHonestDeadline(target.deadline, target.deadlineText);
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'When should I remind you?',
          includePlaneSignature: false,
          opportunity: target,
          uncertainLines: dl.isMissing ? [`Deadline: ${dl.label}`] : [],
          nextStep: 'Reply with a timing like "3 days before" or "next Monday".',
        }),
        undefined,
        target.id
      );
    }

    if (action === 'copy_summary' && target) {
      const cleanSummary = buildCleanOpportunitySummary(target);
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'Here is a clean copy below.',
          includePlaneSignature: false,
          nextStep: 'Long-press the message below to copy or forward.',
        }),
        cleanSummary,
        target.id
      );
    }
  }

  const incomingText = (msg.text || msg.caption || '').trim();

  const confirmMatch = incomingText.match(/^confirm\s+(.{3,400})$/i);
  if (msg.type === 'text' && confirmMatch) {
    const reason = confirmMatch[1].trim();
    const memories = await loadUserMemories();
    const target = memories[0];
    if (!target) {
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'Nothing to confirm yet.',
          includePlaneSignature: false,
          nextStep: 'Share an opportunity link first, then reply CONFIRM and your reason.',
        }),
      );
    }
    await deps.supabase
      .from('opportunities')
      .update({
        user_reason: reason,
        tracker_status: 'Interested',
        status_detail: 'Confirmed from WhatsApp after extraction',
        last_activity_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', target.id)
      .eq('user_id', userId);
    await deps.supabase.from('opportunity_activity').insert({
      opportunity_id: target.id,
      user_id: userId,
      actor: 'user',
      action: 'confirmed_extraction',
      evidence: reason,
    });
    return emitReply(
      formatFourBeatMemoryMessage({
        acknowledge: 'Confirmed.',
        includePlaneSignature: true,
        opportunity: target,
        extraBody: `Saved to Opportunities with your reason: ${reason}`,
        nextStep: 'Open CLNCH Opportunities to review the suggested fields.',
      }),
      undefined,
      target.id,
    );
  }

  // 4. Follow-up note editing (preserves immutable original_capture_note!)
  if (msg.type === 'text' && convState.awaitingNoteForId && incomingText) {
    const oppId = convState.awaitingNoteForId;
    const memories = await loadUserMemories();
    const target = memories.find((m) => m.id === oppId);
    await deps.supabase
      .from('whatsapp_links')
      .update({
        pending_conversation_state: { ...convState, awaitingNoteForId: undefined },
        updated_at: new Date().toISOString(),
      })
      .eq('id', linkRow.id);

    if (target) {
      await deps.supabase
        .from('opportunities')
        .update({ user_notes: incomingText, updated_at: new Date().toISOString() })
        .eq('id', target.id)
        .eq('user_id', userId);

      await deps.supabase.from('opportunity_capture_events').insert({
        opportunity_id: target.id,
        user_id: userId,
        channel: 'whatsapp',
        event_type: 'note_edited',
        raw_message: incomingText,
        note_snapshot: incomingText,
        external_message_id: msg.id,
      });

      const updated: CanonicalOpportunityMemory = { ...target, userNotes: incomingText };
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'Updated your note.',
          includePlaneSignature: false,
          opportunity: updated,
          extraBody: target.originalCaptureNote
            ? `Original capture note kept: "${target.originalCaptureNote}"`
            : undefined,
          nextStep: 'Shall I keep watching this opportunity for updates?',
        }),
        undefined,
        target.id
      );
    }
  }

  // 5. Reminder timing confirmation
  if (msg.type === 'text' && convState.awaitingReminderForId && incomingText) {
    const oppId = convState.awaitingReminderForId;
    const memories = await loadUserMemories();
    const target = memories.find((m) => m.id === oppId);
    await deps.supabase
      .from('whatsapp_links')
      .update({
        pending_conversation_state: { ...convState, awaitingReminderForId: undefined },
        updated_at: new Date().toISOString(),
      })
      .eq('id', linkRow.id);

    if (target) {
      await deps.supabase.from('opportunity_capture_events').insert({
        opportunity_id: target.id,
        user_id: userId,
        channel: 'whatsapp',
        event_type: 'reminder_requested',
        raw_message: incomingText,
        metadata: { requestedTiming: incomingText },
        external_message_id: msg.id,
      });
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'Reminder preference saved.',
          includePlaneSignature: false,
          opportunity: target,
          extraBody: `Requested timing: "${incomingText}".`,
          nextStep: 'You can review deadlines anytime in CLNCH on the web.',
        }),
        undefined,
        target.id
      );
    }
  }

  // 6. CAPTURE FLOW — URL or poster/screenshot image forwarded to CLNCH
  const sharedUrl = extractFirstUrlFromText(incomingText);
  const note = stripUrlAndExtractNote(incomingText, sharedUrl);

  if (sharedUrl || msg.type === 'image') {
    const normalizedUrl = sharedUrl ? normalizeOpportunityUrl(sharedUrl) : null;
    const domain = sharedUrl ? extractSourceDomain(sharedUrl) : '';
    const existingMemories = await loadUserMemories();

    // Prevent cross-channel duplicates when the same user shares the same URL on web & WhatsApp
    const duplicate = normalizedUrl
      ? existingMemories.find(
          (m) => normalizeOpportunityUrl(m.sourceUrl) === normalizedUrl
        )
      : undefined;

    if (duplicate) {
      if (note && !duplicate.originalCaptureNote) {
        await deps.supabase
          .from('opportunities')
          .update({ original_capture_note: note, user_notes: note, updated_at: new Date().toISOString() })
          .eq('id', duplicate.id)
          .eq('user_id', userId);
        duplicate.originalCaptureNote = note;
        duplicate.userNotes = note;
      } else if (note) {
        await deps.supabase
          .from('opportunities')
          .update({ user_notes: note, updated_at: new Date().toISOString() })
          .eq('id', duplicate.id)
          .eq('user_id', userId);
        duplicate.userNotes = note;
      }

      await deps.supabase.from('opportunity_capture_events').insert({
        opportunity_id: duplicate.id,
        user_id: userId,
        channel: 'whatsapp',
        event_type: 'duplicate_merged',
        raw_message: incomingText || null,
        note_snapshot: note || null,
        image_storage_path: msg.type === 'image' && msg.mediaId ? `${userId}/whatsapp/${msg.mediaId}` : null,
        external_message_id: msg.id,
      });

      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: 'Found it. Already in your memory.',
          includePlaneSignature: true,
          opportunity: duplicate,
          extraBody: 'I kept one record and logged this WhatsApp share instead of creating a duplicate.',
          nextStep: 'Want to check its eligibility requirements?',
          buttons: [
            { id: `looks_right:${duplicate.id}`, title: 'Looks right' },
            { id: `edit_note:${duplicate.id}`, title: 'Edit my note' },
            { id: `copy_summary:${duplicate.id}`, title: 'Copy summary' },
          ],
        }),
        undefined,
        duplicate.id
      );
    }

    let extracted: Awaited<ReturnType<NonNullable<WhatsAppConversationDeps['scrapeUrlFn']>>> = {};
    if (sharedUrl && deps.scrapeUrlFn) {
      try {
        extracted = await deps.scrapeUrlFn(sharedUrl);
      } catch {
        extracted = {};
      }
    }

    const nowIso = new Date().toISOString();
    const title =
      extracted.title ||
      (note ? note.slice(0, 72) : domain ? `Saved from ${domain}` : 'Captured poster');
    const organization = extracted.organization || domain || 'Source captured via WhatsApp';
    const imageOrigin: OpportunityImageOrigin =
      msg.type === 'image'
        ? 'captured_image'
        : extracted.image_origin || (extracted.image_url ? 'og_image' : 'fallback_category');
    const imageStoragePath =
      msg.type === 'image' && msg.mediaId ? `${userId}/whatsapp/${msg.mediaId}` : null;
    const verificationStatus = extracted.title ? 'details_extracted' : 'source_captured';
    const dlInfo = formatHonestDeadline(extracted.deadline, extracted.deadline_text);

    const evidenceRefs: OpportunityEvidenceRef[] = [
      {
        label: sharedUrl ? 'Original source link captured' : 'Original poster captured on WhatsApp',
        url: sharedUrl || undefined,
        capturedAt: nowIso,
        status: 'confirmed',
      },
    ];
    if (dlInfo.isMissing) {
      evidenceRefs.push({
        label: `Deadline: ${dlInfo.label}`,
        status: 'uncertain',
      });
    }

    const { data: inserted } = await deps.supabase
      .from('opportunities')
      .insert({
        user_id: userId,
        title,
        organization,
        category: extracted.category || 'programme',
        link: sharedUrl || '',
        source_domain: domain || null,
        source_title: extracted.title || null,
        source_url_normalized: normalizedUrl,
        image_url: sanitizeSafeHttpUrl(extracted.image_url) || null,
        image_origin: imageOrigin,
        image_storage_path: imageStoragePath,
        image_captured_at: msg.type === 'image' || extracted.image_url ? nowIso : null,
        award_value: extracted.award_value || null,
        funding_type: extracted.funding_type || null,
        eligibility: extracted.eligibility || null,
        requirements: extracted.requirements || [],
        deadline: extracted.deadline || null,
        deadline_text: extracted.deadline_text || (dlInfo.isMissing ? 'Not stated by source' : null),
        location: extracted.location || null,
        description: extracted.description || null,
        status: 'saved',
        verification_status: verificationStatus,
        memory_state: dlInfo.isMissing ? 'needs_checking' : 'saved',
        evidence_refs: evidenceRefs,
        original_capture_note: note || null,
        user_notes: note || null,
        capture_channel: 'whatsapp',
        captured_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select()
      .single();

    const savedMemory: CanonicalOpportunityMemory = inserted
      ? mapDbRowToMemory(inserted as Record<string, unknown>)
      : {
          id: `wa_${msg.id}`,
          userId,
          title,
          organization,
          category: extracted.category || 'programme',
          status: 'saved',
          sourceUrl: sharedUrl || undefined,
          sourceDomain: domain || undefined,
          imageOrigin,
          originalCaptureNote: note || undefined,
          userNotes: note || undefined,
          captureChannel: 'whatsapp',
          capturedAt: nowIso,
          verificationStatus,
        };

    if (inserted?.id) {
      await deps.supabase.from('opportunity_capture_events').insert({
        opportunity_id: inserted.id,
        user_id: userId,
        channel: 'whatsapp',
        event_type: 'captured',
        raw_message: incomingText || null,
        note_snapshot: note || null,
        image_storage_path: imageStoragePath,
        external_message_id: msg.id,
      });
      try {
        const { runOpportunityExtraction } = await import('../extraction/run.ts');
        const extractedDraft = await runOpportunityExtraction({
          text: [extracted.title, extracted.description, incomingText].filter(Boolean).join('\n'),
          sourceUrl: sharedUrl || undefined,
        });
        await deps.supabase
          .from('opportunities')
          .update({
            suggested_fields: extractedDraft.extraction,
            deadline_verified: false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', inserted.id)
          .eq('user_id', userId);
      } catch {
        // Extraction is optional. The capture itself is already stored.
      }
    }

    const confirmedLines = [
      sharedUrl
        ? `Source captured from ${domain}.`
        : 'Original image saved to your private memory.',
    ];
    if (extracted.award_value) confirmedLines.push(`Amount stated: ${extracted.award_value}.`);
    const uncertainLines = dlInfo.isMissing
      ? [`Deadline: ${dlInfo.label}. I won't guess that date for you.`]
      : [];

    return emitReply(
      formatFourBeatMemoryMessage({
        acknowledge: 'Saved',
        includePlaneSignature: true,
        opportunity: savedMemory,
        confirmedLines,
        uncertainLines,
        nextStep: 'Suggested tracker fields are unconfirmed. Reply CONFIRM and your reason to add this to Opportunities, or ignore to leave it as a capture only.',
        buttons: [
          { id: `looks_right:${savedMemory.id}`, title: 'Looks right' },
          { id: `edit_note:${savedMemory.id}`, title: 'Edit my note' },
          { id: `remind_me:${savedMemory.id}`, title: 'Remind me' },
        ],
      }),
      undefined,
      savedMemory.id
    );
  }

  // 7. READINESS CHECK / RETRIEVAL FLOW (shared canonical memory across web & WhatsApp)
  const memories = await loadUserMemories();

  if (/\b(am i ready|eligible|eligibility|ready for)\b/i.test(incomingText)) {
    const match = matchSavedOpportunities(incomingText, memories, convState.rejectedIds || []);
    if (match.status === 'exact_match' && match.bestMatch) {
      const opp = match.bestMatch;
      const missingDocs = (opp.requirements || []).slice(0, 2);
      return emitReply(
        formatFourBeatMemoryMessage({
          acknowledge: "Let's check.",
          includePlaneSignature: true,
          opportunity: opp,
          confirmedLines: ['Source and requirements are saved in your memory.'],
          uncertainLines: ['I won’t call you eligible until every requirement is checked against your profile.'],
          missingLines: missingDocs.length > 0 ? missingDocs : ['Confirm required documents on the official page.'],
          nextStep: 'Next step: Shall I compare the programme requirements against your profile on the web?',
        }),
        undefined,
        opp.id
      );
    }
  }

  const lookup = matchSavedOpportunities(incomingText, memories, convState.rejectedIds || []);
  await deps.supabase
    .from('whatsapp_links')
    .update({
      pending_conversation_state: { ...convState, lastQuery: incomingText },
      updated_at: new Date().toISOString(),
    })
    .eq('id', linkRow.id);

  if (lookup.status === 'exact_match' && lookup.bestMatch) {
    const opp = lookup.bestMatch;
    const dl = formatHonestDeadline(opp.deadline, opp.deadlineText);
    await deps.supabase.from('opportunity_capture_events').insert({
      opportunity_id: opp.id,
      user_id: userId,
      channel: 'whatsapp',
      event_type: 'retrieved',
      raw_message: incomingText,
      external_message_id: msg.id,
    });

    return emitReply(
      formatFourBeatMemoryMessage({
        acknowledge: 'Found it.',
        includePlaneSignature: true,
        opportunity: opp,
        useWhyLabel: true,
        uncertainLines: dl.isMissing ? [`Deadline: ${dl.label} — verify on the official page.`] : [],
        nextStep: 'Is this the one?',
        buttons: [
          { id: `looks_right:${opp.id}`, title: "That's it" },
          { id: `not_that_one:${opp.id}`, title: 'Not that one' },
          { id: `copy_summary:${opp.id}`, title: 'Copy summary' },
        ],
      }),
      undefined,
      opp.id
    );
  }

  if (lookup.status === 'ambiguous' && lookup.candidates.length > 0) {
    const listText = lookup.candidates
      .map((c, idx) => `${idx + 1}. ${c.title} (${c.sourceDomain || c.organization})`)
      .join('\n');
    return emitReply(
      formatFourBeatMemoryMessage({
        acknowledge: "I don't have a confirmed match yet.",
        includePlaneSignature: false,
        extraBody: `I found a few saved opportunities, though none is clearly the one you mean:\n${listText}`,
        nextStep: 'Do you remember the organisation?',
      })
    );
  }

  return emitReply(
    formatFourBeatMemoryMessage({
      acknowledge: "I don't have that saved.",
      includePlaneSignature: false,
      extraBody: 'Forward the link or poster with one line about why it matters and I will keep it for you.',
      nextStep: 'Do you remember the organisation or link?',
    })
  );
}
