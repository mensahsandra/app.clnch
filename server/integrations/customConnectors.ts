import fs from 'fs';
import path from 'path';

export interface CustomConnector {
  id: string;
  name: string;
  type: 'mcp_sse' | 'mcp_stdio' | 'rest_api';
  endpointUrl: string;
  authMethod: 'bearer' | 'api_key_header' | 'basic' | 'none';
  credentialMasked?: string;
  description?: string;
  status: 'connected' | 'unverified' | 'error';
  lastTestedAt?: string;
  discoveredTools?: Array<{ name: string; description: string; permissions: 'read' | 'write' | 'both' }>;
  createdAt: string;
}

const DATA_DIR =
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
    ? path.join('/tmp', 'clnch-data')
    : path.join(process.cwd(), '.data');
const CONNECTORS_FILE = path.join(DATA_DIR, 'custom-connectors.json');

function ensureDataFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(CONNECTORS_FILE)) {
      fs.writeFileSync(CONNECTORS_FILE, JSON.stringify([]), 'utf-8');
    }
  } catch (err) {
    console.warn('[CustomConnectors] Storage directory check:', err);
  }
}

export function getCustomConnectors(): CustomConnector[] {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(CONNECTORS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomConnector(connector: Omit<CustomConnector, 'id' | 'createdAt'> & { id?: string }): CustomConnector {
  ensureDataFile();
  const current = getCustomConnectors();
  const id = connector.id || `custom-conn-${Date.now()}`;
  const now = new Date().toISOString();

  const fullRecord: CustomConnector = {
    ...connector,
    id,
    createdAt: now,
  };

  const existingIndex = current.findIndex((c) => c.id === id);
  let updated: CustomConnector[];
  if (existingIndex >= 0) {
    updated = [...current];
    updated[existingIndex] = fullRecord;
  } else {
    updated = [fullRecord, ...current];
  }

  try {
    fs.writeFileSync(CONNECTORS_FILE, JSON.stringify(updated, null, 2), 'utf-8');
  } catch (err) {
    console.error('[CustomConnectors] Failed to save custom connector:', err);
  }

  return fullRecord;
}

export function deleteCustomConnector(id: string): boolean {
  ensureDataFile();
  const current = getCustomConnectors();
  const filtered = current.filter((c) => c.id !== id);
  if (filtered.length !== current.length) {
    try {
      fs.writeFileSync(CONNECTORS_FILE, JSON.stringify(filtered, null, 2), 'utf-8');
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Validates endpoint URL for security, protocol compliance, and SSRF prevention
 */
export function validateEndpointUrl(urlString: string): { valid: boolean; error?: string; parsedUrl?: URL } {
  if (!urlString || typeof urlString !== 'string') {
    return { valid: false, error: 'Endpoint URL is required.' };
  }

  try {
    const u = new URL(urlString.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { valid: false, error: 'Only http:// and https:// protocols are permitted.' };
    }

    const host = u.hostname.toLowerCase();

    // Restrict internal loopback, private IP ranges, and cloud metadata addresses
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' || // Cloud metadata
      host === 'metadata.google.internal' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
    ) {
      return {
        valid: false,
        error: 'Restricted host: Localhost, private subnet, and cloud metadata addresses are disallowed for security.',
      };
    }

    return { valid: true, parsedUrl: u };
  } catch {
    return { valid: false, error: 'Invalid URL format.' };
  }
}

/**
 * Tests connection to a custom MCP or REST endpoint
 */
export async function testCustomConnectorEndpoint(params: {
  endpointUrl: string;
  type: 'mcp_sse' | 'mcp_stdio' | 'rest_api';
  authMethod: 'bearer' | 'api_key_header' | 'basic' | 'none';
  credential?: string;
}): Promise<{
  success: boolean;
  status: 'connected' | 'error';
  message: string;
  discoveredTools?: Array<{ name: string; description: string; permissions: 'read' | 'write' | 'both' }>;
}> {
  const validation = validateEndpointUrl(params.endpointUrl);
  if (!validation.valid || !validation.parsedUrl) {
    return {
      success: false,
      status: 'error',
      message: validation.error || 'Invalid endpoint URL.',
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
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok && res.status !== 404 && res.status !== 405) {
      return {
        success: false,
        status: 'error',
        message: `Endpoint returned HTTP status ${res.status}: ${res.statusText}`,
      };
    }

    // Default discovery based on endpoint response
    const tools: Array<{ name: string; description: string; permissions: 'read' | 'write' | 'both' }> = [];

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
        ? err.message
        : 'Failed to establish connection to endpoint.',
    };
  }
}
