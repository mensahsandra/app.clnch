// Suppress verbose Composio promotional and debug logs in stdout/stderr
if (!process.env.COMPOSIO_LOGGING_LEVEL) {
  process.env.COMPOSIO_LOGGING_LEVEL = 'error';
}

import type { Composio, ComposioToolSet } from 'composio-core';
import type { ToolDefinition } from '../agent/types';

let composioSdkPromise: Promise<typeof import('composio-core')> | null = null;
let cachedComposio: Composio | null = null;
let cachedToolSet: ComposioToolSet | null = null;
let lastKeyUsed: string = '';

let runtimeCustomApiKey: string = '';

async function loadComposioSdk(): Promise<typeof import('composio-core')> {
  if (!composioSdkPromise) {
    composioSdkPromise = import('composio-core');
  }
  return composioSdkPromise;
}

export function setRuntimeComposioKey(key: string): void {
  runtimeCustomApiKey = key.trim();
  cachedComposio = null;
  cachedToolSet = null;
}

export function getComposioApiKey(): string {
  return runtimeCustomApiKey || process.env.COMPOSIO_API_KEY || '';
}

export async function getComposioClient(overrideKey?: string): Promise<{
  client: Composio | null;
  toolSet: ComposioToolSet | null;
  error?: string;
}> {
  const key = overrideKey?.trim() || getComposioApiKey();
  if (!key) {
    return { client: null, toolSet: null, error: 'COMPOSIO_API_KEY is not configured.' };
  }

  if (cachedComposio && cachedToolSet && lastKeyUsed === key) {
    return { client: cachedComposio, toolSet: cachedToolSet };
  }

  try {
    const { Composio: ComposioCtor, ComposioToolSet: ComposioToolSetCtor } = await loadComposioSdk();
    const client = new ComposioCtor({ apiKey: key });
    const toolSet = new ComposioToolSetCtor({ apiKey: key });
    cachedComposio = client;
    cachedToolSet = toolSet;
    lastKeyUsed = key;
    return { client, toolSet };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to initialize Composio';
    return { client: null, toolSet: null, error: msg };
  }
}

/**
 * Checks connection status against Composio backend
 */
