import {
  labelSearchHit,
  type ConfirmedMemoryInput,
  type MemoryAddResult,
  type MemoryLayer,
  type MemorySearchHit,
} from './types.ts';

interface Mem0MemoryItem {
  id: string;
  memory?: string;
  score?: number;
  metadata?: Record<string, unknown>;
}

interface Mem0Client {
  add(
    messages: string,
    config: {
      userId: string;
      infer?: boolean;
      metadata?: Record<string, unknown>;
    },
  ): Promise<{ results?: Mem0MemoryItem[] }>;
  search(
    query: string,
    config: { filters?: Record<string, unknown>; topK?: number },
  ): Promise<{ results?: Mem0MemoryItem[] }>;
  getAll(config: { filters?: Record<string, unknown>; topK?: number }): Promise<{ results?: Mem0MemoryItem[] }>;
  delete(memoryId: string): Promise<unknown>;
  deleteAll(config: { userId: string }): Promise<unknown>;
}

let clientOverride: Mem0Client | undefined;
let cachedClient: Mem0Client | undefined;

export function setMem0ClientForTesting(client?: Mem0Client): void {
  clientOverride = client;
  cachedClient = undefined;
}

function embeddingDims(): number {
  const parsed = Number(process.env.MEM0_EMBEDDING_DIMS || '768');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 768;
}

function resolveEmbedder(): { provider: string; config: Record<string, unknown> } {
  const explicit = (process.env.MEM0_EMBEDDER || '').trim().toLowerCase();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const openaiKey = (process.env.OPENAI_API_KEY || '').trim();
  const model = (process.env.MEM0_EMBEDDING_MODEL || '').trim();

  if (explicit === 'openai' || (!explicit && !geminiKey && openaiKey)) {
    if (!openaiKey) throw new Error('MEM0_EMBEDDER=openai requires OPENAI_API_KEY.');
    return {
      provider: 'openai',
      config: { apiKey: openaiKey, model: model || 'text-embedding-3-small' },
    };
  }

  if (!geminiKey) {
    throw new Error('Mem0 needs an embedder. Set GEMINI_API_KEY or OPENAI_API_KEY.');
  }
  return {
    provider: 'gemini',
    config: { apiKey: geminiKey, model: model || 'text-embedding-004' },
  };
}

function resolveLlm(): { provider: string; config: Record<string, unknown> } {
  const xaiKey = (process.env.XAI_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (xaiKey) {
    return {
      provider: 'xai',
      config: {
        apiKey: xaiKey,
        model: (process.env.MEM0_LLM_MODEL || process.env.XAI_MODEL || 'grok-4.7').trim(),
        temperature: 0.1,
      },
    };
  }
  if (geminiKey) {
    return {
      provider: 'gemini',
      config: {
        apiKey: geminiKey,
        model: (process.env.MEM0_LLM_MODEL || 'gemini-3.8-flash').trim(),
        temperature: 0.1,
      },
    };
  }
  throw new Error('Mem0 OSS still constructs an LLM client. Set XAI_API_KEY or GEMINI_API_KEY.');
}

function resolveVectorStore(): { provider: string; config: Record<string, unknown> } {
  const store = (process.env.MEM0_VECTOR_STORE || 'supabase').trim().toLowerCase();
  const dims = embeddingDims();

  if (store === 'memory') {
    return { provider: 'memory', config: { collectionName: 'clnch_memories', embeddingModelDims: dims } };
  }

  if (store === 'pgvector') {
    const connectionString = (process.env.MEM0_DATABASE_URL || process.env.SUPABASE_DB_URL || '').trim();
    if (!connectionString) {
      throw new Error('MEM0_VECTOR_STORE=pgvector requires MEM0_DATABASE_URL or SUPABASE_DB_URL.');
    }
    const withSearchPath = connectionString.includes('search_path')
      ? connectionString
      : `${connectionString}${connectionString.includes('?') ? '&' : '?'}options=-c%20search_path%3Dmem0`;
    return {
      provider: 'pgvector',
      config: {
        collectionName: 'memories',
        embeddingModelDims: dims,
        connectionString: withSearchPath,
        ssl: { rejectUnauthorized: false },
        hnsw: true,
      },
    };
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('MEM0_VECTOR_STORE=supabase requires VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  return {
    provider: 'supabase',
    config: {
      collectionName: 'mem0_oss_memories',
      tableName: 'mem0_oss_memories',
      embeddingModelDims: dims,
      supabaseUrl,
      supabaseKey,
    },
  };
}

async function loadClient(): Promise<Mem0Client> {
  if (clientOverride) return clientOverride;
  if (cachedClient) return cachedClient;

  const imported = await import('mem0ai/oss');
  const MemoryCtor = (imported as { Memory?: new (config: unknown) => Mem0Client }).Memory;
  if (!MemoryCtor) {
    throw new Error('mem0ai/oss did not export Memory.');
  }

  cachedClient = new MemoryCtor({
    llm: resolveLlm(),
    embedder: resolveEmbedder(),
    vectorStore: resolveVectorStore(),
    disableHistory: true,
  });
  return cachedClient;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function toHit(item: Mem0MemoryItem): MemorySearchHit {
  const metadata = item.metadata || {};
  return labelSearchHit({
    memoryId: item.id,
    text: (item.memory || asString(metadata.data) || '').trim(),
    score: item.score,
    supabaseTable: asString(metadata.supabase_table),
    supabaseId: asString(metadata.supabase_id),
    reason: asString(metadata.reason),
    source: asString(metadata.source),
  });
}

export class Mem0MemoryLayer implements MemoryLayer {
  readonly id = 'mem0' as const;

  async add(input: ConfirmedMemoryInput): Promise<MemoryAddResult> {
    const client = await loadClient();
    const result = await client.add(input.content.trim(), {
      userId: input.userId,
      infer: false,
      metadata: {
        reason: input.reason.trim(),
        source: input.source.trim(),
        supabase_table: input.supabaseTable,
        supabase_id: input.supabaseId,
        confirmed: true,
        ...(input.extra || {}),
      },
    });
    const memoryIds = (result.results || []).map((item) => item.id).filter(Boolean);
    return { written: true, memoryIds };
  }

  async search(userId: string, query: string, limit = 8): Promise<MemorySearchHit[]> {
    const client = await loadClient();
    const result = await client.search(query, {
      filters: { user_id: userId },
      topK: limit,
    });
    return (result.results || []).map(toHit).filter((hit) => hit.text);
  }

  async deleteBySupabaseId(userId: string, supabaseTable: string, supabaseId: string): Promise<number> {
    const client = await loadClient();
    const listed = await client.getAll({
      filters: { user_id: userId, supabase_id: supabaseId },
      topK: 100,
    });
    const matches = (listed.results || []).filter((item) => {
      const table = asString(item.metadata?.supabase_table);
      return !table || table === supabaseTable;
    });
    for (const item of matches) {
      await client.delete(item.id);
    }
    return matches.length;
  }

  async purgeUser(userId: string): Promise<number> {
    const client = await loadClient();
    const listed = await client.getAll({ filters: { user_id: userId }, topK: 1000 });
    const count = (listed.results || []).length;
    await client.deleteAll({ userId });
    return count;
  }
}
