import posthog from 'posthog-js';

export type AnalyticsConsentState = 'granted' | 'denied' | 'unset';

export interface AnalyticsCapturePayload {
  event: string;
  properties?: Record<string, unknown>;
  distinctId?: string;
}

export interface AnalyticsTransport {
  init: (key: string, options: Record<string, unknown>) => void;
  capture: (event: string, properties?: Record<string, unknown>) => void;
  identify: (distinctId: string, properties?: Record<string, unknown>) => void;
  reset: () => void;
  optIn: () => void;
  optOut: () => void;
  getDistinctId: () => string | undefined;
}

const CONSENT_STORAGE_KEY = 'clnch_analytics_consent_v1';
const CONSENT_CHANGE_EVENT = 'clnch:analytics-consent-changed';
const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';

const REDACT_PATTERNS = [
  /\b(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi,
  /\b(?:phc|phx|phs)_[A-Za-z0-9._\-]{4,}/gi,
  /\b(fc-|tvly-|AIza|sk-|exa_)[A-Za-z0-9._\-]{6,}/g,
];

function redactClientString(value: string): string {
  let out = value;
  for (const re of REDACT_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out.slice(0, 300);
}

function sanitizeProps(props?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!props) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    // Never forward private content fields if accidentally passed
    const lowerKey = key.toLowerCase();
    if (
      lowerKey.includes('password') ||
      lowerKey.includes('secret') ||
      lowerKey.includes('token') ||
      lowerKey.includes('apikey') ||
      lowerKey.includes('api_key') ||
      lowerKey === 'prompt' ||
      lowerKey === 'pagecontent' ||
      lowerKey === 'page_content' ||
      lowerKey === 'description' ||
      lowerKey === 'message' ||
      lowerKey === 'inquiry' ||
      lowerKey === 'content' ||
      lowerKey === 'text' ||
      lowerKey === 'reply' ||
      lowerKey === 'email' ||
      lowerKey === 'full_name' ||
      lowerKey === 'fullname' ||
      lowerKey === 'name' ||
      lowerKey === 'phone'
    ) {
      continue;
    }
    if (typeof value === 'string') {
      clean[key] = redactClientString(value);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

const browserTransport: AnalyticsTransport = {
  init: (key, options) => {
    posthog.init(key, options);
  },
  capture: (event, properties) => {
    posthog.capture(event, properties);
  },
  identify: (distinctId, properties) => {
    posthog.identify(distinctId, properties);
  },
  reset: () => {
    posthog.reset();
  },
  optIn: () => {
    posthog.opt_in_capturing();
  },
  optOut: () => {
    posthog.opt_out_capturing();
  },
  getDistinctId: () => {
    try {
      return posthog.get_distinct_id();
    } catch {
      return undefined;
    }
  },
};

class ClnchAnalytics {
  private initialized = false;
  private activeKey = '';
  private activeHost = DEFAULT_POSTHOG_HOST;
  private identifiedUserId: string | null = null;
  private lastTraits: Record<string, unknown> | undefined;
  private transport: AnalyticsTransport = browserTransport;
  private overrideKeyForTesting: string | null = null;

  private readEnvKey(): string {
    if (this.overrideKeyForTesting !== null) {
      return this.overrideKeyForTesting.trim();
    }
    const rawKey =
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_POSTHOG_KEY
        : undefined;
    return typeof rawKey === 'string' ? rawKey.trim() : '';
  }

  private readEnvHost(): string {
    const rawHost =
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_POSTHOG_HOST
        : undefined;
    const trimmed = typeof rawHost === 'string' && rawHost.trim() ? rawHost.trim() : DEFAULT_POSTHOG_HOST;
    return trimmed.replace(/\/+$/, '');
  }

  public isConfigured(): boolean {
    return Boolean(this.readEnvKey());
  }

  public getConsentState(): AnalyticsConsentState {
    if (typeof window === 'undefined') return 'unset';
    try {
      const stored = window.localStorage.getItem(CONSENT_STORAGE_KEY);
      if (stored === 'granted' || stored === 'denied') return stored;
      if (
        typeof navigator !== 'undefined' &&
        (navigator.doNotTrack === '1' || (window as unknown as { doNotTrack?: string }).doNotTrack === '1')
      ) {
        return 'denied';
      }
      return 'unset';
    } catch {
      return 'unset';
    }
  }

  public hasConsent(): boolean {
    return this.getConsentState() === 'granted';
  }

  public init(): boolean {
    if (this.initialized) {
      return Boolean(this.activeKey);
    }

    const key = this.readEnvKey();
    const host = this.readEnvHost();
    this.initialized = true;
    this.activeKey = key;
    this.activeHost = host;

    if (!key || typeof window === 'undefined') {
      return false;
    }

    try {
      const consent = this.getConsentState();
      this.transport.init(key, {
        api_host: host,
        defaults: '2025-11-30',
        opt_out_capturing_by_default: true,
        respect_dnt: true,
        capture_pageview: false,
        capture_pageleave: true,
        autocapture: false,
        person_profiles: 'identified_only',
        session_recording: {
          maskAllInputs: true,
          maskTextSelector: '[data-ph-mask], .ph-no-capture',
        },
        loaded: () => {
          if (consent === 'granted') {
            this.transport.optIn();
          } else {
            this.transport.optOut();
          }
        },
      });

      if (consent === 'granted') {
        this.transport.optIn();
      } else {
        this.transport.optOut();
      }
      return true;
    } catch {
      return false;
    }
  }

  public grantConsent(): void {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(CONSENT_STORAGE_KEY, 'granted');
        window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT, { detail: 'granted' }));
      } catch {
        // Ignore storage errors
      }
    }

    if (!this.initialized) {
      this.init();
    }
    if (!this.activeKey) return;

    try {
      this.transport.optIn();
      if (this.identifiedUserId) {
        this.transport.identify(this.identifiedUserId, sanitizeProps(this.lastTraits));
      }
      if (typeof window !== 'undefined') {
        this.trackPageView(window.location.pathname, document.title);
      }
      this.capture('analytics_consent_updated', { consent: 'granted' });
    } catch {
      // Fail-open
    }
  }

  public denyConsent(): void {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(CONSENT_STORAGE_KEY, 'denied');
        window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT, { detail: 'denied' }));
      } catch {
        // Ignore storage errors
      }
    }
    if (!this.activeKey) return;
    try {
      this.transport.optOut();
    } catch {
      // Fail-open
    }
  }

  public onConsentChange(listener: (state: AnalyticsConsentState) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = () => listener(this.getConsentState());
    window.addEventListener(CONSENT_CHANGE_EVENT, handler);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, handler);
  }

  public identifyUser(userId: string, traits?: Record<string, unknown>): void {
    if (!userId) return;
    this.identifiedUserId = userId;
    this.lastTraits = traits;
    this.init();
    if (!this.activeKey || !this.hasConsent()) return;

    try {
      this.transport.identify(userId, sanitizeProps(traits));
    } catch {
      // Fail-open
    }
  }

  public resetIdentity(): void {
    this.identifiedUserId = null;
    this.lastTraits = undefined;
    if (!this.activeKey) return;
    try {
      this.transport.reset();
    } catch {
      // Fail-open
    }
  }

  public getDistinctId(): string | undefined {
    if (!this.activeKey || !this.hasConsent()) return undefined;
    return this.transport.getDistinctId();
  }

  public capture(event: string, properties?: Record<string, unknown>): void {
    this.init();
    if (!this.activeKey || !this.hasConsent()) return;
    try {
      this.transport.capture(event, sanitizeProps(properties));
    } catch {
      // Fail-open
    }
  }

  public trackPageView(pathname: string, title?: string): void {
    void title;
    this.capture('$pageview', {
      pathname,
    });
  }

  public trackAuthEvent(
    action:
      | 'sign_up_submitted'
      | 'sign_up_succeeded'
      | 'sign_up_confirmation_required'
      | 'sign_in_succeeded'
      | 'oauth_started'
      | 'auth_failed'
      | 'signed_out',
    properties?: Record<string, unknown>
  ): void {
    this.capture('clnch_auth', {
      action,
      ...properties,
    });
  }

  public trackOnboardingEvent(
    action: 'step_viewed' | 'completed' | 'skipped' | 'reset',
    properties?: Record<string, unknown>
  ): void {
    this.capture('clnch_onboarding', {
      action,
      ...properties,
    });
  }

  public trackCaptureEvent(
    action:
      | 'modal_opened'
      | 'option_selected'
      | 'submitted'
      | 'succeeded'
      | 'failed'
      | 'clipboard_attempted',
    properties?: Record<string, unknown>
  ): void {
    this.capture('clnch_capture', {
      action,
      ...properties,
    });
  }

  public trackResearchEvent(
    action:
      | 'agent_inquiry_started'
      | 'agent_inquiry_completed'
      | 'agent_inquiry_failed'
      | 'fit_assessment_started'
      | 'fit_assessment_completed'
      | 'fit_assessment_failed'
      | 'action_prepared'
      | 'action_approved'
      | 'action_rejected'
      | 'coach_shared',
    properties?: Record<string, unknown>
  ): void {
    this.capture('clnch_research', {
      action,
      ...properties,
    });
  }

  public trackFeatureUsage(
    feature: string,
    action: string,
    properties?: Record<string, unknown>
  ): void {
    this.capture('clnch_feature_used', {
      feature,
      action,
      ...properties,
    });
  }

  public trackError(
    context: string,
    error: unknown,
    properties?: Record<string, unknown>
  ): void {
    const rawMsg = error instanceof Error ? error.message : String(error);
    this.capture('clnch_client_error', {
      context,
      error_message: redactClientString(rawMsg),
      ...properties,
    });
  }

  // Test helper for unit verification without browser PostHog network calls
  public configureForTesting(opts: {
    key: string | null;
    transport?: AnalyticsTransport;
  }): void {
    this.initialized = false;
    this.activeKey = '';
    this.identifiedUserId = null;
    this.lastTraits = undefined;
    this.overrideKeyForTesting = opts.key;
    this.transport = opts.transport || browserTransport;
  }
}

export const analytics = new ClnchAnalytics();
