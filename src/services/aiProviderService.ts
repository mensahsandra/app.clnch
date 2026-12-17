import { getValidAccessToken } from './supabase';

export type AiProviderId = 'gemini' | 'openai' | 'anthropic' | 'openrouter';

export interface AiProviderSpec {
  id: AiProviderId;
  name: string;
  tagline: string;
  placeholder: string;
  models: Array<{ id: string; label: string }>;
  isBuiltInDefault?: boolean;
}

export interface SavedAiProviderConfig {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  verifiedAt?: string;
}

export interface AiProviderPreferences {
  activeProvider: AiProviderId;
  configs: Partial<Record<AiProviderId, SavedAiProviderConfig>>;
}

export const AI_PROVIDER_SPECS: AiProviderSpec[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    tagline: 'Default CLNCH model for opportunity extraction, coaching, and prep.',
    placeholder: 'AIza...',
    isBuiltInDefault: true,
    models: [
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Default)' },
      { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    tagline: 'Use your own OpenAI key with GPT-4o or reasoning models.',
    placeholder: 'sk-proj-...',
    models: [
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'o3-mini', label: 'o3-mini' },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    tagline: 'Use your own Anthropic key with Claude Sonnet or Haiku.',
    placeholder: 'sk-ant-...',
    models: [
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet' },
      { id: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet' },
      { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku' },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    tagline: 'Route across multiple frontier models with one OpenRouter key.',
    placeholder: 'sk-or-v1-...',
    models: [
      { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
      { id: 'openai/gpt-4o', label: 'GPT-4o' },
      { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B' },
    ],
  },
];

function getStorageKey(userId?: string): string {
  return userId ? `clnch_ai_providers_${userId}` : 'clnch_ai_providers_default';
}

export function loadAiProviderPreferences(userId?: string): AiProviderPreferences {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as AiProviderPreferences;
      return {
        activeProvider: parsed.activeProvider || 'gemini',
        configs: parsed.configs || {},
      };
    }
  } catch {
    /* ignore */
  }
  return { activeProvider: 'gemini', configs: {} };
}

export function saveAiProviderPreferences(
  prefs: AiProviderPreferences,
  userId?: string
): void {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export async function verifyAiProviderKey(
  provider: AiProviderId,
  apiKey: string
): Promise<{ valid: boolean; message: string }> {
  try {
    const token = await getValidAccessToken();
    if (!token) {
      return {
        valid: false,
        message: 'Please sign in to verify custom AI provider API keys.',
      };
    }
    const res = await fetch('/api/ai/providers/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ provider, apiKey }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      valid: Boolean(res.ok && data.valid),
      message: data.message || (res.ok ? 'API key verified.' : 'Could not verify API key.'),
    };
  } catch (err: unknown) {
    return {
      valid: false,
      message: err instanceof Error ? err.message : 'Unable to reach verification endpoint.',
    };
  }
}

export async function checkServerGeminiConfigured(): Promise<boolean> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.geminiConfigured);
  } catch {
    return false;
  }
}
