import { getValidAccessToken } from './supabase';

export interface ConnectedAccount {
  id: string;
  appName: string;
  identifier?: string;
  status: 'connected' | 'connecting' | 'needs_attention' | 'unavailable' | 'not_connected';
  createdAt?: string;
  lastSyncAt?: string;
}

export interface ComposioStatusResponse {
  configured: boolean;
  status: 'connected' | 'unconfigured' | 'error';
  message: string;
  connectedAccounts: ConnectedAccount[];
}

export interface ServicePermissionSpec {
  id: string;
  name: string;
  category: string;
  icon: string;
  subtitle: string;
  description: string;
  whatCanAccess: string;
  whyAccessUseful: string;
  readPermissions: string[];
  writePermissions: string[];
  howToRevoke: string;
  status: 'supported' | 'preview' | 'planned';
}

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

const LOCAL_STORAGE_COMPOSIO_KEY = 'clnch_composio_api_key';

export const INTEGRATION_SPECS: Record<string, ServicePermissionSpec> = {
  gmail: {
    id: 'gmail',
    name: 'Gmail',
    category: 'Communication',
    icon: 'mail',
    subtitle: 'Search and read Gmail, manage labels and drafts, fetch attachments and contacts, then reply, forward, or send email with approval.',
    description: 'Search selected emails for application updates, decisions, and interview invitations; prepare inquiry drafts.',
    whatCanAccess: 'Search queries across subject lines and message snippets for tracked opportunities, admissions receipts, interview invitations, and status notices.',
    whyAccessUseful: 'Extracts critical admissions and hiring decision dates directly into your pipeline timeline without manual copy-pasting.',
    readPermissions: ['Search email threads and snippets', 'Read headers (From, Subject, Date)', 'Detect interview invitations & updates'],
    writePermissions: ['Create and save draft replies (subject to human approval before sending)'],
    howToRevoke: 'Revoke anytime from Settings → Connectors or via Google Account Security settings (Manage Third-Party Access).',
    status: 'supported',
  },
  googlecalendar: {
    id: 'googlecalendar',
    name: 'Google Calendar',
    category: 'Calendar & Scheduling',
    icon: 'calendar',
    subtitle: 'Check availability and conflicts, prepare deadline events, and coordinate interview slots with approval.',
    description: 'Check availability and conflicts; prepare deadline events.',
    whatCanAccess: 'Inspect free/busy schedule slots and existing calendar events around target deadlines and interview proposals.',
    whyAccessUseful: 'Prevents schedule collisions when setting interview follow-ups and keeps critical application deadlines synchronized.',
    readPermissions: ['View primary calendar events', 'Inspect free/busy availability intervals'],
    writePermissions: ['Schedule deadline reminder events (subject to human approval)', 'Create interview calendar holds (subject to human approval)'],
    howToRevoke: 'Disconnect from Settings → Connectors or remove CLNCH from your Google Account permissions.',
    status: 'supported',
  },
  github: {
    id: 'github',
    name: 'GitHub',
    category: 'Developer Tools',
    icon: 'github',
    subtitle: 'Search repositories, inspect issues, PRs, commits, releases, and Actions, then create or update repo work with approval.',
    description: 'Retrieve relevant repository, issue, and pull request context; prepare issues.',
    whatCanAccess: 'Public and authorized repository metadata, issue threads, pull requests, and commit summaries.',
    whyAccessUseful: 'Brings technical codebase context and open-source contributions directly into role evaluation and technical work streams.',
    readPermissions: ['Read repository structure', 'Inspect issues and pull requests', 'View commit and release history'],
    writePermissions: ['Prepare new issues or task comments (subject to human approval)'],
    howToRevoke: 'Disconnect from Settings → Connectors or revoke authorization in GitHub Settings → Applications → Authorized OAuth Apps.',
    status: 'supported',
  },
  notion: {
    id: 'notion',
    name: 'Notion',
    category: 'Productivity',
    icon: 'file-text',
    subtitle: 'Search Notion pages and databases, read content, then create, update, comment on, organize, or attach uploaded files to pages with approval.',
    description: 'Retrieve selected research notes and application records.',
    whatCanAccess: 'Pages and database items specifically shared with the CLNCH integration by your Notion workspace.',
    whyAccessUseful: 'Connects research briefs, personal portfolios, and structured evaluation rubrics into CLNCH inquiry sessions.',
    readPermissions: ['Query shared database records', 'Read authorized page blocks and notes'],
    writePermissions: ['Create database entries or append notes (subject to human approval)'],
    howToRevoke: 'Disconnect from Settings → Connectors or manage connections in Notion Settings & Members → Connections.',
    status: 'supported',
  },
  linear: {
    id: 'linear',
    name: 'Linear',
    category: 'Project Management',
    icon: 'check-square',
    subtitle: 'Search Linear issues, teams, projects, cycles, labels, and users, then create or update issues, comments, projects, and milestones with approval.',
    description: 'Retrieve relevant tasks and prepare tracking tickets.',
    whatCanAccess: 'Issues, projects, and cycles in authorized Linear teams.',
    whyAccessUseful: 'Syncs application and grant milestone next actions directly into your professional task tracking cycles.',
    readPermissions: ['Inspect team issues and cycle deadlines', 'View project milestones'],
    writePermissions: ['Prepare action items and sub-issues (subject to human approval)'],
    howToRevoke: 'Disconnect from Settings → Connectors or remove Linear API token access.',
    status: 'supported',
  },
  slack: {
    id: 'slack',
    name: 'Slack',
    category: 'Team & Community',
    icon: 'message-circle',
    subtitle: 'Retrieve information from authorised channels and prepare updates with approval.',
    description: 'Retrieve information from authorised channels and prepare updates.',
    whatCanAccess: 'Public and explicitly authorized private channels where the integration has been invited.',
    whyAccessUseful: 'Monitors community fellowship channels, announcements, and job board feeds in real time.',
    readPermissions: ['Read announcements in authorized channels', 'Search shared channel messages'],
    writePermissions: ['Draft updates or milestone announcements (subject to human approval)'],
    howToRevoke: 'Disconnect from Settings → Connectors or revoke bot integration in Slack App Directory.',
    status: 'supported',
  },
  googledocs: {
    id: 'googledocs',
    name: 'Google Docs',
    category: 'Productivity',
    icon: 'file-text',
    subtitle: 'Search Docs, create documents, read or export content, and prepare application drafts with approval.',
    description: 'Search Docs, read or export essays, and prepare application drafts with approval.',
    whatCanAccess: 'Google Docs files authorized through your Google account.',
    whyAccessUseful: 'Pulls existing statements, CVs, and research drafts straight into opportunity prep.',
    readPermissions: ['Search and read authorized Google Docs'],
    writePermissions: ['Create or update document drafts (subject to human approval)'],
    howToRevoke: 'Disconnect from Settings → Connectors or remove CLNCH from Google Account permissions.',
    status: 'supported',
  },
  linkedin: {
    id: 'linkedin',
    name: 'LinkedIn',
    category: 'Professional Network',
    icon: 'linkedin',
    subtitle: 'Inspect profile and company context, and prepare posts or outreach drafts with approval.',
    description: 'Reference your public profile and company context when preparing applications.',
    whatCanAccess: 'Authorized LinkedIn profile details and share actions.',
    whyAccessUseful: 'Keeps role history and networking follow-ups aligned with tracked opportunities.',
    readPermissions: ['Read authorized profile information'],
    writePermissions: ['Prepare posts or messages (subject to human approval)'],
    howToRevoke: 'Disconnect from Settings → Connectors or LinkedIn Permitted Services.',
    status: 'supported',
  },
};

