import type { IncomingMessage, ServerResponse } from 'node:http';
import { app, posthogTelemetry } from '../server.ts';

const SERVERLESS_FLUSH_TIMEOUT_MS = 1500;

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    res.once('finish', finish);
    res.once('close', finish);

    try {
      app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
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

  // Ensure queued PostHog events are flushed before Vercel suspends the function
  await Promise.race([
    posthogTelemetry.flush(),
    new Promise<void>((resolve) => setTimeout(resolve, SERVERLESS_FLUSH_TIMEOUT_MS)),
  ]);
}
