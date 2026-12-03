/**
 * TypeSafe System One (Jev) API Client.
 *
 * Implements low-latency, typed HTTP interaction with Jev.
 * Jev is TypeSafe's System One model designed for fast, structured decisions
 * with calibrated probabilities rather than free-form text generation.
 *
 * Note: Jev is not an autonomous agent or conversational LLM.
 * It evaluates narrow, typed questions over program state.
 */
import dns from 'node:dns';

// Ensure Node.js prefers IPv4 to avoid container IPv6 timeout issues
if (typeof dns.setDefaultResultOrder === 'function') {
  try {
    dns.setDefaultResultOrder('ipv4first');
  } catch {
    // ignore
  }
}

export type JevQuestionType = 'choice' | 'score' | 'noul';

export interface JevChoiceQuestion {
  type: 'choice';
  criteria: Record<string, string>;
}

export interface JevScoreQuestion {
  type: 'score';
  scale?: [number, number];
  description?: string;
}

export interface JevNoulQuestion {
  type: 'noul';
  description?: string;
}

export type JevQuestionDefinition = JevChoiceQuestion | JevScoreQuestion | JevNoulQuestion;

export interface JevChoiceAnswer {
  type: 'choice';
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface JevScoreAnswer {
  type: 'score';
  score: number;
  confidence?: number;
}

export interface JevNoulAnswer {
  type: 'noul';
  probability: number;
}

export type JevAnswer = JevChoiceAnswer | JevScoreAnswer | JevNoulAnswer;

export interface JevSystemOneRequest {
  model?: string;
  state: Record<string, unknown> | string;
  questions: Record<string, JevQuestionDefinition>;
}

export interface JevSystemOneResponse {
  model: string;
  answers: Record<string, JevAnswer>;
  usage?: {
    input_tokens: number;
    output_tokens: number;
  };
}

export interface JevClientOptions {
  apiKey?: string;
  apiUrl?: string;
  defaultModel?: string;
  timeoutMs?: number;
}

export class JevClient {
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;

  constructor(options?: JevClientOptions) {
    this.apiKey = options?.apiKey || process.env.TYPESAFE_API_KEY || '';
    this.apiUrl = options?.apiUrl || process.env.TYPESAFE_API_URL || 'https://api.typesafe.ai/v1/systemone';
    this.defaultModel = options?.defaultModel || 'jev-latest';
    this.timeoutMs = options?.timeoutMs || 15000;
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  /**
   * Evaluates program state against a set of narrow typed questions using Jev.
   */
  public async evaluate(
    state: Record<string, unknown> | string,
    questions: Record<string, JevQuestionDefinition>,
    options?: { model?: string; timeoutMs?: number }
  ): Promise<JevSystemOneResponse> {
    if (!this.isConfigured()) {
      throw new Error('TypeSafe API key is not configured. Set TYPESAFE_API_KEY in the server environment.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options?.timeoutMs || this.timeoutMs);

    try {
      const payload: JevSystemOneRequest = {
        model: options?.model || this.defaultModel,
        state,
        questions,
      };

      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'User-Agent': 'clnch-agent/1.0',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`Jev API returned HTTP ${response.status}: ${errText || response.statusText}`);
      }

      const data = (await response.json()) as JevSystemOneResponse;
      if (!data || typeof data !== 'object' || !data.answers) {
        throw new Error('Invalid response structure received from TypeSafe System One API');
      }

      return data;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`TypeSafe Jev API request timed out after ${options?.timeoutMs || this.timeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}