export function getLocalComposioKey(): string {
  try {
    return localStorage.getItem(LOCAL_STORAGE_COMPOSIO_KEY) || '';
  } catch {
    return '';
  }
}

export function setLocalComposioKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(LOCAL_STORAGE_COMPOSIO_KEY, key.trim());
    } else {
      localStorage.removeItem(LOCAL_STORAGE_COMPOSIO_KEY);
    }
  } catch (err) {
    console.error('Failed to save Composio key locally:', err);
  }
}

async function getRequestHeaders(
  includeComposioKey = true,
  forceRefreshAuth = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await getValidAccessToken(forceRefreshAuth);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (includeComposioKey) {
    const key = getLocalComposioKey();
    if (key) {
      headers['x-composio-key'] = key;
    }
  }
  return headers;
}

async function fetchWithAuthRetry(
  url: string,
  init: RequestInit,
  includeComposioKey = false
): Promise<Response> {
  const headers = await getRequestHeaders(includeComposioKey, false);
  let res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    const refreshedHeaders = await getRequestHeaders(includeComposioKey, true);
    if (refreshedHeaders['Authorization']) {
      res = await fetch(url, { ...init, headers: refreshedHeaders });
    }
  }
  return res;
}

export async function checkComposioStatus(): Promise<ComposioStatusResponse> {
  try {
    const headers = await getRequestHeaders(true);
    const res = await fetch('/api/composio/status', {
      headers,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    return {
      configured: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'Unable to connect to Composio service',
      connectedAccounts: [],
    };
  }
}

export async function syncComposioKeyToServer(key: string): Promise<boolean> {
  setLocalComposioKey(key);
  try {
    const headers = await getRequestHeaders(false);
    const res = await fetch('/api/composio/key', {
      method: 'POST',
      headers,
      body: JSON.stringify({ apiKey: key }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function connectComposioApp(appName: string): Promise<{ redirectUrl?: string; error?: string }> {
  try {
    const headers = await getRequestHeaders(true);
    const res = await fetch('/api/composio/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        appName,
        redirectUrl: window.location.origin + '/settings?tab=connectors',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { error: data.error || 'Failed to initiate app connection' };
    }
    return { redirectUrl: data.redirectUrl };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function disconnectComposioApp(connectionId: string): Promise<{ success: boolean; message: string; error?: string }> {
  try {
    const headers = await getRequestHeaders(true);
    const res = await fetch('/api/composio/disconnect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ connectionId }),
    });
    const data = await res.json();
    return data;
  } catch (err) {
    return {
      success: false,
      message: 'Failed to communicate with disconnect endpoint.',
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

// Custom Connectors
export async function getCustomConnectors(): Promise<CustomConnector[]> {
  try {
    const res = await fetchWithAuthRetry('/api/connectors/custom', { method: 'GET' }, false);
    if (!res.ok) return [];
    const data = await res.json();
    return data.connectors || [];
  } catch {
    return [];
  }
}

export async function testCustomConnector(params: {
  endpointUrl: string;
  type: CustomConnector['type'];
  authMethod: CustomConnector['authMethod'];
  credential?: string;
}): Promise<{
  success: boolean;
  status: 'connected' | 'error';
  message: string;
  discoveredTools?: Array<{ name: string; description: string; permissions: 'read' | 'write' | 'both' }>;
}> {
  try {
    const res = await fetchWithAuthRetry(
      '/api/connectors/custom/test',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      false
    );
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      return {
        success: false,
        status: 'error',
        message: data.error || 'Your session expired. Please sign out and sign back in to test custom connectors.',
      };
    }
    if (!res.ok && !data.message) {
      return {
        success: false,
        status: 'error',
        message: data.error || `Test failed with HTTP ${res.status}.`,
      };
    }
    return {
      success: Boolean(data.success),
      status: data.status === 'connected' ? 'connected' : 'error',
      message: data.message || data.error || 'Unable to verify connector endpoint.',
      discoveredTools: data.discoveredTools,
    };
  } catch (err) {
    return {
      success: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'Failed to reach test endpoint.',
    };
  }
}

export async function saveCustomConnector(params: {
  name: string;
  type: CustomConnector['type'];
  endpointUrl: string;
  authMethod: CustomConnector['authMethod'];
  credential?: string;
  description?: string;
}): Promise<{ success: boolean; connector?: CustomConnector; error?: string }> {
  try {
    const res = await fetchWithAuthRetry(
      '/api/connectors/custom',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      false
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data.error || 'Failed to save connector.' };
    }
    return data;
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Network error.' };
  }
}

export async function deleteCustomConnector(id: string): Promise<boolean> {
  try {
    const res = await fetchWithAuthRetry(
      `/api/connectors/custom/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      false
    );
    if (!res.ok) return false;
    const data = await res.json();
    return !!data.success;
  } catch {
    return false;
  }
}
