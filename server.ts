// Load environment variables from .env
import 'dotenv/config';

// Ensure quiet logging level for external SDKs
if (!process.env.COMPOSIO_LOGGING_LEVEL) {
  process.env.COMPOSIO_LOGGING_LEVEL = 'error';
}

import express, { type Request, type Response } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { scrapeUrl } from './server/web-intelligence.ts';
import {
  extractOpportunityFromContent,
  chatWithOpportunityCoach,
  assessOpportunityEligibility,
  prepareActionFromIntent,
  isGeminiAvailable,
} from './server/ai-service.ts';
import type { UserProfileContext, VoiceProfileContext } from './server/context-builder.ts';
import { createAiObservationContext } from './server/posthog-ai.ts';
import { emitPostHogLog, shutdownPostHogLogs } from './server/posthog-logs.ts';
import { ClnchAgent } from './server/agent/agent.ts';
import { ToolRegistry } from './server/agent/registry.ts';
import { registerAllClnchTools } from './server/agent/tools/index.ts';
import {
  getComposioStatus,
  initiateAppConnection,
  executeComposioAction,
  disconnectConnectedAccount,
  setRuntimeComposioKey,
  createComposioAgentTools,
} from './server/integrations/composio.ts';
import {
  getCustomConnectors,
  saveCustomConnector,
  deleteCustomConnector,
  testCustomConnectorEndpoint,
} from './server/integrations/customConnectors.ts';

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '10mb' }));

// Initialize CLNCH Agent Orchestrator with verified tool registry
const agentRegistry = new ToolRegistry();
registerAllClnchTools(agentRegistry);

// Register Composio & MCP tools into Agent ToolRegistry
const composioTools = createComposioAgentTools();
for (const tool of composioTools) {
  agentRegistry.register(tool);
}

const clnchAgent = new ClnchAgent({ registry: agentRegistry });

// Supabase setup for server-side profile enrichment
const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

async function resolveUserProfile(
  authHeader?: string
): Promise<{ userId?: string; userProfile?: UserProfileContext; voiceProfile?: VoiceProfileContext }> {
  if (!supabase || !authHeader || !authHeader.startsWith('Bearer ')) {
    return {};
  }

  const token = authHeader.replace('Bearer ', '').trim();
  if (!token || token === 'placeholder-anon-key') return {};

  try {
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData?.user?.id) return {};

    const userId = userData.user.id;

    // Fetch user profile
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('full_name, preferred_name, background, role_type, goals, opportunity_types')
      .eq('user_id', userId)
      .maybeSingle();

    // Fetch latest voice profile
    const { data: voice } = await supabase
      .from('voice_profiles')
      .select('tone_schema')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const userProfile: UserProfileContext | undefined = profile
      ? {
          fullName: profile.full_name || undefined,
          preferredName: profile.preferred_name || undefined,
          background: profile.background || undefined,
          roleType: profile.role_type || undefined,
          goals: profile.goals || undefined,
          opportunityTypes: profile.opportunity_types || undefined,
        }
      : undefined;

    const voiceProfile: VoiceProfileContext | undefined = voice?.tone_schema
      ? { toneSchema: voice.tone_schema }
      : undefined;

    return { userId, userProfile, voiceProfile };
  } catch (err) {
    console.warn('[CLNCH Server] Profile resolution error:', err);
    return {};
  }
}

// 1. Health check endpoint
app.get('/api/health', (req: Request, res: Response) => {
  res.json({
    status: 'ok',
    firecrawlConfigured: !!process.env.FIRECRAWL_API_KEY,
    geminiConfigured: isGeminiAvailable(),
    supabaseConfigured: !!supabase,
  });
});

