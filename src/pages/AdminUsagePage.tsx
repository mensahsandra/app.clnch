import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, Check, ShieldAlert, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  acknowledgeAdminAlert,
  AdminApiError,
  fetchAdminUsageEvents,
  fetchAdminUsageOverview,
  saveAdminAlertRule,
  saveAdminPricingConfig,
  submitAdminReconciliation,
  type AdminOverviewResponse,
  type AdminTimePreset,
  type AdminUsageEvent,
} from '../services/usageService';

type DashboardTab = 'overview' | 'providers' | 'accounts' | 'ledger' | 'alerts' | 'reconciliation';

function formatUsd(value: number | null | undefined, fallbackText = 'Unavailable'): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallbackText;
  }
  if (value > 0 && value < 0.01) {
    return `$${value.toFixed(4)}`;
  }
  return `$${value.toFixed(2)}`;
}

function formatNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0';
  return value.toLocaleString();
}

function formatDateShort(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminUsagePage() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const token = session?.access_token;

  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [preset, setPreset] = useState<AdminTimePreset>('30d');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date(Date.now() - 14 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [featureFilter, setFeatureFilter] = useState<string>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [events, setEvents] = useState<AdminUsageEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{ status: number; message: string } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Pricing form state
  const [priceProvider, setPriceProvider] = useState('firecrawl');
  const [priceCapability, setPriceCapability] = useState('scrape');
  const [priceUnitType, setPriceUnitType] = useState<'per_1m_tokens' | 'per_credit' | 'per_request' | 'per_step'>('per_credit');
  const [priceUsdInput, setPriceUsdInput] = useState('0.005');
  const [priceNotes, setPriceNotes] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);

  // Alert threshold inline edits
  const [ruleThresholdEdits, setRuleThresholdEdits] = useState<Record<string, string>>({});
  const [savingRuleId, setSavingRuleId] = useState<string | null>(null);

  // Reconciliation form state
  const [reconProvider, setReconProvider] = useState('firecrawl');
  const [reconStart, setReconStart] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  });
  const [reconEnd, setReconEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [reconBilledUsd, setReconBilledUsd] = useState('');
  const [reconNotes, setReconNotes] = useState('');
  const [submittingRecon, setSubmittingRecon] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorState(null);
    try {
      const [ov, ev] = await Promise.all([
        fetchAdminUsageOverview(
          {
            preset,
            startDate: preset === 'custom' ? customStart : undefined,
            endDate: preset === 'custom' ? customEnd : undefined,
            provider: providerFilter,
            feature: featureFilter,
          },
          token
        ),
        fetchAdminUsageEvents(
          {
            preset,
            startDate: preset === 'custom' ? customStart : undefined,
            endDate: preset === 'custom' ? customEnd : undefined,
            provider: providerFilter,
            feature: featureFilter,
            limit: 150,
          },
          token
        ),
      ]);
      setOverview(ov);
      setEvents(ev);
    } catch (err) {
      if (err instanceof AdminApiError) {
        setErrorState({ status: err.status, message: err.message });
      } else {
        setErrorState({
          status: 500,
          message: err instanceof Error ? err.message : 'Unable to load usage analytics.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, [preset, customStart, customEnd, providerFilter, featureFilter, token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const unacknowledgedAlerts = useMemo(
    () => (overview?.alerts || []).filter((a) => !a.acknowledged),
    [overview]
  );

  const filteredEvents = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (ev) =>
        ev.userId.toLowerCase().includes(q) ||
        ev.accountId.toLowerCase().includes(q) ||
        ev.provider.toLowerCase().includes(q) ||
        ev.providerCapability.toLowerCase().includes(q) ||
        ev.feature.toLowerCase().includes(q) ||
        ev.requestId.toLowerCase().includes(q) ||
        (ev.errorCode || '').toLowerCase().includes(q)
    );
  }, [events, ledgerSearch]);

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionNotice(null);
    const parsed = priceUsdInput.trim() === '' ? null : Number(priceUsdInput);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
      setActionNotice('Unit price must be blank (unavailable) or a non-negative number.');
      return;
    }
    setSavingPrice(true);
    try {
      await saveAdminPricingConfig(
        {
          provider: priceProvider,
          capabilityOrModel: priceCapability,
          unitType: priceUnitType,
          unitPriceUsd: parsed,
          notes: priceNotes || undefined,
        },
        token
      );
      setActionNotice(`Saved pricing configuration for ${priceProvider} / ${priceCapability}.`);
      setPriceNotes('');
      await loadData();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to save pricing configuration.');
    } finally {
      setSavingPrice(false);
    }
  };

  const handleUpdateRule = async (
    rule: AdminOverviewResponse['alertRules'][number],
    nextEnabled?: boolean
  ) => {
    setActionNotice(null);
    const editedRaw = ruleThresholdEdits[rule.id];
    const nextThreshold =
      editedRaw !== undefined && editedRaw.trim() !== '' ? Number(editedRaw) : rule.thresholdValue;
    if (!Number.isFinite(nextThreshold) || nextThreshold < 0) {
      setActionNotice('Alert threshold must be a non-negative number.');
      return;
    }
    setSavingRuleId(rule.id);
    try {
      await saveAdminAlertRule(
        {
          id: rule.id,
          ruleType: rule.ruleType,
          name: rule.name,
          enabled: nextEnabled ?? rule.enabled,
          thresholdValue: nextThreshold,
          windowHours: rule.windowHours,
          provider: rule.provider,
          cooldownMinutes: rule.cooldownMinutes,
        },
        token
      );
      setActionNotice(`Updated alert rule "${rule.name}".`);
      await loadData();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to update alert rule.');
    } finally {
      setSavingRuleId(null);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    setActionNotice(null);
    try {
      await acknowledgeAdminAlert(alertId, token);
      await loadData();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to acknowledge alert.');
    }
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionNotice(null);
    const billed = Number(reconBilledUsd);
    if (!Number.isFinite(billed) || billed < 0) {
      setActionNotice('Enter a valid non-negative provider billed total in USD.');
      return;
    }
    setSubmittingRecon(true);
    try {
      await submitAdminReconciliation(
        {
          provider: reconProvider,
          periodStart: reconStart,
          periodEnd: reconEnd,
          providerConfirmedBilledUsd: billed,
          notes: reconNotes || undefined,
        },
        token
      );
      setReconBilledUsd('');
      setReconNotes('');
      setActionNotice(`Recorded billing reconciliation for ${reconProvider}.`);
      await loadData();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Reconciliation submission failed.');
    } finally {
      setSubmittingRecon(false);
    }
  };

  // Restricted access view (401 / 403)
  if (errorState && (errorState.status === 401 || errorState.status === 403)) {
    return (
      <div className="flex-1 overflow-y-auto bg-cream p-6 md:p-10 flex items-center justify-center">
        <div className="max-w-md w-full bg-card-white border border-card-border rounded-lg p-6 text-center space-y-4">
          <div className="w-10 h-10 rounded-lg border border-card-border bg-cream-fill flex items-center justify-center mx-auto text-charcoal">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-charcoal">Operator Access Required</h1>
            <p className="text-sm text-slate">
              Usage intelligence, cross-account analytics, and cost controls are restricted to authorized CLNCH administrators.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-charcoal bg-cream-fill border border-card-border rounded-md hover:bg-cream transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Workspace</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-cream text-charcoal">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        {/* Top Bar */}
        <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-card-border">
          <div className="min-w-0">
            <div className="text-xs text-slate">
              Operator Console / Usage Intelligence
            </div>
            <h1 className="text-2xl font-semibold text-charcoal tracking-tight">
              Usage & Cost Observability
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Time preset segmented control */}
            <div className="flex items-center p-1 bg-cream-fill border border-card-border rounded-md">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: '7d' },
                  { id: '30d', label: '30d' },
                  { id: 'month', label: 'Month' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreset(item.id)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    preset === item.id
                      ? 'bg-card-white text-charcoal border border-card-border'
                      : 'text-slate hover:text-charcoal'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-card-white border border-card-border rounded-md text-charcoal font-mono"
                />
                <span className="text-xs text-slate">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-card-white border border-card-border rounded-md text-charcoal font-mono"
                />
              </div>
            )}

            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              aria-label="Filter by provider"
              className="px-3 py-1.5 text-xs bg-card-white border border-card-border rounded-md text-charcoal whitespace-nowrap shrink-0"
            >
              <option value="all">All Providers</option>
              <option value="gemini">Gemini</option>
              <option value="firecrawl">Firecrawl</option>
              <option value="alexandria">Alexandria</option>
              <option value="tinyfish">TinyFish</option>
              <option value="tavily">Tavily</option>
              <option value="exa">Exa</option>
            </select>

            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-card-white border border-card-border rounded-md text-charcoal hover:bg-cream-fill transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        {/* Sub-navigation Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-card-border">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'providers', label: 'Providers' },
              { id: 'accounts', label: 'Accounts & Users' },
              { id: 'ledger', label: 'Features & Ledger' },
              {
                id: 'alerts',
                label: unacknowledgedAlerts.length > 0 ? `Alerts (${unacknowledgedAlerts.length})` : 'Alerts',
              },
              { id: 'reconciliation', label: 'Reconciliation & Pricing' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'border-accent text-charcoal bg-card-white'
                  : 'border-transparent text-slate hover:text-charcoal'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {actionNotice && (
          <div className="px-4 py-2.5 text-xs bg-card-white border border-card-border rounded-md text-charcoal flex items-center justify-between gap-4">
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="text-slate hover:text-charcoal text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Storage / Backend Error (e.g., 503 production database missing) */}
        {errorState && errorState.status !== 401 && errorState.status !== 403 && (
          <div className="p-4 bg-card-white border border-red-300 rounded-lg space-y-2">
            <div className="text-sm font-semibold text-red-700">
              Usage Store Error (HTTP {errorState.status})
            </div>
            <p className="text-xs text-charcoal">{errorState.message}</p>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && !overview && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-24 bg-card-white border border-card-border rounded-lg p-4 animate-pulse"
              />
            ))}
          </div>
        )}

        {overview && (
          <>
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-card-white border border-card-border rounded-lg p-4 space-y-1">
                    <div className="text-xs text-slate">Confirmed Billed (USD)</div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-charcoal">
                      {formatUsd(overview.totals.totalConfirmedCostUsd, '$0.00')}
                    </div>
                    <div className="text-xs text-slate">
                      Provider-reported charges
                    </div>
                  </div>

                  <div className="bg-card-white border border-card-border rounded-lg p-4 space-y-1">
                    <div className="text-xs text-slate">Estimated Unconfirmed (USD)</div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-charcoal">
                      {formatUsd(overview.totals.unreconciledEstimatedUsd, '$0.00')}
                    </div>
                    <div className="text-xs text-slate font-mono tabular-nums">
                      Total est: {formatUsd(overview.totals.totalEstimatedCostUsd, '$0.00')} · Unpriced: {overview.totals.unavailableCostEvents}
                    </div>
                  </div>

                  <div className="bg-card-white border border-card-border rounded-lg p-4 space-y-1">
                    <div className="text-xs text-slate">Requests & Reliability</div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-charcoal">
                      {formatNumber(overview.totals.totalRequests)}
                    </div>
                    <div className="text-xs text-slate font-mono tabular-nums">
                      Error rate {overview.totals.errorRatePct}% · Avg {overview.totals.avgLatencyMs}ms
                    </div>
                  </div>

                  <div className="bg-card-white border border-card-border rounded-lg p-4 space-y-1">
                    <div className="text-xs text-slate">Accounts, Users & Units</div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-charcoal">
                      {overview.totals.activeAccounts} / {overview.totals.activeUsers}
                    </div>
                    <div className="text-xs text-slate font-mono tabular-nums">
                      {formatNumber(overview.totals.totalTokensIn + overview.totals.totalTokensOut)} tok · {formatNumber(overview.totals.totalCreditsConsumed)} cr
                    </div>
                  </div>
                </div>

                {/* Telemetry & Storage Line */}
                <div className="bg-card-white border border-card-border rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Storage: {overview.persistenceBackend === 'supabase' ? 'Supabase Postgres' : 'Local Dev File'}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      PostHog Observability:{' '}
                      {overview.posthogHealth?.configured
                        ? overview.posthogHealth.deliveryFailures > 0
                          ? `Configured (${overview.posthogHealth.deliveryFailures} fail-open delivery issues)`
                          : 'Configured & Active'
                        : 'Not configured (fail-open active)'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Free Alexandria discoveries: {formatNumber(overview.totals.discoveryFreeEvents)}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums">
                    Window: {formatDateShort(overview.period.startDate)} – {formatDateShort(overview.period.endDate)}
                  </div>
                </div>

                {/* Daily Volume & Estimated Cost Chart */}
                <section className="bg-card-white border border-card-border rounded-lg p-5 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-semibold text-charcoal">Daily Usage Volume & Spend</h2>
                      <p className="text-xs text-slate">
                        Requests executed per day alongside combined estimated/confirmed USD cost
                      </p>
                    </div>
                    <div className="text-xs text-slate font-mono tabular-nums">
                      {overview.timeseries.length} day{overview.timeseries.length === 1 ? '' : 's'}
                    </div>
                  </div>

                  {overview.timeseries.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate">
                      No usage events recorded in this period yet. Run an extraction, web search, or agent inquiry to begin collecting telemetry.
                    </div>
                  ) : (
                    <DailyUsageChart points={overview.timeseries} />
                  )}
                </section>

                {/* Quick Split: Top Providers & Top Features */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                    <div className="px-4 py-3 border-b border-card-border flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-charcoal">Provider Summary</h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('providers')}
                        className="text-xs text-slate hover:text-charcoal cursor-pointer"
                      >
                        Full breakdown
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-cream-fill text-slate border-b border-card-border">
                          <tr>
                            <th className="text-left font-medium px-4 py-2">Provider</th>
                            <th className="text-right font-medium px-3 py-2">Calls</th>
                            <th className="text-right font-medium px-3 py-2">Errors</th>
                            <th className="text-right font-medium px-3 py-2">Est. USD</th>
                            <th className="text-right font-medium px-4 py-2">Conf. USD</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-card-border">
                          {overview.providers.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-6 text-center text-slate">
                                No provider calls recorded in selected window.
                              </td>
                            </tr>
                          ) : (
                            overview.providers.map((row) => (
                              <tr key={row.provider} className="hover:bg-cream-fill/50">
                                <td className="px-4 py-2.5 font-medium text-charcoal">{row.provider}</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(row.requests)}</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-red-700">
                                  {row.failedCount > 0 ? row.failedCount : '0'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatUsd(row.estimatedCostUsd, '—')}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                  {formatUsd(row.confirmedCostUsd, '—')}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                    <div className="px-4 py-3 border-b border-card-border flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-charcoal">Top Accounts by Spend & Activity</h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('accounts')}
                        className="text-xs text-slate hover:text-charcoal cursor-pointer"
                      >
                        All accounts
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-cream-fill text-slate border-b border-card-border">
                          <tr>
                            <th className="text-left font-medium px-4 py-2">Account ID</th>
                            <th className="text-right font-medium px-3 py-2">Users</th>
                            <th className="text-right font-medium px-3 py-2">Calls</th>
                            <th className="text-right font-medium px-4 py-2">Est. / Conf. USD</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-card-border">
                          {overview.accounts.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-6 text-center text-slate">
                                No account usage recorded yet.
                              </td>
                            </tr>
                          ) : (
                            overview.accounts.slice(0, 6).map((acct) => (
                              <tr key={acct.accountId} className="hover:bg-cream-fill/50">
                                <td className="px-4 py-2.5 font-mono text-charcoal truncate max-w-[180px]" title={acct.accountId}>
                                  {acct.accountId}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{acct.userCount}</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(acct.requests)}</td>
                                <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                  {formatUsd(acct.estimatedCostUsd, '—')} / {formatUsd(acct.confirmedCostUsd, '—')}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {/* PROVIDERS TAB */}
            {activeTab === 'providers' && (
              <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-card-border">
                  <h2 className="text-sm font-semibold text-charcoal">Provider Breakdown & Native Units</h2>
                  <p className="text-xs text-slate">
                    Confirmed cost is shown only where the provider reports billing explicitly; estimated cost uses documented/configured rates.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-fill text-slate border-b border-card-border">
                      <tr>
                        <th className="text-left font-medium px-4 py-2.5">Provider</th>
                        <th className="text-right font-medium px-3 py-2.5">Total</th>
                        <th className="text-right font-medium px-3 py-2.5">Success / Fail</th>
                        <th className="text-right font-medium px-3 py-2.5">Quota / 429</th>
                        <th className="text-right font-medium px-3 py-2.5">Avg Latency</th>
                        <th className="text-right font-medium px-3 py-2.5">Tokens (In/Out)</th>
                        <th className="text-right font-medium px-3 py-2.5">Credits / Steps</th>
                        <th className="text-right font-medium px-3 py-2.5">Estimated USD</th>
                        <th className="text-right font-medium px-4 py-2.5">Confirmed USD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-card-border">
                      {overview.providers.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-4 py-8 text-center text-slate">
                            No provider events recorded for this filter.
                          </td>
                        </tr>
                      ) : (
                        overview.providers.map((p) => (
                          <tr key={p.provider} className="hover:bg-cream-fill/50">
                            <td className="px-4 py-3 font-medium text-charcoal">
                              {p.provider}
                              {p.provider === 'alexandria' && (
                                <span className="text-slate font-normal">
                                  {' '}· {p.discoveryCount} disc / {p.executionCount} exec
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums">{formatNumber(p.requests)}</td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              {p.successCount} / <span className={p.failedCount > 0 ? 'text-red-700' : ''}>{p.failedCount}</span>
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums">{p.quotaErrorCount}</td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums">{p.avgLatencyMs}ms</td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              {formatNumber(p.totalTokensIn)} / {formatNumber(p.totalTokensOut)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              {formatNumber(p.totalCredits)} cr · {formatNumber(p.totalSteps)} st
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              {formatUsd(p.estimatedCostUsd, p.unavailableCostRequests > 0 ? 'Unavailable' : '$0.00')}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {formatUsd(p.confirmedCostUsd, '—')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* ACCOUNTS & USERS TAB */}
            {activeTab === 'accounts' && (
              <div className="space-y-6">
                <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border">
                    <h2 className="text-sm font-semibold text-charcoal">Account / Tenant Attribution</h2>
                    <p className="text-xs text-slate">
                      Aggregated across shared server provider keys using verified internal user and account IDs.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-fill text-slate border-b border-card-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2.5">Account ID</th>
                          <th className="text-right font-medium px-3 py-2.5">Users</th>
                          <th className="text-right font-medium px-3 py-2.5">Sessions</th>
                          <th className="text-right font-medium px-3 py-2.5">Requests</th>
                          <th className="text-right font-medium px-3 py-2.5">Tokens</th>
                          <th className="text-right font-medium px-3 py-2.5">Credits</th>
                          <th className="text-left font-medium px-3 py-2.5">Top Provider</th>
                          <th className="text-right font-medium px-3 py-2.5">Est. USD</th>
                          <th className="text-right font-medium px-4 py-2.5">Conf. USD</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-card-border">
                        {overview.accounts.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-4 py-8 text-center text-slate">
                              No accounts active in this window.
                            </td>
                          </tr>
                        ) : (
                          overview.accounts.map((acct) => (
                            <tr key={acct.accountId} className="hover:bg-cream-fill/50">
                              <td className="px-4 py-2.5 font-mono text-charcoal">{acct.accountId}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{acct.userCount}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{acct.sessionCount}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(acct.requests)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(acct.totalTokens)}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(acct.totalCredits)}</td>
                              <td className="px-3 py-2.5 text-charcoal">{acct.topProvider}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatUsd(acct.estimatedCostUsd, '—')}</td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatUsd(acct.confirmedCostUsd, '—')}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border">
                    <h2 className="text-sm font-semibold text-charcoal">Per-User Breakdown</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-fill text-slate border-b border-card-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2.5">User ID</th>
                          <th className="text-left font-medium px-3 py-2.5">Account ID</th>
                          <th className="text-right font-medium px-3 py-2.5">Sessions</th>
                          <th className="text-right font-medium px-3 py-2.5">Calls (Fail)</th>
                          <th className="text-right font-medium px-3 py-2.5">Tokens / Credits</th>
                          <th className="text-right font-medium px-3 py-2.5">Est. USD</th>
                          <th className="text-right font-medium px-4 py-2.5">Last Active</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-card-border">
                        {overview.users.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-slate">
                              No user records found.
                            </td>
                          </tr>
                        ) : (
                          overview.users.map((u) => (
                            <tr key={`${u.accountId}:${u.userId}`} className="hover:bg-cream-fill/50">
                              <td className="px-4 py-2.5 font-mono text-charcoal">{u.userId}</td>
                              <td className="px-3 py-2.5 font-mono text-slate">{u.accountId}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{u.sessionCount}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {u.requests} ({u.failedCount})
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatNumber(u.totalTokens)} / {formatNumber(u.totalCredits)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatUsd(u.estimatedCostUsd, '—')}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate">
                                {formatTimestamp(u.lastActiveAt)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* FEATURES & LEDGER TAB */}
            {activeTab === 'ledger' && (
              <div className="space-y-6">
                <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-charcoal">Feature Usage Breakdown</h2>
                    <select
                      value={featureFilter}
                      onChange={(e) => setFeatureFilter(e.target.value)}
                      aria-label="Filter by feature"
                      className="px-3 py-1 text-xs bg-card-white border border-card-border rounded-md text-charcoal"
                    >
                      <option value="all">All Features</option>
                      {overview.features.map((f) => (
                        <option key={f.feature} value={f.feature}>
                          {f.feature}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-fill text-slate border-b border-card-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2">Feature</th>
                          <th className="text-right font-medium px-3 py-2">Requests</th>
                          <th className="text-right font-medium px-3 py-2">Success Rate</th>
                          <th className="text-right font-medium px-3 py-2">Avg Latency</th>
                          <th className="text-right font-medium px-3 py-2">Est. USD</th>
                          <th className="text-right font-medium px-4 py-2">Conf. USD</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-card-border">
                        {overview.features.map((f) => (
                          <tr key={f.feature} className="hover:bg-cream-fill/50">
                            <td className="px-4 py-2.5 font-medium text-charcoal">{f.feature}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(f.requests)}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{f.successRatePct}%</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{f.avgLatencyMs}ms</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatUsd(f.estimatedCostUsd, '—')}</td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatUsd(f.confirmedCostUsd, '—')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-charcoal">Append-Only Event Ledger</h2>
                      <p className="text-xs text-slate">
                        Most recent {filteredEvents.length} metered provider and model executions
                      </p>
                    </div>
                    <input
                      type="text"
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      placeholder="Filter by user, provider, error..."
                      className="px-3 py-1.5 text-xs bg-cream border border-card-border rounded-md text-charcoal w-64"
                    />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-fill text-slate border-b border-card-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2">Time</th>
                          <th className="text-left font-medium px-3 py-2">User / Account</th>
                          <th className="text-left font-medium px-3 py-2">Provider / Capability</th>
                          <th className="text-left font-medium px-3 py-2">Feature</th>
                          <th className="text-left font-medium px-3 py-2">Status</th>
                          <th className="text-right font-medium px-3 py-2">Latency</th>
                          <th className="text-right font-medium px-3 py-2">Units</th>
                          <th className="text-right font-medium px-4 py-2">Cost / Billing</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-card-border">
                        {filteredEvents.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-slate">
                              No ledger events match the current filters.
                            </td>
                          </tr>
                        ) : (
                          filteredEvents.map((ev) => (
                            <tr key={ev.id} className="hover:bg-cream-fill/50">
                              <td className="px-4 py-2.5 font-mono tabular-nums text-slate whitespace-nowrap">
                                {formatTimestamp(ev.requestTimestamp)}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-charcoal max-w-[160px] truncate" title={`${ev.userId} (${ev.accountId})`}>
                                {ev.userId}
                              </td>
                              <td className="px-3 py-2.5 text-charcoal">
                                {ev.provider} · {ev.model || ev.providerCapability}
                              </td>
                              <td className="px-3 py-2.5 text-slate">{ev.feature}</td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={
                                    ev.status === 'failed'
                                      ? 'text-red-700 font-medium'
                                      : ev.status === 'partial'
                                        ? 'text-amber-700 font-medium'
                                        : 'text-emerald-700'
                                  }
                                >
                                  {ev.status}
                                </span>
                                {ev.errorCode && (
                                  <span className="text-slate"> · {ev.errorCode}</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {ev.latencyMs}ms{ev.retryCount > 0 ? ` (${ev.retryCount}r)` : ''}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate">
                                {ev.nativeUsageUnits.totalTokens
                                  ? `${formatNumber(ev.nativeUsageUnits.totalTokens)} tok`
                                  : ev.nativeUsageUnits.credits !== undefined
                                    ? `${ev.nativeUsageUnits.credits} cr`
                                    : ev.nativeUsageUnits.steps
                                      ? `${ev.nativeUsageUnits.steps} st`
                                      : '1 req'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {ev.billingStatus === 'confirmed'
                                  ? `${formatUsd(ev.confirmedCostUsd)} (conf)`
                                  : ev.billingStatus === 'estimated'
                                    ? `${formatUsd(ev.estimatedCostUsd)} (est)`
                                    : ev.billingStatus === 'discovery_free'
                                      ? '$0.00 (free)'
                                      : ev.billingStatus === 'provider_error'
                                        ? 'Error ($0)'
                                        : 'Unavailable'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* ALERTS TAB */}
            {activeTab === 'alerts' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-7 bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border">
                    <h2 className="text-sm font-semibold text-charcoal">Non-Blocking Cost & Reliability Alerts</h2>
                    <p className="text-xs text-slate">
                      Informational operator notifications only. Alerts never block tool discovery or execution.
                    </p>
                  </div>
                  <div className="divide-y divide-card-border">
                    {overview.alerts.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-slate">
                        No alerts have been triggered.
                      </div>
                    ) : (
                      overview.alerts.map((alert) => (
                        <div key={alert.id} className="p-4 flex items-start justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="text-xs font-medium text-charcoal">
                              <span
                                className={
                                  alert.severity === 'critical'
                                    ? 'text-red-700'
                                    : alert.severity === 'warning'
                                      ? 'text-amber-700'
                                      : 'text-slate'
                                }
                              >
                                {alert.severity.toUpperCase()}
                              </span>
                              <span className="text-slate"> · </span>
                              <span>{alert.title}</span>
                              {alert.provider && <span className="text-slate"> · {alert.provider}</span>}
                            </div>
                            <p className="text-xs text-slate">{alert.message}</p>
                            <div className="text-[11px] text-slate font-mono tabular-nums">
                              {formatTimestamp(alert.createdAt)}
                              {alert.acknowledged && alert.acknowledgedBy
                                ? ` · Acknowledged by ${alert.acknowledgedBy}`
                                : ''}
                            </div>
                          </div>
                          {!alert.acknowledged ? (
                            <button
                              type="button"
                              onClick={() => void handleAcknowledgeAlert(alert.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-cream-fill border border-card-border rounded hover:bg-cream text-charcoal whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Acknowledge</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate whitespace-nowrap shrink-0">Acknowledged</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="lg:col-span-5 bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border">
                    <h2 className="text-sm font-semibold text-charcoal">Alert Rule Thresholds</h2>
                    <p className="text-xs text-slate">Configure monitoring thresholds without interrupting users.</p>
                  </div>
                  <div className="divide-y divide-card-border">
                    {overview.alertRules.map((rule) => (
                      <div key={rule.id} className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-medium text-charcoal">{rule.name}</div>
                            <div className="text-[11px] text-slate">
                              {rule.ruleType.replace(/_/g, ' ')} · {rule.windowHours}h window
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleUpdateRule(rule, !rule.enabled)}
                            disabled={savingRuleId === rule.id}
                            className={`px-2.5 py-1 text-xs font-medium rounded border whitespace-nowrap shrink-0 cursor-pointer ${
                              rule.enabled
                                ? 'bg-card-white border-card-border text-charcoal'
                                : 'bg-cream-fill border-card-border text-slate'
                            }`}
                          >
                            {rule.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={ruleThresholdEdits[rule.id] ?? String(rule.thresholdValue)}
                            onChange={(e) =>
                              setRuleThresholdEdits((prev) => ({
                                ...prev,
                                [rule.id]: e.target.value,
                              }))
                            }
                            aria-label={`Threshold for ${rule.name}`}
                            className="w-32 px-2.5 py-1 text-xs font-mono tabular-nums bg-cream border border-card-border rounded text-charcoal"
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateRule(rule)}
                            disabled={savingRuleId === rule.id}
                            className="px-3 py-1 text-xs font-medium bg-cream-fill border border-card-border rounded hover:bg-cream text-charcoal whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Save Threshold
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* RECONCILIATION & PRICING TAB */}
            {activeTab === 'reconciliation' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Reconcile Provider Invoice */}
                  <section className="bg-card-white border border-card-border rounded-lg p-5 space-y-4">
                    <div>
                      <h2 className="text-sm font-semibold text-charcoal">Reconcile Provider Billing</h2>
                      <p className="text-xs text-slate">
                        Compare internal estimated/metered usage against confirmed provider invoice totals.
                      </p>
                    </div>
                    <form onSubmit={handleReconcileSubmit} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Provider</label>
                          <select
                            value={reconProvider}
                            onChange={(e) => setReconProvider(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-cream border border-card-border rounded text-charcoal"
                          >
                            <option value="gemini">Gemini</option>
                            <option value="firecrawl">Firecrawl</option>
                            <option value="alexandria">Alexandria</option>
                            <option value="tinyfish">TinyFish</option>
                            <option value="tavily">Tavily</option>
                            <option value="exa">Exa</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Period Start</label>
                          <input
                            type="date"
                            value={reconStart}
                            onChange={(e) => setReconStart(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-cream border border-card-border rounded text-charcoal"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Period End</label>
                          <input
                            type="date"
                            value={reconEnd}
                            onChange={(e) => setReconEnd(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-cream border border-card-border rounded text-charcoal"
                            required
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate mb-1">
                            Provider Confirmed Billed (USD)
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={reconBilledUsd}
                            onChange={(e) => setReconBilledUsd(e.target.value)}
                            placeholder="e.g. 24.50"
                            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-cream border border-card-border rounded text-charcoal"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Invoice / Notes</label>
                          <input
                            type="text"
                            value={reconNotes}
                            onChange={(e) => setReconNotes(e.target.value)}
                            placeholder="Invoice reference"
                            className="w-full px-2.5 py-1.5 text-xs bg-cream border border-card-border rounded text-charcoal"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={submittingRecon}
                        className="px-4 py-2 text-xs font-medium bg-accent text-white rounded-md hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {submittingRecon ? 'Reconciling...' : 'Record Reconciliation'}
                      </button>
                    </form>
                  </section>

                  {/* Configure Unit Pricing Override */}
                  <section className="bg-card-white border border-card-border rounded-lg p-5 space-y-4">
                    <div>
                      <h2 className="text-sm font-semibold text-charcoal">Configure Provider Unit Pricing</h2>
                      <p className="text-xs text-slate">
                        Set explicit USD-per-unit rates for providers whose plans depend on contract tiers. Leave blank to keep unavailable.
                      </p>
                    </div>
                    <form onSubmit={handleSavePricing} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Provider</label>
                          <select
                            value={priceProvider}
                            onChange={(e) => setPriceProvider(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-cream border border-card-border rounded text-charcoal"
                          >
                            <option value="firecrawl">Firecrawl</option>
                            <option value="alexandria">Alexandria</option>
                            <option value="tinyfish">TinyFish</option>
                            <option value="tavily">Tavily</option>
                            <option value="exa">Exa</option>
                            <option value="gemini">Gemini</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Capability or Model</label>
                          <input
                            type="text"
                            value={priceCapability}
                            onChange={(e) => setPriceCapability(e.target.value)}
                            placeholder="e.g. scrape, search, *"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-cream border border-card-border rounded text-charcoal"
                            required
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Unit Type</label>
                          <select
                            value={priceUnitType}
                            onChange={(e) =>
                              setPriceUnitType(
                                e.target.value as 'per_1m_tokens' | 'per_credit' | 'per_request' | 'per_step'
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-cream border border-card-border rounded text-charcoal"
                          >
                            <option value="per_credit">per_credit</option>
                            <option value="per_1m_tokens">per_1m_tokens</option>
                            <option value="per_request">per_request</option>
                            <option value="per_step">per_step</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Unit Price (USD)</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={priceUsdInput}
                            onChange={(e) => setPriceUsdInput(e.target.value)}
                            placeholder="Blank = unavailable"
                            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-cream border border-card-border rounded text-charcoal"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate mb-1">Notes</label>
                          <input
                            type="text"
                            value={priceNotes}
                            onChange={(e) => setPriceNotes(e.target.value)}
                            placeholder="Plan tier note"
                            className="w-full px-2.5 py-1.5 text-xs bg-cream border border-card-border rounded text-charcoal"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={savingPrice}
                        className="px-4 py-2 text-xs font-medium bg-charcoal text-white rounded-md hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {savingPrice ? 'Saving...' : 'Save Unit Price'}
                      </button>
                    </form>
                  </section>
                </div>

                {/* Reconciliation History */}
                <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border">
                    <h2 className="text-sm font-semibold text-charcoal">Reconciliation History</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-fill text-slate border-b border-card-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2">Provider</th>
                          <th className="text-left font-medium px-3 py-2">Period</th>
                          <th className="text-right font-medium px-3 py-2">Internal Calls</th>
                          <th className="text-right font-medium px-3 py-2">Internal Est. USD</th>
                          <th className="text-right font-medium px-3 py-2">Confirmed Billed USD</th>
                          <th className="text-right font-medium px-3 py-2">Unreconciled USD</th>
                          <th className="text-right font-medium px-3 py-2">Divergence</th>
                          <th className="text-left font-medium px-4 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-card-border">
                        {overview.reconciliations.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-6 text-center text-slate">
                              No billing reconciliations recorded yet.
                            </td>
                          </tr>
                        ) : (
                          overview.reconciliations.map((rec) => (
                            <tr key={rec.id} className="hover:bg-cream-fill/50">
                              <td className="px-4 py-2.5 font-medium text-charcoal">{rec.provider}</td>
                              <td className="px-3 py-2.5 font-mono tabular-nums text-slate">
                                {formatDateShort(rec.periodStart)} – {formatDateShort(rec.periodEnd)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatNumber(rec.internalRequestCount)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatUsd(rec.internalEstimatedUsd, '—')}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatUsd(rec.providerConfirmedBilledUsd)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatUsd(rec.unreconciledUsd, '—')}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {rec.divergencePct !== null ? `${rec.divergencePct.toFixed(1)}%` : '—'}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={
                                    rec.status === 'discrepancy_flagged'
                                      ? 'text-amber-700 font-medium'
                                      : 'text-emerald-700'
                                  }
                                >
                                  {rec.status === 'discrepancy_flagged' ? 'Discrepancy flagged' : 'Reconciled'}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Active Pricing Table */}
                <section className="bg-card-white border border-card-border rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-card-border">
                    <h2 className="text-sm font-semibold text-charcoal">Configured Provider Pricing Matrix</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-fill text-slate border-b border-card-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2">Provider</th>
                          <th className="text-left font-medium px-3 py-2">Capability / Model</th>
                          <th className="text-left font-medium px-3 py-2">Unit Type</th>
                          <th className="text-right font-medium px-3 py-2">Input / Unit USD</th>
                          <th className="text-right font-medium px-3 py-2">Output USD</th>
                          <th className="text-left font-medium px-3 py-2">Source</th>
                          <th className="text-left font-medium px-4 py-2">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-card-border">
                        {overview.pricingConfigs.map((cfg) => (
                          <tr key={cfg.id} className="hover:bg-cream-fill/50">
                            <td className="px-4 py-2.5 font-medium text-charcoal">{cfg.provider}</td>
                            <td className="px-3 py-2.5 font-mono text-charcoal">{cfg.capabilityOrModel}</td>
                            <td className="px-3 py-2.5 font-mono text-slate">{cfg.unitType}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatUsd(cfg.unitPriceUsd, 'Unavailable')}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatUsd(cfg.outputUnitPriceUsd, '—')}
                            </td>
                            <td className="px-3 py-2.5 text-slate">{cfg.pricingSource.replace(/_/g, ' ')}</td>
                            <td className="px-4 py-2.5 text-slate">{cfg.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DailyUsageChart({
  points,
}: {
  points: AdminOverviewResponse['timeseries'];
}) {
  const maxRequests = Math.max(1, ...points.map((p) => p.requests));
  const slice = points.slice(-30);

  return (
    <div className="space-y-3">
      <div className="h-44 flex items-end gap-1.5 pt-4 border-b border-card-border pb-2 overflow-x-auto">
        {slice.map((point) => {
          const heightPct = Math.max(4, Math.round((point.requests / maxRequests) * 100));
          const hasErrors = point.errors > 0;
          const usd = point.confirmedCostUsd > 0 ? point.confirmedCostUsd : point.estimatedCostUsd;
          return (
            <div
              key={point.date}
              className="flex-1 min-w-[20px] h-full flex flex-col items-center justify-end group"
              title={`${point.date}: ${point.requests} requests (${point.errors} errors) · ${formatUsd(usd, '$0.00')}`}
            >
              <div className="w-full max-w-[28px] flex flex-col items-center justify-end h-full">
                <div
                  className="w-full rounded-t transition-opacity group-hover:opacity-80"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: hasErrors ? '#D97706' : 'var(--color-accent, #F47316)',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate">
        <span>{slice[0]?.date || ''}</span>
        <span>Peak: {formatNumber(maxRequests)} req/day</span>
        <span>{slice[slice.length - 1]?.date || ''}</span>
      </div>
    </div>
  );
}
