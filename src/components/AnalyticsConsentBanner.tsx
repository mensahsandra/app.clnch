import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { analytics, type AnalyticsConsentState } from '../services/analytics';

export default function AnalyticsConsentBanner() {
  const [consent, setConsent] = useState<AnalyticsConsentState>(() => analytics.getConsentState());
  const configured = analytics.isConfigured();

  useEffect(() => {
    setConsent(analytics.getConsentState());
    return analytics.onConsentChange((next) => setConsent(next));
  }, []);

  if (!configured || consent !== 'unset') {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-label="Analytics consent preferences"
      className="fixed bottom-4 left-4 z-[140] max-w-sm bg-card-white border border-card-border rounded-xl p-4 shadow-lg text-charcoal"
    >
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-burnt-orange/10 text-burnt-orange flex items-center justify-center flex-shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs font-semibold text-charcoal">
            Help improve CLNCH
          </p>
          <p className="text-[11px] leading-relaxed text-slate">
            We use PostHog product analytics to understand feature usage and reliability. Form inputs and private notes are masked.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => analytics.grantConsent()}
              className="px-3 py-1.5 rounded-lg bg-charcoal text-white text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              Allow analytics
            </button>
            <button
              type="button"
              onClick={() => analytics.denyConsent()}
              className="px-3 py-1.5 rounded-lg border border-card-border text-xs font-medium text-slate hover:text-charcoal transition-colors cursor-pointer"
            >
              Decline
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
