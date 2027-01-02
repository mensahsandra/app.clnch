import type { Request, Response } from 'express';
import {
  createUserScopedSupabaseClient,
  getPrivilegedSupabaseClient,
} from '../agent/supabase-client.ts';
import { routeWebIntelligence } from '../web-intelligence.ts';
import { readLinkCache, writeLinkCache } from '../perf/link-cache.ts';
import { validateTargetUrl } from '../web/security.ts';
import { ExtractionSchemaError } from './schema.ts';
import { runOpportunityExtraction } from './run.ts';
import {
  buildSuggestedTrackerRecord,
  confirmSuggestedSave,
  findDuplicateOpportunity,
} from './suggest.ts';
import {
  extractFirstUrl,
  isXPostUrl,
  looksLikeUrlOnly,
  normalizeOpportunityUrl,
  redditJsonUrl,
  textFromRedditJson,
} from './urls.ts';

export interface ExtractAuth {
  userId: string;
  accountId?: string;
}

function bearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function userClient(req: Request) {
  const token = bearerToken(req);
  return token ? createUserScopedSupabaseClient(token) : null;
}

async function fetchRedditJson(url: string): Promise<string | null> {
  const jsonUrl = redditJsonUrl(url);
  if (!jsonUrl) return null;
  const check = validateTargetUrl(jsonUrl);
  if (!check.valid) return null;
  try {
    const response = await fetch(jsonUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'CLNCH/1.0 (opportunity extract)' },
    });
    if (!response.ok) return null;
    return textFromRedditJson(await response.text());
  } catch {
    return null;
  }
}

async function loadExistingOpportunities(req: Request, userId: string) {
  const client = userClient(req) || getPrivilegedSupabaseClient();
  if (!client) return [];
  const { data } = await client
    .from('opportunities')
    .select('id, title, programme, organization, link, source_url_normalized')
    .eq('user_id', userId)
    .limit(200);
  return data || [];
}

export async function handleExtractOpportunity(
  req: Request,
  res: Response,
  auth: ExtractAuth,
): Promise<void> {
  const body = req.body || {};
  let content = typeof body.content === 'string' ? body.content.trim() : '';
  const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : extractFirstUrl(content);
  let fetchError: string | null = null;
  let fetched = false;
  let retrievedText: string | null = null;

  if (sourceUrl && (!content || looksLikeUrlOnly(content))) {
    const redditText = await fetchRedditJson(sourceUrl);
    if (redditText) {
      content = redditText;
      retrievedText = redditText;
      fetched = true;
    } else {
      const urlCheck = validateTargetUrl(sourceUrl);
      if (!urlCheck.valid) {
        fetchError = urlCheck.error || 'URL is not allowed.';
      } else {
        const cached = await readLinkCache(auth.userId, sourceUrl);
        if (cached) {
          content = cached.markdown;
          retrievedText = cached.markdown;
          fetched = true;
        } else {
          try {
          const retrieved = await routeWebIntelligence({
            url: sourceUrl,
            userId: auth.userId,
            accountId: auth.accountId || auth.userId,
            sessionId: typeof body.sessionId === 'string' ? body.sessionId : `extract_${Date.now()}`,
            feature: 'web_retrieval',
            allowFallback: true,
            timeoutMs: 8_000,
          });
          if (retrieved.status !== 'failed' && retrieved.content?.trim()) {
            retrievedText = retrieved.content.trim();
            content = retrievedText;
            fetched = true;
            await writeLinkCache({
              userId: auth.userId,
              url: sourceUrl,
              title: retrieved.title,
              markdown: retrievedText,
            });
          } else {
            fetchError = retrieved.error?.message || 'The page could not be retrieved.';
          }
          } catch (err) {
            fetchError = err instanceof Error ? err.message : 'The page could not be retrieved.';
          }
        }
      }
    }
  }

  if (!content || looksLikeUrlOnly(content)) {
    const channelHint = sourceUrl && isXPostUrl(sourceUrl)
      ? 'X posts often cannot be fetched. '
      : '';
    res.status(422).json({
      error: fetchError
        ? `${channelHint}Could not fetch the post (${fetchError}). Paste the opportunity text and try again.`
        : `${channelHint}Opportunity text is required. Paste the post if the URL cannot be fetched.`,
      code: 'CONTENT_REQUIRED',
      saved: false,
      fetchError,
      sourceUrl: sourceUrl || null,
    });
    return;
  }

  try {
    const result = await runOpportunityExtraction({ text: content, sourceUrl });
    const suggestion = buildSuggestedTrackerRecord({
      extraction: result.extraction,
      capturedText: content,
      sourceUrl: sourceUrl || result.extraction.link,
    });
    const existing = await loadExistingOpportunities(req, auth.userId);
    const duplicate = findDuplicateOpportunity(existing, suggestion);

    res.json({
      saved: false,
      extraction: result.extraction,
      suggestion,
      alreadySaved: Boolean(duplicate),
      existingId: duplicate?.id || null,
      sourceUrl: sourceUrl || null,
      retrievedText: fetched ? retrievedText : content,
      usedFetchedPage: fetched,
      fetchError,
      modelProvider: result.modelProvider,
      modelName: result.modelName,
    });
  } catch (err) {
    if (err instanceof ExtractionSchemaError) {
      res.status(400).json({ error: err.message, code: 'EXTRACTION_INVALID', saved: false });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Extraction failed.',
      code: 'EXTRACTION_FAILED',
      saved: false,
    });
  }
}

