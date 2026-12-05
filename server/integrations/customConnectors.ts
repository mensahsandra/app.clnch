import { randomUUID } from 'node:crypto';
import { getServerSupabaseClient } from '../agent/supabase-client.ts';
import {
  redactSecrets,
  validateTargetUrl,
  verifyPublicDnsResolution,
} from '../web/security.ts';

export type CustomConnectorType = 'mcp_sse' | 'mcp_stdio' | 'rest_api';
export type CustomConnectorAuthMethod = 'bearer' | 'api_key_header' | 'basic' | 'none';

export interface DiscoveredConnectorTool {
  name: string;
  description: string;
  permissions: 'read' | 'write' | 'both';
}

export interface CustomConnector {
  id: string;
  userId?: string;
  name: string;
  type: CustomConnectorType;
  endpointUrl: string;
  authMethod: CustomConnectorAuthMethod;
  credentialMasked?: string;
  description?: string;
  status: 'connected' | 'unverified' | 'error';
  lastTestedAt?: string;
  discoveredTools?: DiscoveredConnectorTool[];
  createdAt: string;
  updatedAt?: string;
}

export class CustomConnectorStoreError extends Error {
  public readonly code: 'SUPABASE_UNCONFIGURED' | 'MIGRATION_REQUIRED' | 'VALIDATION_ERROR' | 'PERSISTENCE_ERROR';
  public readonly statusCode: number;

  constructor(
    message: string,
    code: 'SUPABASE_UNCONFIGURED' | 'MIGRATION_REQUIRED' | 'VALIDATION_ERROR' | 'PERSISTENCE_ERROR',
    statusCode = 500
  ) {
    super(message);
    this.name = 'CustomConnectorStoreError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface CustomConnectorRow {
  id: string;
  user_id: string;
  name: string;
  type: CustomConnectorType;
  endpoint_url: string;
  auth_method: CustomConnectorAuthMethod;
  credential_masked: string | null;
  description: string | null;
  status: 'connected' | 'unverified' | 'error';
  last_tested_at: string | null;
  discovered_tools: DiscoveredConnectorTool[] | null;
  created_at: string;
  updated_at: string | null;
}

const VALID_TYPES = new Set<CustomConnectorType>(['mcp_sse', 'mcp_stdio', 'rest_api']);
const VALID_AUTH_METHODS = new Set<CustomConnectorAuthMethod>([
  'bearer',
  'api_key_header',
  'basic',
  'none',
]);

function mapRowToConnector(row: CustomConnectorRow): CustomConnector {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    endpointUrl: row.endpoint_url,
    authMethod: row.auth_method,
    credentialMasked: row.credential_masked || undefined,
    description: row.description || undefined,
    status: row.status,
    lastTestedAt: row.last_tested_at || undefined,
    discoveredTools: Array.isArray(row.discovered_tools) ? row.discovered_tools : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at || undefined,
  };
}

function requireConfiguredSupabase() {
  const supabase = getServerSupabaseClient();
  if (!supabase) {
    throw new CustomConnectorStoreError(
      'Custom connector persistence requires Supabase server configuration.',
      'SUPABASE_UNCONFIGURED',
      503
    );
  }
  return supabase;
}

function handleSupabaseConnectorError(err: { code?: string; message?: string }, action: string): never {
  const rawCode = err?.code || '';
  const rawMsg = redactSecrets(err?.message || 'Database error');
  if (rawCode === '42P01' || rawCode === 'PGRST205' || /custom_connectors/i.test(rawMsg) && /does not exist|schema cache/i.test(rawMsg)) {
    throw new CustomConnectorStoreError(
      'Custom connectors table is not provisioned yet. Apply Supabase migration 20261205000000_011_custom_connectors.sql.',
      'MIGRATION_REQUIRED',
      503
    );
  }
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      component: 'clnch-custom-connectors',
      action,
      dbCode: rawCode || undefined,
      message: rawMsg,
    })
  );
  throw new CustomConnectorStoreError(
    `Failed to ${action} custom connector record.`,
    'PERSISTENCE_ERROR',
    500
  );
}

