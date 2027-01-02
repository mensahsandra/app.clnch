export interface TimingStep {
  name: string;
  ms: number;
}

export class StepTimer {
  private readonly startedAt = Date.now();
  private readonly steps: TimingStep[] = [];

  async time<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const start = Date.now();
    try {
      return await fn();
    } finally {
      this.steps.push({ name, ms: Date.now() - start });
    }
  }

  mark(name: string, ms: number): void {
    this.steps.push({ name, ms: Math.max(0, Math.round(ms)) });
  }

  snapshot(): { totalMs: number; steps: TimingStep[] } {
    return {
      totalMs: Date.now() - this.startedAt,
      steps: this.steps.map((step) => ({ name: step.name, ms: step.ms })),
    };
  }

  headerValue(): string {
    const snap = this.snapshot();
    return [`total=${snap.totalMs}`, ...snap.steps.map((step) => `${step.name}=${step.ms}`)].join(';');
  }

  logDev(label: string): void {
    if (process.env.NODE_ENV === 'production' && process.env.CLNCH_PERF_LOG !== 'true') return;
    console.info(`[CLNCH timing] ${label} ${this.headerValue()}`);
  }
}

export function estimateTokens(text: string): number {
  return Math.ceil((text || '').length / 4);
}
