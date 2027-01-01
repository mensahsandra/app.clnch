export interface GatewayConfig {
  enabled: boolean;
  accountId: string;
  gatewayId: string;
  token: string;
  collectLog: boolean;
  collectPayload: boolean;
}

function truthy(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

export function getGatewayConfig(): GatewayConfig {
  const accountId = (process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const gatewayId = (process.env.CF_AI_GATEWAY_ID || '').trim();
  const token = (process.env.CF_AIG_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const enabled = truthy(process.env.CF_AI_GATEWAY_ENABLED, false);
  return {
    enabled: enabled && Boolean(accountId && gatewayId),
    accountId,
    gatewayId,
    token,
    collectLog: truthy(process.env.CF_AI_GATEWAY_COLLECT_LOG, false),
    collectPayload: truthy(process.env.CF_AI_GATEWAY_COLLECT_PAYLOAD, false),
  };
}

export function isGatewayEnabled(): boolean {
  return getGatewayConfig().enabled;
}

export function gatewayPrivacyHeaders(): Record<string, string> {
  const config = getGatewayConfig();
  const headers: Record<string, string> = {
    'cf-aig-collect-log': config.collectLog ? 'true' : 'false',
    'cf-aig-collect-log-payload': config.collectPayload ? 'true' : 'false',
  };
  if (config.token) {
    headers['cf-aig-authorization'] = `Bearer ${config.token}`;
  }
  return headers;
}

export function gatewayProviderBase(providerPath: string): string | null {
  const config = getGatewayConfig();
  if (!config.enabled) return null;
  return `https://gateway.ai.cloudflare.com/v1/${config.accountId}/${config.gatewayId}/${providerPath}`;
}

export function xaiChatCompletionsUrl(): string {
  const gateway = gatewayProviderBase('grok');
  if (gateway) return `${gateway}/v1/chat/completions`;
  return 'https://api.x.ai/v1/chat/completions';
}

export function workersAiChatCompletionsUrl(): string {
  const gateway = gatewayProviderBase('workers-ai');
  if (gateway) return `${gateway}/v1/chat/completions`;
  const accountId = (process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
}

export function geminiCompatChatCompletionsUrl(): string | null {
  const gateway = gatewayProviderBase('compat');
  if (!gateway) return null;
  return `${gateway}/chat/completions`;
}

export function cloudflareCompatChatCompletionsUrl(): string | null {
  return geminiCompatChatCompletionsUrl();
}
