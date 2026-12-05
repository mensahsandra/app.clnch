'use strict';

const SERVERLESS_FLUSH_TIMEOUT_MS = 1500;

let serverModule = null;
let loadError = null;

try {
  serverModule = require('./_server.cjs');
} catch (err) {
  loadError = err;
  const message = err instanceof Error ? err.message : String(err);
  console.error('[CLNCH Vercel API] Failed to load server bundle:', message);
}

module.exports = async function handler(req, res) {
  if (loadError || !serverModule || !serverModule.app) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: 'API runtime failed to initialize.',
        })
      );
    }
    return;
  }

  const app = serverModule.app;
  const posthogTelemetry = serverModule.posthogTelemetry;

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
      app(req, res);
    } catch (err) {
      console.error('[CLNCH Vercel API] Unhandled request dispatch error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Internal server error' }));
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
};