export async function getComposioStatus(overrideKey?: string): Promise<{
  configured: boolean;
  status: 'connected' | 'unconfigured' | 'error';
  message: string;
  connectedAccounts: Array<{
    id: string;
    appName: string;
    status: string;
    createdAt?: string;
  }>;
}> {
  const key = overrideKey?.trim() || getComposioApiKey();
  if (!key) {
    return {
      configured: false,
      status: 'unconfigured',
      message: 'Composio API key is not configured. Add it in Settings or environment.',
      connectedAccounts: [],
    };
  }

  // 1. Direct verified check against Composio API v3
  try {
    const resp = await fetch('https://backend.composio.dev/api/v3/connected_accounts', {
      headers: { 'x-api-key': key },
      signal: AbortSignal.timeout(6000),
    });

    if (resp.status === 401 || resp.status === 403) {
      return {
        configured: false,
        status: 'error',
        message: 'Invalid or unauthorized Composio API key.',
        connectedAccounts: [],
      };
    }

    if (resp.ok) {
      const data: any = await resp.json().catch(() => null);
      const rawItems = Array.isArray(data) ? data : (data?.items || []);
      const mapped = rawItems.map((acc: any) => ({
        id: acc.id || acc.connectionId || '',
        appName: acc.appUniqueId || acc.appName || acc.app || 'unknown',
        status: acc.status || 'ACTIVE',
        createdAt: acc.createdAt,
      }));

      return {
        configured: true,
        status: 'connected',
        message: `Composio connected. ${mapped.length} account(s) linked.`,
        connectedAccounts: mapped,
      };
    }
  } catch {
    // If direct fetch fails or times out, proceed to SDK fallback
  }

  // 2. SDK fallback with guarded arguments
  const { client, error } = await getComposioClient(key);
  if (!client || error) {
    return {
      configured: false,
      status: 'error',
      message: error || 'Failed to initialize Composio client.',
      connectedAccounts: [],
    };
  }

  try {
    // Note: client.connectedAccounts.list requires an object argument ({}) to satisfy Zod schema
    const accounts = await client.connectedAccounts.list({});
    const mapped = (accounts?.items || []).map((acc: any) => ({
      id: acc.id || acc.connectionId || '',
      appName: acc.appUniqueId || acc.appName || acc.app || 'unknown',
      status: acc.status || 'ACTIVE',
      createdAt: acc.createdAt,
    }));

    return {
      configured: true,
      status: 'connected',
      message: `Composio connected. ${mapped.length} account(s) linked.`,
      connectedAccounts: mapped,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error validating Composio API key';
    return {
      configured: false,
      status: 'error',
      message: msg,
      connectedAccounts: [],
    };
  }
}

/**
 * Initiates an OAuth connection flow for an app (e.g. googlecalendar, gmail, github, notion, slack)
 */
export async function initiateAppConnection(params: {
  appName: string;
  redirectUrl?: string;
  overrideKey?: string;
}): Promise<{ redirectUrl?: string; connectionId?: string; error?: string }> {
  const { client, error } = await getComposioClient(params.overrideKey);
  if (!client || error) {
    return { error: error || 'Composio not configured.' };
  }

  try {
    const connectionRequest = await client.connectedAccounts.initiate({
      appName: params.appName.toLowerCase().replace(/\s+/g, ''),
      redirectUri: params.redirectUrl || undefined,
    });

    return {
      redirectUrl: connectionRequest?.redirectUrl,
      connectionId:
        (connectionRequest as { connectedAccountId?: string; connectionId?: string })?.connectedAccountId ||
        (connectionRequest as { connectionId?: string })?.connectionId,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to initiate app connection in Composio';
    return { error: msg };
  }
}

/**
 * Disconnects a linked service account in Composio
 */
export async function disconnectConnectedAccount(params: {
  connectionId: string;
  overrideKey?: string;
}): Promise<{ success: boolean; message: string; error?: string }> {
  const { client, error } = await getComposioClient(params.overrideKey);
  if (!client || error) {
    return { success: false, message: 'Composio not configured.', error: error || 'Client uninitialized' };
  }

  try {
    await client.connectedAccounts.delete({ connectedAccountId: params.connectionId });
    return {
      success: true,
      message: 'Account disconnected successfully. Previously saved records, notes, and activity events remain securely in CLNCH.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to disconnect account';
    return { success: false, message: msg, error: msg };
  }
}

/**
 * Executes a Composio tool / action
 */
export async function executeComposioAction(params: {
  actionName: string;
  parameters: Record<string, unknown>;
  overrideKey?: string;
}): Promise<{ success: boolean; data?: unknown; error?: string }> {
  const { toolSet, error } = await getComposioClient(params.overrideKey);
  if (!toolSet || error) {
    return { success: false, error: error || 'Composio not configured.' };
  }

  try {
    const result = await toolSet.executeAction({
      action: params.actionName as any,
      params: params.parameters,
    });
    return { success: true, data: result };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed executing Composio action';
    return { success: false, error: msg };
  }
}

/**
 * Dynamically exports standard Composio tool definitions for the CLNCH Agent ToolRegistry.
 */
export function createComposioAgentTools(): ToolDefinition<any, any>[] {
  return [
    {
      name: 'composio_check_calendar',
      description: 'Check Google Calendar for upcoming schedule conflicts or interview slots using Composio.',
      schema: {
        fields: {
          timeMin: { type: 'string', description: 'ISO 8601 start timestamp', required: false },
          timeMax: { type: 'string', description: 'ISO 8601 end timestamp', required: false },
        },
      },
      security: {
        requiresAuth: true,
        isMutation: false,
        requiresApproval: false,
      },
      execute: async (input: { timeMin?: string; timeMax?: string }) => {
        const res = await executeComposioAction({
          actionName: 'GOOGLECALENDAR_FIND_FREE_SLOTS',
          parameters: input || {},
        });
        if (!res.success) {
          return {
            success: false,
            error: res.error,
            metadata: { source: 'composio' },
          };
        }
        return {
          success: true,
          data: res.data,
          metadata: { source: 'composio_googlecalendar' },
        };
      },
    },
    {
      name: 'composio_search_emails',
      description: 'Search Gmail inbox for opportunity updates, interview requests, or decision notices using Composio.',
      schema: {
        fields: {
          query: {
            type: 'string',
            description: 'Gmail search query, e.g. "interview" or "application status"',
            required: true,
          },
        },
      },
      security: {
        requiresAuth: true,
        isMutation: false,
        requiresApproval: false,
      },
      validate: (input: { query?: string }) => {
        if (!input?.query || typeof input.query !== 'string' || !input.query.trim()) {
          return { valid: false, error: 'A non-empty email search query is required.' };
        }
        return { valid: true };
      },
      execute: async (input: { query: string }) => {
        const res = await executeComposioAction({
          actionName: 'GMAIL_FETCH_EMAILS',
          parameters: { q: input.query, maxResults: 5 },
        });
        if (!res.success) {
          return {
            success: false,
            error: res.error,
            metadata: { source: 'composio' },
          };
        }
        return {
          success: true,
          data: res.data,
          metadata: { source: 'composio_gmail' },
        };
      },
    },
    {
      name: 'composio_create_external_task',
      description: 'Create an external task or reminder in Notion, Linear, or GitHub via Composio.',
      schema: {
        fields: {
          app: { type: 'string', description: 'Destination platform: github, notion, or linear', required: true },
          title: { type: 'string', description: 'Title of the task or issue', required: true },
          description: { type: 'string', description: 'Detailed action instructions', required: false },
        },
      },
      security: {
        requiresAuth: true,
        isMutation: true,
        requiresApproval: true,
        consequence: 'Creates an external issue, task, or database page in the connected Notion, Linear, or GitHub account.',
      },
      validate: (input: { app?: string; title?: string }) => {
        if (!input?.app || !['github', 'notion', 'linear'].includes(input.app)) {
          return { valid: false, error: 'app must be one of github, notion, or linear.' };
        }
        if (!input?.title || typeof input.title !== 'string' || !input.title.trim()) {
          return { valid: false, error: 'title is required to create an external task.' };
        }
        return { valid: true };
      },
      execute: async (input: { app: string; title: string; description?: string }) => {
        let actionName = 'GITHUB_CREATE_AN_ISSUE';
        if (input.app === 'notion') actionName = 'NOTION_CREATE_A_DATABASE_PAGE';
        else if (input.app === 'linear') actionName = 'LINEAR_CREATE_AN_ISSUE';

        const res = await executeComposioAction({
          actionName,
          parameters: { title: input.title, body: input.description },
        });
        return {
          success: res.success,
          data: res.data,
          error: res.error,
          metadata: { source: `composio_${input.app}` },
        };
      },
    },
  ];
}
