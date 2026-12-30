import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  Link2,
  Mail,
  Calendar,
  Github,
  FileText,
  CheckSquare,
  MessageCircle,
  Loader2,
  ExternalLink,
  Chrome,
  Globe,
  Plug,
  Linkedin,
  Info,
  Bell,
  Trash2,
} from 'lucide-react';
import {
  INTEGRATION_SPECS,
  checkComposioStatus,
  connectComposioApp,
  disconnectComposioApp,
  getCustomConnectors,
  saveCustomConnector,
  deleteCustomConnector,
  type ComposioStatusResponse,
  type ServicePermissionSpec,
  type ConnectedAccount,
  type CustomConnector,
} from '../services/composioService';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useMonitoring } from '../context/MonitoringContext';
import ConnectorPermissionModal from './ConnectorPermissionModal';
import DisconnectConfirmationModal from './DisconnectConfirmationModal';

type CustomAuthChoice = 'browser' | 'api_key' | 'none';

interface ConnectorsManagerProps {
  initialOpenCustom?: boolean;
}

export default function ConnectorsManager({ initialOpenCustom = false }: ConnectorsManagerProps) {
  const { user } = useAuth();
  const { profile } = useOnboarding();
  const { enabled: monitoringEnabled, setEnabled: setMonitoringEnabled, monitors, addMonitor, removeMonitor } =
    useMonitoring();

  const [composioStatus, setComposioStatus] = useState<ComposioStatusResponse | null>(null);
  const [customConnectors, setCustomConnectors] = useState<CustomConnector[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Browser extension state
  const [extensionDetected, setExtensionDetected] = useState(profile.extensionInstalled || false);

  // Website Watch (zero-install URL monitoring)
  const [showWatchForm, setShowWatchForm] = useState(false);
  const [watchUrl, setWatchUrl] = useState('');
  const [watchGoal, setWatchGoal] = useState('');
  const [savingWatch, setSavingWatch] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);

  // 1-click connect state
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<{ serviceId: string; message: string } | null>(null);
  const [pendingRedirect, setPendingRedirect] = useState<{ serviceName: string; url: string } | null>(null);

  // Optional permissions viewer
  const [detailsService, setDetailsService] = useState<ServicePermissionSpec | null>(null);

  // Disconnect confirmation modal
  const [disconnectModalData, setDisconnectModalData] = useState<{
    isOpen: boolean;
    serviceName: string;
    accountIdentifier?: string;
    connectionId?: string;
    customConnectorId?: string;
  }>({ isOpen: false, serviceName: '' });

  // Ultra-simple inline "New connector" form (no technical Advanced jargon)
  const [showNewCustomForm, setShowNewCustomForm] = useState(initialOpenCustom);
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customAuthChoice, setCustomAuthChoice] = useState<CustomAuthChoice>('browser');
  const [customApiKey, setCustomApiKey] = useState('');
  const [savingCustom, setSavingCustom] = useState(false);
  const [customFeedback, setCustomFeedback] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [compStatus, customList] = await Promise.all([
        checkComposioStatus(),
        getCustomConnectors(),
      ]);
      setComposioStatus(compStatus);
      setCustomConnectors(customList);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
      setExtensionDetected(true);
    }
    const listener = (event: MessageEvent) => {
      if (event.data?.type === 'CLNCH_EXTENSION_PONG') {
        setExtensionDetected(true);
      }
    };
    window.addEventListener('message', listener);
    window.postMessage({ type: 'CLNCH_EXTENSION_PING' }, '*');
    return () => window.removeEventListener('message', listener);
  }, []);

  useEffect(() => {
    if (initialOpenCustom) {
      setShowNewCustomForm(true);
    }
  }, [initialOpenCustom]);

  const handleOneClickConnect = async (svc: ServicePermissionSpec) => {
    setConnectingId(svc.id);
    setConnectError(null);
    setPendingRedirect(null);

    try {
      const res = await connectComposioApp(svc.id);
      if (res.error) {
        setConnectError({ serviceId: svc.id, message: res.error });
        return;
      }

      if (res.redirectUrl) {
        const popup = window.open(res.redirectUrl, '_blank', 'noopener,noreferrer');
        if (!popup) {
          setPendingRedirect({ serviceName: svc.name, url: res.redirectUrl });
        }
        await loadData();
      } else {
        setConnectError({
          serviceId: svc.id,
          message: 'Could not start sign-in. Please try again.',
        });
      }
    } catch (err) {
      setConnectError({
        serviceId: svc.id,
        message: err instanceof Error ? err.message : 'Unable to start connection.',
      });
    } finally {
      setConnectingId(null);
    }
  };

  const handleAddWatchedSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = watchUrl.trim();
    if (!raw) {
      setWatchError('Paste a website link to monitor.');
      return;
    }

    let normalizedUrl = raw;
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }

    let siteName = normalizedUrl;
    try {
      siteName = new URL(normalizedUrl).hostname.replace(/^www\./, '');
    } catch {
      setWatchError('Enter a valid website address (for example, https://example.com/apply).');
      return;
    }

    setSavingWatch(true);
    setWatchError(null);
    try {
      if (!monitoringEnabled) {
        setMonitoringEnabled(true);
      }
      await addMonitor({
        name: siteName,
        url: normalizedUrl,
        goal: watchGoal.trim() || 'Notify me when applications open or deadlines change.',
        category: 'Opportunity',
        email: user?.email || undefined,
      });
      setWatchUrl('');
      setWatchGoal('');
      setShowWatchForm(false);
    } finally {
      setSavingWatch(false);
    }
  };

  const resetCustomForm = () => {
    setCustomName('');
    setCustomUrl('');
    setCustomAuthChoice('browser');
    setCustomApiKey('');
    setCustomFeedback(null);
    setShowNewCustomForm(false);
  };

  const handleAddCustomConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customUrl.trim()) {
      setCustomFeedback('Please enter both a name and website or server link.');
      return;
    }

    let normalizedUrl = customUrl.trim();
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }

    setSavingCustom(true);
    setCustomFeedback(null);
    try {
      const res = await saveCustomConnector({
        name: customName.trim(),
        type: 'mcp_sse',
        endpointUrl: normalizedUrl,
        authMethod: customAuthChoice === 'api_key' ? 'bearer' : 'none',
        credential: customAuthChoice === 'api_key' ? customApiKey.trim() || undefined : undefined,
      });
      if (res.error || !res.success) {
        setCustomFeedback(res.error || 'Could not add connector.');
        return;
      }

      if (customAuthChoice === 'browser') {
        const opened = window.open(normalizedUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          setPendingRedirect({ serviceName: customName.trim(), url: normalizedUrl });
        }
      }

      resetCustomForm();
      await loadData();
    } catch (err) {
      setCustomFeedback(err instanceof Error ? err.message : 'Failed to save connector.');
    } finally {
      setSavingCustom(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (disconnectModalData.connectionId) {
      await disconnectComposioApp(disconnectModalData.connectionId);
    } else if (disconnectModalData.customConnectorId) {
      await deleteCustomConnector(disconnectModalData.customConnectorId);
    }
    await loadData();
  };

  const renderServiceIcon = (svcId: string) => {
    switch (svcId) {
      case 'gmail':
        return <Mail className="w-4 h-4 text-red-500" />;
      case 'googlecalendar':
        return <Calendar className="w-4 h-4 text-blue-600" />;
      case 'googledocs':
        return <FileText className="w-4 h-4 text-blue-500" />;
      case 'github':
        return <Github className="w-4 h-4 text-charcoal" />;
      case 'notion':
        return <FileText className="w-4 h-4 text-charcoal" />;
      case 'linear':
        return <CheckSquare className="w-4 h-4 text-indigo-600" />;
      case 'slack':
        return <MessageCircle className="w-4 h-4 text-amber-600" />;
      case 'linkedin':
        return <Linkedin className="w-4 h-4 text-sky-700" />;
      default:
        return <Link2 className="w-4 h-4 text-slate" />;
    }
  };

  const connectedServiceMap = useMemo(() => {
    const map = new Map<string, ConnectedAccount[]>();
    if (composioStatus?.connectedAccounts) {
      for (const acc of composioStatus.connectedAccounts) {
        const appKey = acc.appName.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!map.has(appKey)) {
          map.set(appKey, []);
        }
        map.get(appKey)!.push(acc);
      }
    }
    return map;
  }, [composioStatus]);

  const allServices = Object.values(INTEGRATION_SPECS);

  const filteredServices = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return allServices;
    return allServices.filter(
      (svc) =>
        svc.name.toLowerCase().includes(q) ||
        svc.description.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q)
    );
  }, [allServices, searchQuery]);

  const connectedServices = useMemo(
    () => filteredServices.filter((svc) => connectedServiceMap.has(svc.id.toLowerCase())),
    [filteredServices, connectedServiceMap]
  );

  const availableServices = useMemo(
    () => filteredServices.filter((svc) => !connectedServiceMap.has(svc.id.toLowerCase())),
    [filteredServices, connectedServiceMap]
  );

  const filteredCustomConnectors = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return customConnectors;
    return customConnectors.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.endpointUrl.toLowerCase().includes(q)
    );
  }, [customConnectors, searchQuery]);

  const isComposioUnavailable = !loading && composioStatus?.configured === false;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center flex-shrink-0">
          <Plug className="w-4 h-4 text-rose-600" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-charcoal leading-tight">Integrations</h2>
          <p className="text-xs text-slate">Apps and websites your workspace can keep track of.</p>
        </div>
      </div>

      {/* Quiet non-technical notice only if server provider is genuinely unavailable */}
      {isComposioUnavailable && (
        <div className="p-3 bg-card-white border border-card-border rounded-xl text-xs text-slate">
          App connections are temporarily unavailable on this workspace. Try refreshing in a moment.
        </div>
      )}

      {/* Websites & Browser Section (designed for monitoring without technical friction) */}
      <section className="space-y-2">
        <p className="text-xs font-medium text-slate">Websites &amp; Browser</p>

        <div className="bg-card-white border border-card-border rounded-2xl divide-y divide-card-border/60 overflow-hidden">
          {/* 1. Watch a Webpage (zero install, works everywhere) */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
                  <Bell className="w-4 h-4 text-burnt-orange" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-charcoal">Watch a Website</span>
                    {monitors.length > 0 && (
                      <span className="text-[11px] font-medium text-emerald-700">
                        {monitors.length} watching
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate">
                    Paste any webpage link to watch for open applications, deadline changes, or updates.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowWatchForm(!showWatchForm);
                  setWatchError(null);
                }}
                className="px-3.5 py-1.5 rounded-full border border-card-border text-xs font-medium text-charcoal hover:bg-cream transition-colors flex-shrink-0 whitespace-nowrap"
              >
                {showWatchForm ? 'Close' : 'Add webpage'}
              </button>
            </div>

            {showWatchForm && (
              <form onSubmit={handleAddWatchedSite} className="pt-2 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={watchUrl}
                    onChange={(e) => setWatchUrl(e.target.value)}
                    placeholder="https://university.edu/fellowship"
                    className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2 text-xs text-charcoal placeholder:text-slate/60 focus:outline-none focus:ring-1 focus:ring-charcoal"
                  />
                  <input
                    type="text"
                    value={watchGoal}
                    onChange={(e) => setWatchGoal(e.target.value)}
                    placeholder="What should we watch for? (optional)"
                    className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2 text-xs text-charcoal placeholder:text-slate/60 focus:outline-none focus:ring-1 focus:ring-charcoal"
                  />
                </div>
                {watchError && <p className="text-xs text-red-600">{watchError}</p>}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWatchForm(false)}
                    className="px-3.5 py-1.5 rounded-full border border-card-border text-xs font-medium text-charcoal hover:bg-cream"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingWatch || !watchUrl.trim()}
                    className="px-4 py-1.5 rounded-full bg-charcoal text-white text-xs font-semibold hover:bg-charcoal/90 disabled:opacity-50"
                  >
                    {savingWatch ? 'Adding...' : 'Start watching'}
                  </button>
                </div>
              </form>
            )}

            {monitors.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {monitors.map((m) => (
                  <div
                    key={m.id}
                    className="px-3 py-2 bg-cream/60 border border-card-border/70 rounded-xl flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-charcoal truncate">{m.name}</p>
                      <p className="text-[11px] text-slate truncate">{m.url}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeMonitor(m.id)}
                      className="p-1.5 text-slate hover:text-red-600 rounded-lg transition-colors flex-shrink-0"
                      title="Stop watching"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Optional Chrome Browser Extension */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
                <Chrome className="w-4 h-4 text-amber-600" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-charcoal">Chrome</span>
                  <span className="text-[11px] font-medium text-emerald-700 inline-flex items-center gap-1">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        extensionDetected ? 'bg-emerald-600' : 'bg-slate/40'
                      }`}
                    />
                    {extensionDetected ? 'Connected' : 'Available'}
                  </span>
                </div>
                <p className="text-xs text-slate truncate">
                  Save pages directly from your browser while you browse. Stop anytime.
                </p>
              </div>
            </div>

            {extensionDetected ? (
              <button
                type="button"
                onClick={() => setExtensionDetected(false)}
                className="px-3.5 py-1.5 rounded-full border border-card-border text-xs font-medium text-charcoal hover:bg-cream transition-colors flex-shrink-0 whitespace-nowrap"
              >
                Disconnect
              </button>
            ) : (
              <a
                href="/extensions"
                className="px-3.5 py-1.5 rounded-full border border-card-border text-xs font-medium text-charcoal hover:bg-cream transition-colors flex-shrink-0 whitespace-nowrap"
              >
                Connect
              </a>
            )}
          </div>
        </div>
        <p className="text-[11px] text-slate/80">
          Website Watch works in any browser (Safari, Chrome, Edge, mobile) with nothing to install.
        </p>
      </section>

      {/* Search + Add Custom Connector */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search integrations"
            className="w-full bg-card-white border border-card-border rounded-xl pl-9 pr-3 py-2 text-xs text-charcoal placeholder:text-slate focus:outline-none focus:ring-1 focus:ring-charcoal"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowNewCustomForm(!showNewCustomForm)}
          className="px-4 py-2 bg-card-white hover:bg-cream border border-card-border rounded-xl text-xs font-semibold text-charcoal transition-colors flex-shrink-0 whitespace-nowrap"
        >
          Add custom connector
        </button>
      </div>

      {/* Inline "New connector" Card (zero technical jargon) */}
      {showNewCustomForm && (
        <section className="space-y-2">
          <p className="text-xs font-medium text-slate">New connector</p>
          <form
            onSubmit={handleAddCustomConnector}
            data-ph-mask="true"
            className="bg-card-white border border-card-border rounded-2xl p-5 space-y-4 ph-no-capture"
          >
            <div>
              <label className="block text-xs font-semibold text-charcoal mb-1.5">Name</label>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g. Scholarship Portal"
                className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2.5 text-xs text-charcoal placeholder:text-slate/60 focus:outline-none focus:ring-1 focus:ring-charcoal"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-charcoal mb-1.5">Link or URL</label>
              <input
                type="text"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="e.g. https://portal.example.com"
                className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2.5 text-xs text-charcoal placeholder:text-slate/60 focus:outline-none focus:ring-1 focus:ring-charcoal"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-charcoal">How to sign in</label>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'browser', label: 'Sign in with browser' },
                    { id: 'api_key', label: 'API key' },
                    { id: 'none', label: 'No sign-in needed' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCustomAuthChoice(opt.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                      customAuthChoice === opt.id
                        ? 'bg-charcoal text-white'
                        : 'bg-cream text-slate hover:text-charcoal border border-card-border'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {customAuthChoice === 'browser' && (
                <p className="text-[11px] text-slate">
                  You&apos;ll sign in through your browser after adding it.
                </p>
              )}

              {customAuthChoice === 'api_key' && (
                <input
                  type="password"
                  value={customApiKey}
                  onChange={(e) => setCustomApiKey(e.target.value)}
                  placeholder="Paste your key here..."
                  className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2 text-xs font-mono text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                />
              )}
            </div>

            {customFeedback && (
              <p className="text-xs font-medium text-red-600">{customFeedback}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetCustomForm}
                className="px-4 py-2 rounded-full border border-card-border text-xs font-semibold text-charcoal hover:bg-cream transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCustom || !customName.trim() || !customUrl.trim()}
                className="px-5 py-2 rounded-full bg-charcoal text-white text-xs font-semibold hover:bg-charcoal/90 transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {savingCustom ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>{savingCustom ? 'Adding...' : 'Add connector'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Popup blocker fallback */}
      {pendingRedirect && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 text-xs">
          <span className="text-emerald-900 font-medium">
            Finish signing in to {pendingRedirect.serviceName}:
          </span>
          <a
            href={pendingRedirect.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 text-white rounded-lg font-semibold hover:bg-emerald-800 whitespace-nowrap"
          >
            <span>Open Sign-In</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {/* Connected Section (Composio + Custom) */}
      {(connectedServices.length > 0 || filteredCustomConnectors.length > 0) && (
        <section className="space-y-2">
          <p className="text-xs font-medium text-slate">Connected</p>
          <div className="bg-card-white border border-card-border rounded-2xl divide-y divide-card-border/60 overflow-hidden">
            {connectedServices.map((svc) => {
              const accounts = connectedServiceMap.get(svc.id.toLowerCase()) || [];
              const isConnecting = connectingId === svc.id;
              return (
                <div key={svc.id} className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
                      {renderServiceIcon(svc.id)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-charcoal">{svc.name}</h3>
                      <p className="text-xs text-slate mt-0.5 leading-snug">{svc.subtitle}</p>
                    </div>
                  </div>

                  <div className="space-y-2 pl-0 sm:pl-11">
                    <div className="bg-cream/60 border border-card-border/80 rounded-xl divide-y divide-card-border/60 overflow-hidden">
                      {accounts.map((acc, idx) => {
                        const displayId =
                          acc.identifier || user?.email || `Account (${acc.id.slice(0, 8)})`;
                        return (
                          <div
                            key={acc.id || idx}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-charcoal text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
                                {displayId.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-charcoal truncate">
                                  {displayId}
                                </p>
                                <p className="text-[11px] text-slate flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 inline-block" />
                                  <span className="text-emerald-700 font-medium">Connected</span>
                                  {acc.createdAt && (
                                    <span>
                                      · since{' '}
                                      {new Date(acc.createdAt).toLocaleDateString([], {
                                        month: 'short',
                                        day: 'numeric',
                                      })}
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setDisconnectModalData({
                                  isOpen: true,
                                  serviceName: svc.name,
                                  accountIdentifier: displayId,
                                  connectionId: acc.id,
                                })
                              }
                              className="px-3 py-1 rounded-full border border-card-border bg-card-white text-xs font-medium text-charcoal hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors whitespace-nowrap"
                            >
                              Disconnect
                            </button>
                          </div>
                        );
                      })}

                      <button
                        type="button"
                        onClick={() => handleOneClickConnect(svc)}
                        disabled={isConnecting}
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-medium text-slate hover:text-charcoal hover:bg-cream transition-colors text-left"
                      >
                        <span className="w-7 h-7 rounded-full border border-dashed border-card-border flex items-center justify-center flex-shrink-0">
                          {isConnecting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Plus className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <span>Add another {svc.name} account</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredCustomConnectors.map((conn) => (
              <div key={conn.id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
                    <Globe className="w-4 h-4 text-burnt-orange" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-charcoal truncate">
                        {conn.name}
                      </span>
                      <span className="text-[11px] font-medium text-emerald-700 inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                        Connected
                      </span>
                    </div>
                    <p className="text-[11px] text-slate truncate">{conn.endpointUrl}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setDisconnectModalData({
                      isOpen: true,
                      serviceName: conn.name,
                      customConnectorId: conn.id,
                    })
                  }
                  className="px-3 py-1 rounded-full border border-card-border text-xs font-medium text-charcoal hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors flex-shrink-0 whitespace-nowrap"
                >
                  Disconnect
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Available Integrations */}
      <section className="space-y-2">
        <p className="text-xs font-medium text-slate">Available integrations</p>
        <div className="bg-card-white border border-card-border rounded-2xl divide-y divide-card-border/60 overflow-hidden">
          {availableServices.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate">
              {searchQuery ? 'No integrations match your search.' : 'All listed integrations are connected.'}
            </div>
          ) : (
            availableServices.map((svc) => {
              const isConnecting = connectingId === svc.id;
              const rowError = connectError?.serviceId === svc.id ? connectError.message : null;
              return (
                <div key={svc.id} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-cream border border-card-border flex items-center justify-center flex-shrink-0 mt-0.5">
                        {renderServiceIcon(svc.id)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-charcoal">{svc.name}</h3>
                        <p className="text-xs text-slate line-clamp-2 leading-snug mt-0.5">
                          {svc.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => setDetailsService(svc)}
                        title={`Permissions for ${svc.name}`}
                        aria-label={`Permissions for ${svc.name}`}
                        className="p-1.5 rounded-full text-slate/70 hover:text-charcoal hover:bg-cream transition-colors"
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOneClickConnect(svc)}
                        disabled={isConnecting}
                        className="px-4 py-1.5 rounded-full bg-charcoal text-white hover:bg-charcoal/90 text-xs font-semibold transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {isConnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        <span>{isConnecting ? 'Connecting...' : 'Connect'}</span>
                      </button>
                    </div>
                  </div>
                  {rowError && (
                    <p className="text-[11px] text-red-600 pl-11">{rowError}</p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      <ConnectorPermissionModal
        isOpen={Boolean(detailsService)}
        service={detailsService}
        onClose={() => setDetailsService(null)}
        onSuccess={loadData}
      />

      <DisconnectConfirmationModal
        isOpen={disconnectModalData.isOpen}
        serviceName={disconnectModalData.serviceName}
        accountIdentifier={disconnectModalData.accountIdentifier}
        onClose={() => setDisconnectModalData({ isOpen: false, serviceName: '' })}
        onConfirm={handleConfirmDisconnect}
      />
    </div>
  );
}