export async function getCustomConnectors(userId: string): Promise<CustomConnector[]> {
  if (!userId) {
    throw new CustomConnectorStoreError('Authenticated user ID is required.', 'VALIDATION_ERROR', 401);
  }
  const supabase = requireConfiguredSupabase();
  const { data, error } = await supabase
    .from('custom_connectors')
    .select(
      'id, user_id, name, type, endpoint_url, auth_method, credential_masked, description, status, last_tested_at, discovered_tools, created_at, updated_at'
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    handleSupabaseConnectorError(error, 'list');
  }

  return Array.isArray(data) ? (data as CustomConnectorRow[]).map(mapRowToConnector) : [];
}

export async function saveCustomConnector(
  userId: string,
  connector: Omit<CustomConnector, 'id' | 'createdAt' | 'userId'> & { id?: string }
): Promise<CustomConnector> {
  if (!userId) {
    throw new CustomConnectorStoreError('Authenticated user ID is required.', 'VALIDATION_ERROR', 401);
  }
  if (!VALID_TYPES.has(connector.type)) {
    throw new CustomConnectorStoreError('Invalid connector type.', 'VALIDATION_ERROR', 400);
  }
  if (!VALID_AUTH_METHODS.has(connector.authMethod)) {
    throw new CustomConnectorStoreError('Invalid authentication method.', 'VALIDATION_ERROR', 400);
  }

  const urlCheck = validateEndpointUrl(connector.endpointUrl);
  if (!urlCheck.valid || !urlCheck.parsedUrl) {
    throw new CustomConnectorStoreError(
      urlCheck.error || 'Invalid endpoint URL.',
      'VALIDATION_ERROR',
      400
    );
  }

  const supabase = requireConfiguredSupabase();
  const id = connector.id?.trim() || `custom-conn-${randomUUID()}`;
  const now = new Date().toISOString();

  // Enforce ownership if updating an existing connector ID
  if (connector.id?.trim()) {
    const { data: existing, error: lookupError } = await supabase
      .from('custom_connectors')
      .select('id, user_id, created_at')
      .eq('id', id)
      .maybeSingle();

    if (lookupError) {
      handleSupabaseConnectorError(lookupError, 'verify ownership for');
    }
    if (existing && existing.user_id !== userId) {
      throw new CustomConnectorStoreError(
        'Forbidden: Connector belongs to another user.',
        'VALIDATION_ERROR',
        403
      );
    }
  }

  const sanitizedTools: DiscoveredConnectorTool[] = Array.isArray(connector.discoveredTools)
    ? connector.discoveredTools
        .filter(
          (t) =>
            t &&
            typeof t.name === 'string' &&
            typeof t.description === 'string' &&
            (t.permissions === 'read' || t.permissions === 'write' || t.permissions === 'both')
        )
        .slice(0, 50)
    : [];

  const { data, error } = await supabase
    .from('custom_connectors')
    .upsert(
      {
        id,
        user_id: userId,
        name: connector.name.trim().slice(0, 140),
        type: connector.type,
        endpoint_url: urlCheck.parsedUrl.href,
        auth_method: connector.authMethod,
        credential_masked: connector.credentialMasked || null,
        description: connector.description ? connector.description.trim().slice(0, 600) : null,
        status: connector.status || 'connected',
        last_tested_at: connector.lastTestedAt || now,
        discovered_tools: sanitizedTools,
        updated_at: now,
      },
      { onConflict: 'id' }
    )
    .select(
      'id, user_id, name, type, endpoint_url, auth_method, credential_masked, description, status, last_tested_at, discovered_tools, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    handleSupabaseConnectorError(error || { message: 'Empty response from database' }, 'save');
  }

  return mapRowToConnector(data as CustomConnectorRow);
}

