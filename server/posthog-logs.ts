import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs';

const posthogKey = process.env.POSTHOG_KEY || process.env.POSTHOG_PROJECT_TOKEN;
const posthogHost = process.env.POSTHOG_HOST;

if (!posthogKey && process.env.NODE_ENV !== 'production') {
  console.warn('POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured');
}
if (!posthogHost && process.env.NODE_ENV !== 'production') {
  console.warn('POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_HOST is configured');
}

const posthogLogProvider = posthogKey && posthogHost
  ? new LoggerProvider({
      resource: resourceFromAttributes({
        'service.name': 'clnch-server',
        'deployment.environment': process.env.NODE_ENV || 'development',
      }),
      processors: [
        new BatchLogRecordProcessor(
          new OTLPLogExporter({
            url: `${posthogHost.replace(/\/$/, '')}/i/v1/logs`,
            headers: { Authorization: `Bearer ${posthogKey}` },
          })
        ),
      ],
    })
  : null;

const posthogLogger = posthogLogProvider?.getLogger('clnch.posthog') ?? null;

export function emitPostHogLog(
  severityText: 'INFO' | 'WARN' | 'ERROR',
  body: string,
  attributes: Record<string, string | number | boolean>
): void {
  posthogLogger?.emit({ severityText, body, attributes });
}

export async function shutdownPostHogLogs(): Promise<void> {
  if (!posthogLogProvider) return;

  try {
    await posthogLogProvider.shutdown();
  } catch (error) {
    console.warn('[PostHog Logs] Failed to flush log records during shutdown:', error);
  }
}
