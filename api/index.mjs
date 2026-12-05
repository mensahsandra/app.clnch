import serverModule from './_server.cjs';

const SERVERLESS_FLUSH_TIMEOUT_MS = 1500;

export default async function handler(req, res) {
  const app = serverModule && (serverModule.app || serverModule.default);
  const posthogTelemetry = serverModule && serverModule.posthogTelemetry;

  if (!app) {
    console.error('[CLNCH Vercel API] Missing Express app export from ./_server.cjs');
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'API runtime failed to initialize.' }));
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
}