// 2. Web understanding & extraction pipeline
// URL -> Firecrawl -> relevant content -> AI interpretation -> structured opportunity data
app.post('/api/extract', async (req: Request, res: Response): Promise<void> => {
  const { url, contextHints } = req.body || {};

  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'A valid URL string is required.' });
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url.trim());
  } catch {
    res.status(400).json({ error: 'Invalid URL format provided.' });
    return;
  }

  try {
    const { userId } = await resolveUserProfile(req.headers.authorization);
    console.log(`[CLNCH Pipeline] Step 1: Retrieving web content with Firecrawl for ${parsedUrl.href}...`);
    const scraped = await scrapeUrl(parsedUrl.href);

    console.log(`[CLNCH Pipeline] Step 2: Interpreting content with Gemini AI (${scraped.markdown.length} chars)...`);
    const structured = await extractOpportunityFromContent(
      parsedUrl.href,
      scraped.markdown,
      scraped.metadata,
      contextHints,
      createAiObservationContext(userId)
    );

    console.log(`[CLNCH Pipeline] Success: Extracted "${structured.title}" (${structured.category})`);
    emitPostHogLog('INFO', 'opportunity_extraction_completed', {
      route: '/api/extract',
      outcome: 'success',
      provider: 'firecrawl_gemini',
    });
    res.json(structured);
  } catch (err: unknown) {
    emitPostHogLog('ERROR', 'opportunity_extraction_completed', {
      route: '/api/extract',
      outcome: 'failed',
      provider: 'firecrawl_gemini',
    });
    console.error('[CLNCH Pipeline] Extraction failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// 3. AI Assistant chat endpoint with full shared context (opportunity + profile + assessment)
app.post('/api/chat', async (req: Request, res: Response): Promise<void> => {
  const { message, opportunity, conversationHistory, pageContent, assessment } = req.body || {};

  if (!message || typeof message !== 'string') {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  if (!opportunity || typeof opportunity !== 'object') {
    res.status(400).json({ error: 'Opportunity context is required.' });
    return;
  }

  try {
    const authHeader = req.headers.authorization;
    const { userId, userProfile, voiceProfile } = await resolveUserProfile(authHeader);

    const result = await chatWithOpportunityCoach(
      message,
      opportunity,
      Array.isArray(conversationHistory) ? conversationHistory : [],
      pageContent,
      userProfile,
      voiceProfile,
      assessment,
      undefined,
      createAiObservationContext(userId)
    );

    res.json(result);
  } catch (err: unknown) {
    console.error('[CLNCH Chat] Chat failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// 4. Eligibility and fit assessment endpoint
app.post('/api/assess', async (req: Request, res: Response): Promise<void> => {
  const { opportunity } = req.body || {};

  if (!opportunity || typeof opportunity !== 'object') {
    res.status(400).json({ error: 'Opportunity context is required for assessment.' });
    return;
  }

  try {
    const authHeader = req.headers.authorization;
    const { userId, userProfile } = await resolveUserProfile(authHeader);

    const result = await assessOpportunityEligibility(
      opportunity,
      userProfile,
      createAiObservationContext(userId)
    );
    res.json(result);
  } catch (err: unknown) {
    console.error('[CLNCH Assess] Assessment failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// 5. Action preparation endpoint: "CLNCH CAN PREPARE. THE HUMAN DECIDES."
app.post('/api/prepare-action', async (req: Request, res: Response): Promise<void> => {
  const { opportunity, actionType, userGoal, parameters } = req.body || {};

  if (!opportunity || typeof opportunity !== 'object') {
    res.status(400).json({ error: 'Opportunity context is required.' });
    return;
  }

  if (!actionType || typeof actionType !== 'string') {
    res.status(400).json({ error: 'actionType is required.' });
    return;
  }

  try {
    const authHeader = req.headers.authorization;
    const { userId, userProfile, voiceProfile } = await resolveUserProfile(authHeader);

    const result = await prepareActionFromIntent(
      opportunity,
      actionType as 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item',
      userGoal || `Prepare ${actionType}`,
      userProfile,
      voiceProfile,
      parameters,
      createAiObservationContext(userId)
    );

    res.json(result);
  } catch (err: unknown) {
    console.error('[CLNCH PrepareAction] Preparation failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// 6. Unified Core Intelligence Contract endpoint
// INPUT -> CONTEXT -> INTENT -> UNDERSTAND -> REASON -> RESULT -> HUMAN DECISION
app.post('/api/intelligence', async (req: Request, res: Response): Promise<void> => {
  const { input, context, intent } = req.body || {};

  if (!intent || !intent.kind) {
    res.status(400).json({ error: 'Valid intent with "kind" property is required.' });
    return;
  }

  try {
    const authHeader = req.headers.authorization;
    const { userId, userProfile, voiceProfile } = await resolveUserProfile(authHeader);

    const effectiveOpportunity = context?.opportunity || {};
    const observation = createAiObservationContext(userId);

    if (intent.kind === 'understand') {
      const urlToScrape = input?.content || context?.sourceUrl;
      if (!urlToScrape) {
        res.status(400).json({ error: 'URL input or context.sourceUrl is required for understand intent.' });
        return;
      }
      const scraped = await scrapeUrl(urlToScrape);
      const structured = await extractOpportunityFromContent(
        urlToScrape,
        scraped.markdown,
        scraped.metadata,
        context?.activeTask?.notes ? { description: context.activeTask.notes } : undefined,
        observation
      );
      res.json({
        intent,
        structuredData: structured,
        source: 'firecrawl+gemini',
      });
      return;
    }

    if (intent.kind === 'assess_fit') {
      const result = await assessOpportunityEligibility(effectiveOpportunity, userProfile, observation);
      res.json({
        intent,
        assessment: result.assessment,
        source: result.source,
      });
      return;
    }

    if (intent.kind === 'chat') {
      const message = intent.userGoal || input?.content || 'Explain this opportunity.';
      const result = await chatWithOpportunityCoach(
        message,
        effectiveOpportunity,
        Array.isArray(context?.conversationHistory) ? context.conversationHistory : [],
        context?.pageContent,
        userProfile,
        voiceProfile,
        context?.assessment,
        undefined,
        observation
      );
      res.json({
        intent,
        text: result.reply,
        source: result.source,
      });
      return;
    }

    if (intent.kind === 'prepare_action') {
      const actionType = intent.parameters?.actionType || 'status_change';
      const userGoal = intent.userGoal || `Prepare ${actionType}`;
      const result = await prepareActionFromIntent(
        effectiveOpportunity,
        actionType as 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item',
        userGoal,
        userProfile,
        voiceProfile,
        intent.parameters,
        observation
      );
      res.json({
        intent,
        preparedAction: result.preparedAction,
        source: result.source,
      });
      return;
    }

    res.status(400).json({ error: `Unsupported intent kind: ${intent.kind}` });
  } catch (err: unknown) {
    console.error('[CLNCH Intelligence Gateway] Request failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// 7. Intelligent Agent Inquiry endpoint (Phase 3B - Step 4)
// USER INPUT -> CLNCH UNDERSTANDS -> INSPECTS CONTEXT -> NATURAL RESPONSE -> CONTEXTUAL ACTIONS -> ARTIFACTS
app.post('/api/agent/inquiry', async (req: Request, res: Response): Promise<void> => {
  const { inquiry, sessionId, opportunityContext, conversationHistory, currentStage, parameters } = req.body || {};

  if (!inquiry || typeof inquiry !== 'string') {
    res.status(400).json({ error: 'A valid inquiry string is required.' });
    return;
  }

  try {
    const authHeader = req.headers.authorization;
    const { userProfile, voiceProfile } = await resolveUserProfile(authHeader);

    const result = await clnchAgent.execute({
      inquiry: inquiry.trim(),
      sessionId,
      opportunityContext,
      conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
      userProfile,
      voiceProfile,
      currentStage,
      parameters,
    });

    res.json(result);
  } catch (err: unknown) {
    console.error('[CLNCH Agent API] Inquiry execution failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// 8. Composio & MCP Integration endpoints
app.get('/api/composio/status', async (req: Request, res: Response): Promise<void> => {
  const customKey = req.headers['x-composio-key'] as string | undefined;
  const status = await getComposioStatus(customKey);
  res.json(status);
});

app.post('/api/composio/key', (req: Request, res: Response): void => {
  const { apiKey } = req.body || {};
  if (typeof apiKey === 'string') {
    setRuntimeComposioKey(apiKey);
    res.json({ success: true, message: 'Runtime Composio API key updated.' });
  } else {
    res.status(400).json({ error: 'Valid apiKey string required.' });
  }
});

app.get('/api/composio/apps', (_req: Request, res: Response): void => {
  res.json({
    apps: [
      { id: 'googlecalendar', name: 'Google Calendar', category: 'Calendar & Scheduling', icon: 'calendar', description: 'Find free slots, check conflicts, and sync deadline events.' },
      { id: 'gmail', name: 'Gmail', category: 'Communication', icon: 'mail', description: 'Search emails for status updates, decisions, and interview invites.' },
      { id: 'github', name: 'GitHub', category: 'Developer Tools', icon: 'github', description: 'Create issues, review pull requests, and track open-source projects.' },
      { id: 'notion', name: 'Notion', category: 'Productivity', icon: 'file-text', description: 'Sync research notes, pages, and structured application databases.' },
      { id: 'linear', name: 'Linear', category: 'Project Management', icon: 'check-square', description: 'File tracking tickets and sync priority application tasks.' },
      { id: 'slack', name: 'Slack', category: 'Team & Community', icon: 'message-circle', description: 'Send updates and monitor opportunity community channels.' },
    ],
  });
});

app.post('/api/composio/connect', async (req: Request, res: Response): Promise<void> => {
  const { appName, redirectUrl } = req.body || {};
  const customKey = req.headers['x-composio-key'] as string | undefined;

  if (!appName || typeof appName !== 'string') {
    res.status(400).json({ error: 'appName string is required.' });
    return;
  }

  const result = await initiateAppConnection({
    appName,
    redirectUrl,
    overrideKey: customKey,
  });

  if (result.error) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.json(result);
});

app.post('/api/composio/execute', async (req: Request, res: Response): Promise<void> => {
  const { actionName, parameters } = req.body || {};
  const customKey = req.headers['x-composio-key'] as string | undefined;

  if (!actionName || typeof actionName !== 'string') {
    res.status(400).json({ error: 'actionName is required.' });
    return;
  }

  const result = await executeComposioAction({
    actionName,
    parameters: parameters || {},
    overrideKey: customKey,
  });

  if (!result.success) {
    res.status(500).json({ error: result.error });
    return;
  }

  res.json(result);
});

app.post('/api/composio/disconnect', async (req: Request, res: Response): Promise<void> => {
  const { connectionId } = req.body || {};
  const customKey = req.headers['x-composio-key'] as string | undefined;

  if (!connectionId || typeof connectionId !== 'string') {
    res.status(400).json({ error: 'connectionId is required.' });
    return;
  }

  const result = await disconnectConnectedAccount({
    connectionId,
    overrideKey: customKey,
  });

  res.json(result);
});

// Custom Connector endpoints (MCP and REST)
app.get('/api/connectors/custom', (_req: Request, res: Response): void => {
  const connectors = getCustomConnectors();
  res.json({ connectors });
});

app.post('/api/connectors/custom/test', async (req: Request, res: Response): Promise<void> => {
  const { endpointUrl, type, authMethod, credential } = req.body || {};

  const testResult = await testCustomConnectorEndpoint({
    endpointUrl,
    type: type || 'mcp_sse',
    authMethod: authMethod || 'none',
    credential,
  });

  res.json(testResult);
});

app.post('/api/connectors/custom', (req: Request, res: Response): void => {
  const { name, type, endpointUrl, authMethod, credential, description } = req.body || {};

  if (!name || typeof name !== 'string' || !endpointUrl || typeof endpointUrl !== 'string') {
    res.status(400).json({ error: 'Connector name and endpointUrl are required.' });
    return;
  }

  const credentialMasked = credential
    ? `${credential.slice(0, 3)}••••${credential.slice(-2)}`
    : undefined;

  const saved = saveCustomConnector({
    name: name.trim(),
    type: type || 'mcp_sse',
    endpointUrl: endpointUrl.trim(),
    authMethod: authMethod || 'none',
    credentialMasked,
    description: description?.trim() || undefined,
    status: 'connected',
    lastTestedAt: new Date().toISOString(),
  });

  res.json({ success: true, connector: saved });
});

app.delete('/api/connectors/custom/:id', (req: Request, res: Response): void => {
  const { id } = req.params;
  const deleted = deleteCustomConnector(id);
  res.json({ success: deleted });
});

// Start Express server and mount Vite
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CLNCH full-stack server running on http://0.0.0.0:${PORT}`);
    emitPostHogLog('INFO', 'server_started', {
      port: PORT,
      runtime: 'express',
    });
  });
}

let isShuttingDown = false;

function flushPostHogLogsOnShutdown(): void {
  if (isShuttingDown) return;
  isShuttingDown = true;

  void Promise.race([
    shutdownPostHogLogs(),
    new Promise<void>((resolve) => setTimeout(resolve, 5000)),
  ]).finally(() => process.exit(0));
}

process.once('SIGINT', flushPostHogLogsOnShutdown);
process.once('SIGTERM', flushPostHogLogsOnShutdown);

start().catch((err) => {
  console.error('Failed to start CLNCH server:', err);
});
