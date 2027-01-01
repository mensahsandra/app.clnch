import type { Request, Response } from 'express';
import {
  createUserScopedSupabaseClient,
  getPrivilegedSupabaseClient,
} from '../agent/supabase-client.ts';
import type { UserProfileContext } from '../context-builder.ts';
import { routeWebIntelligence } from '../web-intelligence.ts';
import { validateTargetUrl } from '../web/security.ts';
import { EvaluationSchemaError, type OpportunityEvaluation } from './schema.ts';
import { runOpportunityEvaluation } from './run.ts';
import {
  forgetSupabaseRecord,
  recallConfirmedContext,
  rememberConfirmedAction,
} from '../memory/index.ts';

export interface EvaluateAuth {
  userId: string;
  accountId?: string;
  userProfile?: UserProfileContext;
}

function bearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function userClient(req: Request) {
  const token = bearerToken(req);
  return token ? createUserScopedSupabaseClient(token) : null;
}

async function loadConfirmedMemories(req: Request, userId: string): Promise<string[]> {
  const client = getPrivilegedSupabaseClient() || userClient(req);
  if (!client) return [];
  const { data, error } = await client
    .from('user_memories')
    .select('title, content, confirmed, archived')
    .eq('user_id', userId)
    .eq('confirmed', true)
    .eq('archived', false)
    .limit(20);
  if (error || !data) return [];
  return data
    .map((row) => [row.title, row.content].filter(Boolean).join(': '))
    .filter((line) => line.trim());
}

async function enrichProfile(
  req: Request,
  userId: string,
  base?: UserProfileContext,
): Promise<UserProfileContext | undefined> {
  const client = getPrivilegedSupabaseClient() || userClient(req);
  if (!client) return base;
  const { data } = await client
    .from('user_profiles')
    .select('full_name, preferred_name, background, role_type, goals, opportunity_types, city, country, experiences, educations, profile_data')
    .eq('user_id', userId)
    .maybeSingle();
  if (!data) return base;
  const profileData = data.profile_data && typeof data.profile_data === 'object'
    ? (data.profile_data as Record<string, unknown>)
    : {};
  const skills = Array.isArray(profileData.skills)
    ? profileData.skills.filter((item): item is string => typeof item === 'string')
    : base?.skills;
  return {
    ...base,
    fullName: data.full_name || base?.fullName,
    preferredName: data.preferred_name || base?.preferredName,
    background: data.background || base?.background,
    roleType: data.role_type || base?.roleType,
    goals: data.goals || base?.goals,
    opportunityTypes: data.opportunity_types || base?.opportunityTypes,
    city: data.city || base?.city,
    country: data.country || base?.country,
    skills,
    experiences: Array.isArray(data.experiences) ? data.experiences : base?.experiences,
    educations: Array.isArray(data.educations) ? data.educations : base?.educations,
  };
}