export async function handleConfirmExtractedOpportunity(
  req: Request,
  res: Response,
  auth: ExtractAuth,
): Promise<void> {
  const gate = confirmSuggestedSave({
    confirm: req.body?.confirm === true,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
  });
  if (gate.ok === false) {
    res.status(400).json({ error: gate.error, saved: false, code: 'CONFIRM_REQUIRED' });
    return;
  }

  const suggestion = req.body?.suggestion;
  if (!suggestion || typeof suggestion !== 'object') {
    res.status(400).json({ error: 'suggestion is required.', saved: false });
    return;
  }

  const organisation = typeof suggestion.organisation === 'string' ? suggestion.organisation.trim() : '';
  const programme = typeof suggestion.programme === 'string' ? suggestion.programme.trim() : '';
  if (!organisation || !programme) {
    res.status(400).json({ error: 'organisation and programme are required.', saved: false });
    return;
  }

  const client = userClient(req) || getPrivilegedSupabaseClient();
  if (!client) {
    res.status(503).json({ error: 'Supabase is not configured for saving opportunities.', saved: false });
    return;
  }

  const existing = await loadExistingOpportunities(req, auth.userId);
  const duplicate = findDuplicateOpportunity(existing, {
    url: typeof suggestion.url === 'string' ? suggestion.url : '',
    programme,
    organisation,
  });
  if (duplicate) {
    res.json({
      saved: false,
      alreadySaved: true,
      existingId: duplicate.id,
      message: 'already saved',
    });
    return;
  }

  const now = new Date().toISOString();
  const date = typeof suggestion.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(suggestion.date)
    ? suggestion.date
    : null;
  const url = typeof suggestion.url === 'string' ? suggestion.url.trim() : '';
  const { data, error } = await client
    .from('opportunities')
    .insert({
      user_id: auth.userId,
      organization: organisation,
      title: programme,
      programme,
      category: typeof suggestion.type === 'string' ? suggestion.type.toLowerCase() : 'other',
      link: url || 'https://example.invalid/unspecified',
      status: 'saved',
      tracker_status: 'Interested',
      status_detail: 'Confirmed from an extracted suggestion',
      funding: typeof suggestion.funding === 'string' ? suggestion.funding : null,
      tracker_date: date,
      deadline: date,
      deadline_text: typeof suggestion.deadlineText === 'string' ? suggestion.deadlineText : null,
      deadline_verified: false,
      user_reason: gate.reason,
      tracker_source: 'capture',
      suggested_fields: suggestion.suggestedFields && typeof suggestion.suggestedFields === 'object'
        ? suggestion.suggestedFields
        : {},
      source_url_normalized: url ? normalizeOpportunityUrl(url) : null,
      original_capture_note: typeof suggestion.capturedText === 'string' ? suggestion.capturedText.slice(0, 4000) : null,
      captured_at: typeof suggestion.capturedAt === 'string' ? suggestion.capturedAt : now,
      last_activity_at: now,
    })
    .select('id, title, organization, tracker_status, user_reason, link, tracker_date, deadline_verified')
    .single();

  if (error || !data) {
    res.status(500).json({ error: error?.message || 'Could not save the opportunity.', saved: false });
    return;
  }

  await client.from('opportunity_activity').insert({
    opportunity_id: data.id,
    user_id: auth.userId,
    actor: 'user',
    action: 'confirmed_extraction',
    evidence: gate.reason,
  });

  res.json({ saved: true, alreadySaved: false, opportunity: data });
}
