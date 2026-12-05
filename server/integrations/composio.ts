// Direct Composio v3 REST API integration (zero composio-core CJS/ESM runtime dependency)
import type { ToolDefinition } from '../agent/types';
import { redactSecrets } from '../web/security.ts';

const COMPOSIO_API_BASE = 'https://backend.composio.dev/api/v3';
const REQUEST_TIMEOUT_MS = 10000;

let runtimeCustomApiKey = '';

export function setRuntimeComposioKey(key: string): void {
  runtimeCustomApiKey = key.trim();
}

export function getComposioApiKey(overrideKey?: string): string {
  return (overrideKey || runtimeCustomApiKey || process.env.COMPOSIO_API_KEY || '').trim();
}

export interface ComposioConnectedAccount {
  id: string;
  appName: string;
  identifier?: string;
  status: string;
  createdAt?: string;
}

export interface ComposioStatusResult {
  configured: boolean;
  status: 'connected' | 'unconfigured' | 'error';
  message: string;
  connectedAccounts: ComposioConnectedAccount[];
}

function normalizeToolkitSlug(appName: string): string {
  return appName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

function extractComposioErrorMessage(payload: any, fallback: string): string {
  if (!payload) return fallback;
  if (typeof payload === 'string') return redactSecrets(payload);
  const raw =
    payload?.error?.message ||
    payload?.error?.suggested_fix ||
    (typeof payload?.error === 'string' ? payload.error : '') ||
    payload?.message ||
    payload?.detail ||
    fallback;
  return redactSecrets(String(raw || fallback));
}

function mapConnectedAccount(acc: any): ComposioConnectedAccount {
  const toolkitSlug =
    acc?.toolkit?.slug ||
    acc?.toolkit_slug ||
    acc?.appUniqueId ||
    acc?.appName ||
    acc?.app ||
    'unknown';

  const identifier =
    acc?.data?.email ||
    acc?.state?.val?.email ||
    acc?.state?.val?.username ||
    acc?.meta?.email ||
    acc?.user_email ||
    acc?.alias ||
    undefined;

  return {
    id: String(acc?.id || acc?.nanoid || acc?.connectionId || ''),
    appName: String(toolkitSlug).toLowerCase(),
    identifier: typeof identifier === 'string' && identifier.trim() ? identifier.trim() : undefined,
    status: String(acc?.status || 'ACTIVE').toUpperCase(),
    createdAt: acc?.created_at || acc?.createdAt,
  };
}

async function composioFetch(
  path: string,
  apiKey: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: any }> {
  const headers = new Headers(init.headers || {});
  headers.set('x-api-key', apiKey);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${COMPOSIO_API_BASE}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await response.text().catch(() => '');
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  return { ok: response.ok, status: response.status, data };
}

/**
 * Checks connection status and lists connected accounts against Composio v3 API.
 */
export async function getComposioStatus(
  overrideKey?: string,
  userId?: string
): Promise<ComposioStatusResult> {
  const key = getComposioApiKey(overrideKey);
  if (!key) {
    return {
      configured: false,
      status: 'unconfigured',
      message: 'Composio API key is not configured. Add it in Settings or environment.',
      connectedAccounts: [],
    };
  }

  try {
    const query = new URLSearchParams();
    if (userId && userId.trim()) {
      query.set('user_ids', `${userId.trim()},default`);
    }
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await composioFetch(`/connected_accounts${qs}`, key, { method: 'GET' });

    if (res.status === 401 || res.status === 403) {
      return {
        configured: false,
        status: 'error',
        message: extractComposioErrorMessage(res.data, 'Invalid or unauthorized Composio API key.'),
        connectedAccounts: [],
      };
    }

    if (!res.ok) {
      return {
        configured: false,
        status: 'error',
        message: extractComposioErrorMessage(
          res.data,
          `Composio status check failed (${res.status}).`
        ),
        connectedAccounts: [],
      };
    }

    const rawItems = Array.isArray(res.data) ? res.data : res.data?.items || [];
    const mapped = rawItems
      .map(mapConnectedAccount)
      .filter((acc: ComposioConnectedAccount) => Boolean(acc.id));

    return {
      configured: true,
      status: 'connected',
      message: `Composio connected. ${mapped.length} account(s) linked.`,
      connectedAccounts: mapped,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to reach Composio API.';
    return {
      configured: false,
      status: 'error',
      message: redactSecrets(msg),
      connectedAccounts: [],
    };
  }
}

/**
 * Finds an enabled Composio auth_config for a toolkit, or auto-creates a Composio-managed one.
 */
async function resolveOrCreateAuthConfigId(
  toolkitSlug: string,
  apiKey: string
): Promise<{ authConfigId?: string; error?: string }> {
  const listRes = await composioFetch(
    `/auth_configs?toolkit_slug=${encodeURIComponent(toolkitSlug)}`,
    apiKey,
    { method: 'GET' }
  );

  if (listRes.status === 401 || listRes.status === 403) {
    return {
      error: extractComposioErrorMessage(listRes.data, 'Invalid or unauthorized Composio API key.'),
    };
  }

  if (listRes.ok) {
    const items: any[] = Array.isArray(listRes.data)
      ? listRes.data
      : listRes.data?.items || [];
    const enabled = items.filter((cfg) => cfg && cfg.status !== 'DISABLED' && cfg.enabled !== false);
    const managed =
      enabled.find((cfg) => cfg.is_composio_managed === true) || enabled[0] || items[0];
    if (managed?.id) {
      return { authConfigId: String(managed.id) };
    }
  }

  // No auth config exists for this toolkit yet — create a Composio-managed auth config automatically
  const createRes = await composioFetch('/auth_configs', apiKey, {
    method: 'POST',
    body: JSON.stringify({
      toolkit: { slug: toolkitSlug },
      auth_config: {
        type: 'use_composio_managed_auth',
        name: `${toolkitSlug}_managed`,
      },
    }),
  });

  if (!createRes.ok) {
    return {
      error: extractComposioErrorMessage(
        createRes.data,
        `Could not initialize ${toolkitSlug} auth config in Composio (${createRes.status}).`
      ),
    };
  }

  const createdId =
    createRes.data?.auth_config?.id ||
    createRes.data?.id ||
    createRes.data?.data?.id;

  if (!createdId) {
    return { error: `Composio did not return an auth config ID for ${toolkitSlug}.` };
  }

  return { authConfigId: String(createdId) };
}

/**
 * Initiates a 1-click hosted OAuth / Connect Link session in Composio v3.
 */
export async function initiateAppConnection(params: {
  appName: string;
  redirectUrl?: string;
  overrideKey?: string;
  userId?: string;
}): Promise<{ redirectUrl?: string; connectionId?: string; error?: string }> {
  const key = getComposioApiKey(params.overrideKey);
  if (!key) {
    return { error: 'Composio API key is not configured. Add it in Settings or environment.' };
  }

  const toolkitSlug = normalizeToolkitSlug(params.appName);
  if (!toolkitSlug) {
    return { error: 'A valid app name is required.' };
  }

  try {
    const { authConfigId, error: cfgErr } = await resolveOrCreateAuthConfigId(toolkitSlug, key);
    if (!authConfigId || cfgErr) {
      return { error: cfgErr || `No auth configuration available for ${toolkitSlug}.` };
    }

    const linkBody: Record<string, unknown> = {
      auth_config_id: authConfigId,
      user_id: (params.userId || 'default').trim() || 'default',
    };
    if (params.redirectUrl && params.redirectUrl.trim()) {
      linkBody.callback_url = params.redirectUrl.trim();
    }

    const linkRes = await composioFetch('/connected_accounts/link', key, {
      method: 'POST',
      body: JSON.stringify(linkBody),
    });

    if (!linkRes.ok) {
      return {
        error: extractComposioErrorMessage(
          linkRes.data,
          `Failed to start ${toolkitSlug} connection (${linkRes.status}).`
        ),
      };
    }

    const redirectUrl =
      linkRes.data?.redirect_url ||
      linkRes.data?.redirectUrl ||
      linkRes.data?.connectionResponse?.redirectUrl;
    const connectionId =
      linkRes.data?.connected_account_id ||
      linkRes.data?.connectedAccountId ||
      linkRes.data?.id;

    if (!redirectUrl) {
      return { error: 'Composio did not return an authorization link.' };
    }

    return {
      redirectUrl: String(redirectUrl),
      connectionId: connectionId ? String(connectionId) : undefined,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to initiate app connection in Composio.';
    return { error: redactSecrets(msg) };
  }
}

/**
 * Disconnects / deletes a linked service account in Composio v3.
 */
export async function disconnectConnectedAccount(params: {
  connectionId: string;
  overrideKey?: string;
}): Promise<{ success: boolean; message: string; error?: string }> {
  const key = getComposioApiKey(params.overrideKey);
  if (!key) {
    return {
      success: false,
      message: 'Composio API key is not configured.',
      error: 'Composio not configured.',
    };
  }

  const connectionId = params.connectionId.trim();
  if (!connectionId) {
    return { success: false, message: 'connectionId is required.', error: 'Missing connectionId' };
  }

  try {
    const res = await composioFetch(
      `/connected_accounts/${encodeURIComponent(connectionId)}`,
      key,
      { method: 'DELETE' }
    );

    if (!res.ok) {
      const msg = extractComposioErrorMessage(
        res.data,
        `Failed to disconnect account (${res.status}).`
      );
      return { success: false, message: msg, error: msg };
    }

    return {
      success: true,
      message:
        'Account disconnected successfully. Previously saved records, notes, and activity events remain securely in CLNCH.',
    };
  } catch (err: unknown) {
    const msg = redactSecrets(err instanceof Error ? err.message : 'Failed to disconnect account.');
    return { success: false, message: msg, error: msg };
  }
}

function inferToolkitFromAction(actionName: string): string {
  const prefix = actionName.split('_')[0] || '';
  return prefix.toLowerCase();
}

/**
 * Executes a Composio v3 tool / action directly via REST.
 */
export async function executeComposioAction(params: {
  actionName: string;
  parameters: Record<string, unknown>;
  overrideKey?: string;
  userId?: string;
  connectedAccountId?: string;
}): Promise<{ success: boolean; data?: unknown; error?: string }> {
  const key = getComposioApiKey(params.overrideKey);
  if (!key) {
    return { success: false, error: 'Composio API key is not configured.' };
  }

  const actionSlug = params.actionName.trim();
  if (!actionSlug) {
    return { success: false, error: 'actionName is required.' };
  }

  try {
    let connectedAccountId = params.connectedAccountId?.trim();
    if (!connectedAccountId) {
      const toolkit = inferToolkitFromAction(actionSlug);
      const status = await getComposioStatus(key, params.userId);
      if (status.configured) {
        const match = status.connectedAccounts.find(
          (acc) =>
            acc.status === 'ACTIVE' &&
            (!toolkit || acc.appName === toolkit || acc.appName.includes(toolkit))
        );
        connectedAccountId = match?.id;
      }
    }

    const body: Record<string, unknown> = {
      arguments: params.parameters || {},
    };
    if (connectedAccountId) {
      body.connected_account_id = connectedAccountId;
    }
    if (params.userId) {
      body.user_id = params.userId;
    }

    const res = await composioFetch(
      `/tools/execute/${encodeURIComponent(actionSlug)}`,
      key,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );

    if (!res.ok) {
      return {
        success: false,
        error: extractComposioErrorMessage(
          res.data,
          `Composio tool execution failed (${res.status}).`
        ),
      };
    }

    return { success: true, data: res.data };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed executing Composio action.';
    return { success: false, error: redactSecrets(msg) };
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
