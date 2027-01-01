import type { Request, Response } from 'express';
import {
  createUserScopedSupabaseClient,
  getPrivilegedSupabaseClient,
} from '../agent/supabase-client.ts';
import type { UserProfileContext } from '../context-builder.ts';
import { generateApplicationMaterial, nextReviewState } from './generate.ts';
import { structuredToHtml, structuredToLatex, type StructuredMaterial } from './latex.ts';
import type { SourceFact } from './provenance.ts';

export interface ApplicationAuth {
  userId: string;
  userProfile?: UserProfileContext;
}

function bearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function db(req: Request) {
  const token = bearerToken(req);
  return (token ? createUserScopedSupabaseClient(token) : null) || getPrivilegedSupabaseClient();
}

function factsFromProfile(profile: UserProfileContext | undefined, notes: string, baseCv: string): SourceFact[] {
  const facts: SourceFact[] = [];
  if (profile?.fullName) facts.push({ id: 'profile.name', text: profile.fullName });
  if (profile?.background) facts.push({ id: 'profile.background', text: profile.background });
  if (profile?.goals) facts.push({ id: 'profile.goals', text: profile.goals });
  (profile?.skills || []).forEach((skill, index) => facts.push({ id: `profile.skill.${index}`, text: skill }));
  (profile?.experiences || []).forEach((exp, index) => {
    const text = [exp.title, exp.organization, exp.description].filter(Boolean).join(' — ');
    if (text) facts.push({ id: `profile.experience.${index}`, text });
  });
  (profile?.educations || []).forEach((edu, index) => {
    const text = [edu.degree, edu.institution, edu.description].filter(Boolean).join(' — ');
    if (text) facts.push({ id: `profile.education.${index}`, text });
  });
  if (notes.trim()) facts.push({ id: 'user.notes', text: notes.trim() });
  if (baseCv.trim()) facts.push({ id: 'cv.base', text: baseCv.trim().slice(0, 2000) });
  return facts;
}

async function loadContext(req: Request, auth: ApplicationAuth, opportunityId?: string) {
  const client = db(req);
  let opportunityText = '';
  let evaluationText = '';
  let baseCv = typeof req.body?.baseCvText === 'string' ? req.body.baseCvText : '';
  if (client && opportunityId) {
    const { data: opp } = await client.from('opportunities').select('*').eq('id', opportunityId).maybeSingle();
    if (opp) {
      opportunityText = [opp.organization, opp.programme || opp.title, opp.description, opp.user_reason, opp.link]
        .filter(Boolean)
        .join('\n');
    }
    const { data: evaluation } = await client
      .from('opportunity_evaluations')
      .select('evaluation, status')
      .eq('opportunity_id', opportunityId)
      .eq('status', 'accepted')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (evaluation?.evaluation) evaluationText = JSON.stringify(evaluation.evaluation);
  }
  if (client && !baseCv) {
    const { data: profile } = await client
      .from('user_profiles')
      .select('profile_data, background')
      .eq('user_id', auth.userId)
      .maybeSingle();
    const parsed = profile?.profile_data && typeof profile.profile_data === 'object'
      ? (profile.profile_data as Record<string, unknown>)
      : {};
    if (typeof parsed.cv_text === 'string') baseCv = parsed.cv_text;
    else if (profile?.background) baseCv = String(profile.background);
  }
  if (client) {
    const { data: memories } = await client
      .from('user_memories')
      .select('title, content')
      .eq('user_id', auth.userId)
      .eq('confirmed', true)
      .limit(12);
    return { opportunityText, evaluationText, baseCv, memories: memories || [] };
  }
  return { opportunityText, evaluationText, baseCv, memories: [] as Array<{ title?: string; content?: string }> };
}