function extractUrl(content: string, sourceUrl?: string): string | undefined {
  if (sourceUrl?.trim()) return sourceUrl.trim();
  const match = content.match(/\bhttps?:\/\/[^\s<>"']+/i);
  return match?.[0];
}

function looksLikeUrlOnly(content: string): boolean {
  return /^https?:\/\/\S+$/i.test(content.trim());
}

export async function handleEvaluateOpportunity(
  req: Request,
  res: Response,
  auth: EvaluateAuth,
): Promise<void> {
  const body = req.body || {};
  const userReason = typeof body.reason === 'string' ? body.reason.trim() : '';
  let content = typeof body.content === 'string' ? body.content.trim() : '';
  const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : undefined;

  if (!userReason) {
    res.status(400).json({ error: 'An explicit reason is required before evaluation.', code: 'REASON_REQUIRED' });
    return;
  }

  const url = extractUrl(content, sourceUrl);
  let retrievedText: string | null = null;
  let fetchError: string | null = null;
  let fetched = false;

  if (url && (!content || looksLikeUrlOnly(content))) {
    const urlCheck = validateTargetUrl(url);
    if (!urlCheck.valid) {
      fetchError = urlCheck.error || 'URL is not allowed.';
    } else {
      try {
        const retrieved = await routeWebIntelligence({
          url,
          userId: auth.userId,
          accountId: auth.accountId || auth.userId,
          sessionId: typeof body.sessionId === 'string' ? body.sessionId : `eval_${Date.now()}`,
          feature: 'web_retrieval',
          allowFallback: true,
        });
        if (retrieved.status !== 'failed' && retrieved.content?.trim()) {
          retrievedText = retrieved.content.trim();
          content = retrievedText;
          fetched = true;
        } else {
          fetchError = retrieved.error?.message || 'The page could not be retrieved.';
        }
      } catch (err) {
        fetchError = err instanceof Error ? err.message : 'The page could not be retrieved.';
      }
    }
  }

  if (!content || looksLikeUrlOnly(content)) {
    res.status(422).json({
      error: fetchError
        ? `Could not fetch the posting (${fetchError}). Paste the opportunity text and try again.`
        : 'Opportunity text is required. Paste the posting if the URL cannot be fetched.',
      code: 'CONTENT_REQUIRED',
      fetchError,
      sourceUrl: url || null,
    });
    return;
  }

  try {
    const [profile, memories, recalledContext] = await Promise.all([
      enrichProfile(req, auth.userId, auth.userProfile),
      loadConfirmedMemories(req, auth.userId),
      recallConfirmedContext(auth.userId, `${userReason}\n${content.slice(0, 2000)}`),
    ]);
    const result = await runOpportunityEvaluation({
      userReason,
      opportunityContent: content,
      sourceUrl: url,
      userProfile: profile,
      confirmedMemories: memories,
      recalledContext,
    });

    res.json({
      saved: false,
      evaluation: result.evaluation,
      sourceUrl: url || null,
      retrievedText: fetched ? result.retrievedContent : content,
      contentHash: result.contentHash,
      fetchError,
      usedFetchedPage: fetched,
      recalledContext,
    });
  } catch (err) {
    if (err instanceof EvaluationSchemaError) {
      res.status(400).json({ error: err.message, code: 'EVALUATION_INVALID' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Evaluation failed.';
    res.status(502).json({
      error: message,
      code: 'EVALUATION_FAILED',
      saved: false,
    });
  }
}

export async function handleSaveOpportunityEvaluation(
  req: Request,
  res: Response,
  auth: EvaluateAuth,
): Promise<void> {
  const body = req.body || {};
  const accept = body.accept === true;
  if (!accept) {
    res.status(400).json({
      error: 'Evaluation is saved only after the user accepts it.',
      code: 'ACCEPT_REQUIRED',
      saved: false,
    });
    return;
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  const evaluation = body.evaluation as OpportunityEvaluation | undefined;
  if (!reason || !content || !evaluation || typeof evaluation !== 'object') {
    res.status(400).json({ error: 'reason, content, and evaluation are required to save.', saved: false });
    return;
  }

  const client = userClient(req) || getPrivilegedSupabaseClient();
  if (!client) {
    res.status(503).json({ error: 'Supabase is not configured for saving evaluations.', saved: false });
    return;
  }

  const tags = Array.isArray(body.tags) ? body.tags.filter((tag: unknown) => typeof tag === 'string') : ['opportunity'];
  const { data: item, error: itemError } = await client
    .from('items')
    .insert({
      content,
      reason,
      source: typeof body.source === 'string' ? body.source : 'clipboard',
      tags,
      user_id: auth.userId,
    })
    .select('id, content, reason, source, created_at, user_id, tags')
    .single();

  if (itemError || !item) {
    res.status(500).json({ error: itemError?.message || 'Could not save the item.', saved: false });
    return;
  }

  const edited = Boolean(body.userEdits && typeof body.userEdits === 'object' && Object.keys(body.userEdits).length);
  const { data: savedEval, error: evalError } = await client
    .from('opportunity_evaluations')
    .insert({
      item_id: item.id,
      user_id: auth.userId,
      source_url: typeof body.sourceUrl === 'string' ? body.sourceUrl : null,
      source_content: content,
      source_content_hash: typeof body.contentHash === 'string' ? body.contentHash : null,
      user_reason: reason,
      evaluation,
      overall_score: typeof evaluation.overall_score === 'number' ? evaluation.overall_score : null,
      model_provider: evaluation.metadata?.model_provider || null,
      model_name: evaluation.metadata?.model_name || null,
      prompt_version: evaluation.metadata?.prompt_version || null,
      status: edited ? 'edited' : 'accepted',
      user_edits: edited ? body.userEdits : {},
    })
    .select('id, item_id, status, overall_score, created_at')
    .single();

  if (evalError || !savedEval) {
    res.status(500).json({
      error: evalError?.message || 'Item saved but evaluation could not be stored.',
      item,
      saved: false,
    });
    return;
  }

  let memorySync: { written: boolean; skippedReason?: string } = { written: false, skippedReason: 'not_attempted' };
  try {
    const itemWrite = await rememberConfirmedAction({
      confirmed: true,
      userId: auth.userId,
      content,
      reason,
      source: typeof body.source === 'string' ? body.source : 'clipboard',
      supabaseTable: 'items',
      supabaseId: item.id,
    });
    const evalWrite = await rememberConfirmedAction({
      confirmed: true,
      userId: auth.userId,
      content: `${evaluation.summary}\nScore: ${evaluation.overall_score} (${evaluation.label})`,
      reason,
      source: typeof body.sourceUrl === 'string' ? body.sourceUrl : 'evaluation',
      supabaseTable: 'opportunity_evaluations',
      supabaseId: savedEval.id,
    });
    memorySync = {
      written: itemWrite.written || evalWrite.written,
      skippedReason: itemWrite.skippedReason || evalWrite.skippedReason,
    };
  } catch (err) {
    memorySync = {
      written: false,
      skippedReason: err instanceof Error ? err.message : 'memory_sync_failed',
    };
  }

  res.json({ saved: true, item, evaluation: savedEval, memorySync });
}

export async function syncDeletedItemMemory(userId: string, itemId: string): Promise<number> {
  const itemDeleted = await forgetSupabaseRecord(userId, 'items', itemId);
  return itemDeleted;
}
