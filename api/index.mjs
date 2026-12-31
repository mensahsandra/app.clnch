const SERVERLESS_FLUSH_TIMEOUT_MS = 1500;

let cachedModulePromise = null;

function redactMessage(raw) {
  let msg = raw instanceof Error ? raw.message : String(raw || 'Unknown error');
  const sensitiveKeys = [
    'XAI_API_KEY',
    'GEMINI_API_KEY',
    'API_KEY',
    'GOOGLE_API_KEY',
    'FIRECRAWL_API_KEY',
    'TAVILY_API_KEY',
    'TINYFISH_API_KEY',
    'EXA_API_KEY',
    'COMPOSIO_API_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'POSTHOG_PROJECT_TOKEN',
  ];
  for (const name of sensitiveKeys) {
    const val = process.env[name]?.trim();
    if (val && val.length >= 6) {
      msg = msg.split(val).join(`[REDACTED:${name}]`);
    }
  }
  return msg.replace(/\b(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi, '$1[REDACTED_TOKEN]');
}

async function loadServerModule() {
  if (!cachedModulePromise) {
    cachedModulePromise = import('./_server.mjs').catch((err) => {
      cachedModulePromise = null;
      throw err;
    });
  }
  return cachedModulePromise;
}

export default async function handler(req, res) {
  let serverMod;
  try {
    serverMod = await loadServerModule();
  } catch (err) {
    const safeError = redactMessage(err);
    const errorCode = err && typeof err === 'object' && 'code' in err ? String(err.code) : 'INIT_ERROR';
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        component: 'clnch-vercel-api',
        stage: 'cold_start_import',
        errorCode,
        message: safeError,
        nodeVersion: process.version,
      })
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: 'API runtime failed to initialize.',
          code: 'RUNTIME_INIT_ERROR',
        })
      );
    }
    return;
  }

  const { app, posthogTelemetry } = serverMod || {};
  if (!app) {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        component: 'clnch-vercel-api',
        stage: 'app_export_check',
        message: 'Missing Express app export from ./_server.mjs',
      })
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: 'API runtime failed to initialize.',
          code: 'MISSING_APP_EXPORT',
        })
      );
    }
    return;
  }

  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    res.once('finish', finish);
    res.once('close', finish);

    try {
      app(req, res, (err) => {
        if (err) {
          console.error(
            JSON.stringify({
              ts: new Date().toISOString(),
              component: 'clnch-vercel-api',
              stage: 'express_delegate_error',
              message: redactMessage(err),
            })
          );
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Internal server error', code: 'INTERNAL_SERVER_ERROR' }));
          }
        }
        finish();
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          ts: new Date().toISOString(),
          component: 'clnch-vercel-api',
          stage: 'request_dispatch',
          message: redactMessage(err),
        })
      );
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Internal server error', code: 'REQUEST_DISPATCH_ERROR' }));
      }
      finish();
    }
  });

  if (posthogTelemetry && typeof posthogTelemetry.flush === 'function') {
    await Promise.race([
      posthogTelemetry.flush(),
      new Promise((resolve) => setTimeout(resolve, SERVERLESS_FLUSH_TIMEOUT_MS)),
    ]);
  }
}