export async function handleGenerateApplication(req: Request, res: Response, auth: ApplicationAuth): Promise<void> {
  const kind = req.body?.kind === 'cover_letter' ? 'cover_letter' : 'cv';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
  const opportunityId = typeof req.body?.opportunityId === 'string' ? req.body.opportunityId : undefined;
  if (!reason) {
    res.status(400).json({ error: 'An explicit reason is required.', accepted: false });
    return;
  }

  const context = await loadContext(req, auth, opportunityId);
  const facts = factsFromProfile(auth.userProfile, notes, context.baseCv);
  context.memories.forEach((memory, index) => {
    const text = [memory.title, memory.content].filter(Boolean).join(': ');
    if (text) facts.push({ id: `memory.${index}`, text });
  });

  try {
    const generated = await generateApplicationMaterial({
      kind,
      reason,
      notes,
      opportunityText: context.opportunityText || String(req.body?.opportunityText || ''),
      evaluationText: context.evaluationText,
      facts,
      baseCv: context.baseCv,
      headingFallback: kind === 'cv' ? 'Curriculum Vitae' : 'Cover letter',
      reviewComment: typeof req.body?.reviewComment === 'string' ? req.body.reviewComment : undefined,
    });

    const client = db(req);
    if (!client) {
      res.status(503).json({ error: 'Supabase is not configured.', accepted: false });
      return;
    }

    const title = typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : kind === 'cv' ? 'Draft CV' : 'Draft cover letter';

    const { data: material, error: materialError } = await client
      .from('application_materials')
      .insert({
        user_id: auth.userId,
        opportunity_id: opportunityId || null,
        kind,
        title,
        status: 'in_review',
      })
      .select('*')
      .single();
    if (materialError || !material) {
      res.status(500).json({ error: materialError?.message || 'Could not create draft material.', accepted: false });
      return;
    }

    const { data: revision, error: revisionError } = await client
      .from('application_material_revisions')
      .insert({
        material_id: material.id,
        user_id: auth.userId,
        source: req.body?.reviewComment ? 'regenerated' : 'generated',
        content_tex: generated.contentTex,
        content_structured: generated.structured,
        provenance: generated.provenance,
        needs_input: generated.needsInput,
        model_provider: generated.modelProvider,
        model_name: generated.modelName,
        prompt_version: generated.promptVersion,
        review_state: 'pending',
      })
      .select('*')
      .single();
    if (revisionError || !revision) {
      res.status(500).json({ error: revisionError?.message || 'Could not store draft revision.', accepted: false });
      return;
    }

    await client.from('application_materials').update({ current_revision_id: revision.id, updated_at: new Date().toISOString() }).eq('id', material.id);

    res.json({
      accepted: false,
      material,
      revision,
      previewHtml: generated.contentHtml,
      baseCv: context.baseCv,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Generation failed.', accepted: false });
  }
}

export async function handleReviewApplication(req: Request, res: Response, auth: ApplicationAuth): Promise<void> {
  const materialId = req.params.id;
  const action = req.body?.action;
  if (!['accept', 'reject', 'changes_requested'].includes(action)) {
    res.status(400).json({ error: 'action must be accept, reject, or changes_requested.' });
    return;
  }
  const client = db(req);
  if (!client) {
    res.status(503).json({ error: 'Supabase is not configured.' });
    return;
  }

  const { data: material } = await client.from('application_materials').select('*').eq('id', materialId).maybeSingle();
  if (!material) {
    res.status(404).json({ error: 'Material not found.' });
    return;
  }
  const { data: revision } = await client
    .from('application_material_revisions')
    .select('*')
    .eq('id', material.current_revision_id)
    .maybeSingle();
  if (!revision) {
    res.status(404).json({ error: 'Current revision not found.' });
    return;
  }

  let reviewState: string;
  try {
    reviewState = nextReviewState(revision.review_state, action);
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Invalid review transition.' });
    return;
  }

  if (req.body?.editedStructured && typeof req.body.editedStructured === 'object') {
    const structured = req.body.editedStructured as StructuredMaterial;
    const tex = structuredToLatex(structured);
    await client.from('application_material_revisions').insert({
      material_id: material.id,
      user_id: auth.userId,
      parent_revision_id: revision.id,
      source: 'user_edit',
      content_tex: tex,
      content_structured: structured,
      provenance: revision.provenance,
      needs_input: revision.needs_input,
      review_state: 'pending',
    });
  }

  await client
    .from('application_material_revisions')
    .update({
      review_state: reviewState,
      review_comment: typeof req.body?.comment === 'string' ? req.body.comment : null,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', revision.id);

  const materialStatus = reviewState === 'accepted' ? 'accepted' : reviewState === 'rejected' ? 'rejected' : 'in_review';
  await client.from('application_materials').update({ status: materialStatus, updated_at: new Date().toISOString() }).eq('id', material.id);

  if (material.opportunity_id) {
    await client.from('opportunity_activity').insert({
      opportunity_id: material.opportunity_id,
      user_id: auth.userId,
      actor: 'user',
      action: `material_${reviewState}`,
      evidence: typeof req.body?.comment === 'string' ? req.body.comment : `Reviewed ${material.kind}`,
    });
  }

  res.json({
    reviewState,
    materialStatus,
    final: reviewState === 'accepted',
    suggestedTrackerStatus: reviewState === 'accepted' ? 'Started' : null,
    previewHtml: structuredToHtml(revision.content_structured as StructuredMaterial),
  });
}

export async function handleListApplications(req: Request, res: Response, auth: ApplicationAuth): Promise<void> {
  const client = db(req);
  if (!client) {
    res.status(503).json({ error: 'Supabase is not configured.' });
    return;
  }
  let query = client.from('application_materials').select('*').eq('user_id', auth.userId).order('updated_at', { ascending: false });
  if (typeof req.query.opportunityId === 'string') query = query.eq('opportunity_id', req.query.opportunityId);
  const { data, error } = await query;
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  res.json({ materials: data || [] });
}

export async function handleGetApplication(req: Request, res: Response, auth: ApplicationAuth): Promise<void> {
  const client = db(req);
  if (!client) {
    res.status(503).json({ error: 'Supabase is not configured.' });
    return;
  }
  const { data: material } = await client.from('application_materials').select('*').eq('id', req.params.id).eq('user_id', auth.userId).maybeSingle();
  if (!material) {
    res.status(404).json({ error: 'Material not found.' });
    return;
  }
  const { data: revisions } = await client
    .from('application_material_revisions')
    .select('*')
    .eq('material_id', material.id)
    .order('created_at', { ascending: false });
  const current = (revisions || []).find((row) => row.id === material.current_revision_id) || revisions?.[0];
  res.json({
    material,
    revisions: revisions || [],
    previewHtml: current ? structuredToHtml(current.content_structured as StructuredMaterial) : '',
    final: material.status === 'accepted',
  });
}
