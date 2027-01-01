import type { Request, Response } from 'express';
import {
  createUserScopedSupabaseClient,
  getPrivilegedSupabaseClient,
} from '../agent/supabase-client.ts';
import type { UserProfileContext } from '../context-builder.ts';
import { FormDraftSchemaError, type FormFieldInput } from './schema.ts';
import { runFormDraft } from './run.ts';
import { recallConfirmedContext } from '../memory/index.ts';

export interface FormDraftAuth {
  userId: string;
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

function parseFields(raw: unknown): FormFieldInput[] {
  if (!Array.isArray(raw)) return [];
  const fields: FormFieldInput[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const row = item as Record<string, unknown>;
    const label = typeof row.label === 'string' ? row.label.trim() : '';
    if (!label) return;
    fields.push({
      id: typeof row.id === 'string' && row.id.trim() ? row.id.trim() : `field-${index + 1}`,
      label,
      kind: typeof row.kind === 'string' ? row.kind : undefined,
    });
  });
  return fields.slice(0, 40);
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

async function loadSavedItems(req: Request, userId: string): Promise<string[]> {
  const client = userClient(req) || getPrivilegedSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('items')
    .select('content, reason, source')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(12);
  if (error || !data) return [];
  return data
    .map((row) => [row.reason, row.content].filter(Boolean).join(': '))
    .filter((line) => String(line).trim())
    .map((line) => String(line).slice(0, 400));
}

async function loadAcceptedEvaluation(req: Request, userId: string): Promise<string> {
  const client = userClient(req) || getPrivilegedSupabaseClient();
  if (!client) return '';
  const { data } = await client
    .from('opportunity_evaluations')
    .select('user_reason, evaluation, status')
    .eq('user_id', userId)
    .in('status', ['accepted', 'edited'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return '';
  return JSON.stringify({
    reason: data.user_reason,
    evaluation: data.evaluation,
  }).slice(0, 4000);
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
    .select('full_name, preferred_name, background, role_type, goals, city, country, profile_data')
    .eq('user_id', userId)
    .maybeSingle();
  if (!data) return base;
  return {
    ...base,
    fullName: data.full_name || base?.fullName,
    preferredName: data.preferred_name || base?.preferredName,
    background: data.background || base?.background,
    roleType: data.role_type || base?.roleType,
    goals: data.goals || base?.goals,
    city: data.city || base?.city,
    country: data.country || base?.country,
  };
}

export async function handleFormDraft(req: Request, res: Response, auth: FormDraftAuth): Promise<void> {
  const fields = parseFields(req.body?.fields);
  const rawThoughts = typeof req.body?.rawThoughts === 'string' ? req.body.rawThoughts : '';
  const pageText = typeof req.body?.pageText === 'string' ? req.body.pageText : '';
  const sourceUrl = typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl : undefined;

  if (!fields.length) {
    res.status(400).json({ error: 'At least one detected field is required.', saved: false });
    return;
  }

  try {
    const [profile, memories, items, evaluation, recalledContext] = await Promise.all([
      enrichProfile(req, auth.userId, auth.userProfile),
      loadConfirmedMemories(req, auth.userId),
      loadSavedItems(req, auth.userId),
      loadAcceptedEvaluation(req, auth.userId),
      recallConfirmedContext(auth.userId, `${rawThoughts}\n${fields.map((field) => field.label).join('\n')}`),
    ]);
    const result = await runFormDraft({
      fields,
      rawThoughts,
      pageText,
      sourceUrl,
      userProfile: profile,
      confirmedMemories: memories,
      recalledContext,
      savedItems: items,
      acceptedEvaluation: evaluation,
    });
    res.json({
      saved: false,
      drafts: result.drafts,
      modelProvider: result.modelProvider,
      modelName: result.modelName,
      recalledContext,
    });
  } catch (err) {
    if (err instanceof FormDraftSchemaError) {
      res.status(400).json({ error: err.message, saved: false });
      return;
    }
    const message = err instanceof Error ? err.message : 'Draft failed.';
    res.status(502).json({ error: message, saved: false });
  }
}
