import { getPrivilegedSupabaseClient } from '../agent/supabase-client.ts';
import { routeWebIntelligence } from '../web-intelligence.ts';
import { runOpportunityExtraction } from '../extraction/run.ts';
import { readLinkCache, writeLinkCache } from './link-cache.ts';

export type HelperJobStatus = 'queued' | 'working' | 'waiting_on_user' | 'done' | 'failed' | 'canceled';

export interface HelperJob {
  id: string;
  user_id: string;
  kind: string;
  status: HelperJobStatus;
  payload: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  error?: string | null;
  created_at: string;
  updated_at: string;
}

const memoryJobs = new Map<string, HelperJob[]>();

export function resetHelperJobsForTesting(): void {
  memoryJobs.clear();
}

export async function enqueueHelperJob(input: {
  userId: string;
  kind: string;
  payload: Record<string, unknown>;
}): Promise<HelperJob> {
  const now = new Date().toISOString();
  const job: HelperJob = {
    id: crypto.randomUUID(),
    user_id: input.userId,
    kind: input.kind,
    status: 'queued',
    payload: input.payload,
    result: null,
    error: null,
    created_at: now,
    updated_at: now,
  };
  const db = getPrivilegedSupabaseClient();
  if (!db) {
    const list = memoryJobs.get(input.userId) || [];
    memoryJobs.set(input.userId, [job, ...list]);
    return job;
  }
  const { data, error } = await db.from('helper_jobs').insert(job).select('*').single();
  if (error || !data) throw new Error(error?.message || 'Could not queue job.');
  return data as HelperJob;
}

export async function getHelperJob(userId: string, id: string): Promise<HelperJob | null> {
  const db = getPrivilegedSupabaseClient();
  if (!db) return (memoryJobs.get(userId) || []).find((job) => job.id === id) || null;
  const { data } = await db.from('helper_jobs').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
  return (data as HelperJob) || null;
}

async function saveJob(job: HelperJob): Promise<HelperJob> {
  job.updated_at = new Date().toISOString();
  const db = getPrivilegedSupabaseClient();
  if (!db) {
    const list = memoryJobs.get(job.user_id) || [];
    memoryJobs.set(job.user_id, [job, ...list.filter((item) => item.id !== job.id)]);
    return job;
  }
  const { data } = await db
    .from('helper_jobs')
    .update({
      status: job.status,
      result: job.result || null,
      error: job.error || null,
      updated_at: job.updated_at,
    })
    .eq('id', job.id)
    .eq('user_id', job.user_id)
    .select('*')
    .single();
  return (data as HelperJob) || job;
}

export async function processHelperJob(userId: string, id: string): Promise<HelperJob | null> {
  const job = await getHelperJob(userId, id);
  if (!job) return null;
  if (job.status !== 'queued') return job;

  job.status = 'working';
  await saveJob(job);

  try {
    if (job.kind === 'link_ingest') {
      const url = typeof job.payload.url === 'string' ? job.payload.url : '';
      const cached = url ? await readLinkCache(userId, url) : null;
      let markdown = cached?.markdown || '';
      let title = cached?.title;
      let cacheHit = Boolean(cached);
      if (url && !cached) {
        const retrieved = await routeWebIntelligence({
          url,
          userId,
          accountId: userId,
          sessionId: `job_${job.id}`,
          feature: 'web_retrieval',
          allowFallback: true,
          timeoutMs: 8_000,
        });
        if (retrieved.status === 'failed' || !retrieved.content?.trim()) {
          throw new Error(retrieved.error?.message || 'The page could not be retrieved.');
        }
        markdown = retrieved.content.trim();
        title = retrieved.title;
        await writeLinkCache({ userId, url, title, markdown });
      }
      const text = markdown || (typeof job.payload.text === 'string' ? job.payload.text : '');
      const extracted = text ? await runOpportunityExtraction({ text, sourceUrl: url || undefined }) : null;
      job.status = 'waiting_on_user';
      job.result = {
        cacheHit,
        title: extracted?.extraction.title || title || null,
        deadline: extracted?.extraction.deadline || null,
        extraction: extracted?.extraction || null,
        modelProvider: extracted?.modelProvider || null,
        saved: false,
        note: 'Nothing was saved. Confirm with a reason if you want this on Opportunities.',
      };
      return saveJob(job);
    }

    job.status = 'done';
    job.result = { note: 'No long-running work was required.' };
    return saveJob(job);
  } catch (err) {
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : String(err);
    return saveJob(job);
  }
}

export function inquiryNeedsBackgroundJob(inquiry: string): boolean {
  return /https?:\/\/\S+/i.test(inquiry);
}
