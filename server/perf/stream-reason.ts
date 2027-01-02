import { getAiClient, isGeminiAvailable } from '../ai-service.ts';
import { getXaiApiKey, getXaiModel } from '../llm/xai.ts';
import { xaiChatCompletionsUrl, gatewayPrivacyHeaders, isGatewayEnabled } from '../llm/gateway.ts';

export interface StreamReasonResult {
  reply: string;
  source: string;
  streamed: boolean;
}

async function streamXai(prompt: string, onToken: (token: string) => void, timeoutMs: number): Promise<string | null> {
  const apiKey = getXaiApiKey();
  if (!apiKey) return null;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (isGatewayEnabled()) Object.assign(headers, gatewayPrivacyHeaders());

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(xaiChatCompletionsUrl(), {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: getXaiModel(),
        stream: true,
        temperature: 0.3,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!response.ok || !response.body) return null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let reply = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
          const token = parsed.choices?.[0]?.delta?.content || '';
          if (token) {
            reply += token;
            onToken(token);
          }
        } catch {
          // Ignore malformed stream chunks.
        }
      }
    }
    return reply.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function streamGemini(prompt: string, onToken: (token: string) => void, timeoutMs: number): Promise<string | null> {
  const ai = getAiClient();
  if (!ai || !isGeminiAvailable()) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  const run = (async () => {
    const stream = await ai.models.generateContentStream({
      model: 'gemini-3.8-flash',
      contents: prompt,
    });
    let reply = '';
    for await (const chunk of stream) {
      const token = chunk.text || '';
      if (!token) continue;
      reply += token;
      onToken(token);
    }
    return reply.trim() || null;
  })();
  return Promise.race([run, timeout]);
}

export async function streamFinalReasoning(
  prompt: string,
  onToken?: (token: string) => void,
): Promise<StreamReasonResult | null> {
  const timeoutMs = Number(process.env.LLM_FINAL_TIMEOUT_MS || 20_000);
  const emit = onToken || (() => undefined);

  const grok = await streamXai(prompt, emit, timeoutMs);
  if (grok) return { reply: grok, source: 'xai', streamed: Boolean(onToken) };

  const gemini = await streamGemini(prompt, emit, timeoutMs);
  if (gemini) return { reply: gemini, source: 'gemini', streamed: Boolean(onToken) };

  return null;
}

export function chunkText(text: string, onToken: (token: string) => void): void {
  const parts = text.split(/(\s+)/);
  for (const part of parts) {
    if (part) onToken(part);
  }
}