export async function deleteCustomConnector(userId: string, id: string): Promise<boolean> {
  if (!userId) {
    throw new CustomConnectorStoreError('Authenticated user ID is required.', 'VALIDATION_ERROR', 401);
  }
  if (!id || typeof id !== 'string' || !id.trim()) {
    return false;
  }

  const supabase = requireConfiguredSupabase();
  const { data, error } = await supabase
    .from('custom_connectors')
    .delete()
    .eq('id', id.trim())
    .eq('user_id', userId)
    .select('id');

  if (error) {
    handleSupabaseConnectorError(error, 'delete');
  }

  return Array.isArray(data) && data.length > 0;
}

/**
 * Validates endpoint URL for security, protocol compliance, and SSRF prevention
 */
export function validateEndpointUrl(urlString: string): { valid: boolean; error?: string; parsedUrl?: URL } {
  const result = validateTargetUrl(urlString);
  if (!result.valid || !result.parsedUrl) {
    return {
      valid: false,
      error: result.error || 'Invalid URL format.',
    };
  }
  return {
    valid: true,
    parsedUrl: result.parsedUrl,
  };
}

/**
 * Tests connection to a custom MCP or REST endpoint with SSRF + DNS rebinding protection
 */
export async function testCustomConnectorEndpoint(params: {
  endpointUrl: string;
  type: CustomConnectorType;
  authMethod: CustomConnectorAuthMethod;
  credential?: string;
}): Promise<{
  success: boolean;
  status: 'connected' | 'error';
  message: string;
  discoveredTools?: DiscoveredConnectorTool[];
}> {
  const validation = validateEndpointUrl(params.endpointUrl);
  if (!validation.valid || !validation.parsedUrl) {
    return {
      success: false,
      status: 'error',
      message: validation.error || 'Invalid endpoint URL.',
    };
  }

  const dnsCheck = await verifyPublicDnsResolution(validation.parsedUrl.hostname, {
    failClosedOnDnsError: true,
  });
  if (!dnsCheck.safe) {
    return {
      success: false,
      status: 'error',
      message: dnsCheck.error || 'Restricted or unresolvable endpoint host.',
    };
  }

  const headers: Record<string, string> = {
    'User-Agent': 'CLNCH-Integration-Hub/1.0',
    Accept: params.type.startsWith('mcp') ? 'text/event-stream, application/json' : 'application/json',
  };

  if (params.authMethod === 'bearer' && params.credential) {
    headers['Authorization'] = `Bearer ${params.credential.trim()}`;
  } else if (params.authMethod === 'api_key_header' && params.credential) {
    headers['X-API-Key'] = params.credential.trim();
  } else if (params.authMethod === 'basic' && params.credential) {
    headers['Authorization'] = `Basic ${Buffer.from(params.credential.trim()).toString('base64')}`;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(validation.parsedUrl.href, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.status >= 300 && res.status < 400) {
      return {
        success: false,
        status: 'error',
        message: `Endpoint attempted an external redirect (HTTP ${res.status}), which is blocked for connector security. Provide the final destination URL.`,
      };
    }

    if (!res.ok && res.status !== 404 && res.status !== 405) {
      return {
        success: false,
        status: 'error',
        message: `Endpoint returned HTTP status ${res.status}: ${res.statusText}`,
      };
    }

    const tools: DiscoveredConnectorTool[] = [];

    if (params.type.startsWith('mcp')) {
      tools.push({
        name: 'mcp_inspect_context',
        description: 'Read and retrieve structured domain context from this MCP server.',
        permissions: 'read',
      });
      tools.push({
        name: 'mcp_prepare_action',
        description: 'Prepare an external state update through this MCP server (subject to human approval).',
        permissions: 'write',
      });
    } else {
      tools.push({
        name: 'rest_query_endpoint',
        description: 'Query external data and status updates via verified REST endpoint.',
        permissions: 'read',
      });
    }

    return {
      success: true,
      status: 'connected',
      message: `Connection verified. Successfully reached ${validation.parsedUrl.hostname} (HTTP ${res.status}).`,
      discoveredTools: tools,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      success: false,
      status: 'error',
      message: isAbort
        ? 'Connection timed out after 6 seconds.'
        : err instanceof Error
        ? redactSecrets(err.message)
        : 'Failed to establish connection to endpoint.',
    };
  }
}
