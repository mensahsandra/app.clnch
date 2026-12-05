import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  Link2,
  AlertCircle,
  Key,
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
  ChevronRight,
  ChevronDown,
  Plug,
  Linkedin,
  Info,
} from 'lucide-react';
import {
  INTEGRATION_SPECS,
  checkComposioStatus,
  syncComposioKeyToServer,
  getLocalComposioKey,
  connectComposioApp,
  disconnectComposioApp,
  getCustomConnectors,
  saveCustomConnector,
  testCustomConnector,
  deleteCustomConnector,
  type ComposioStatusResponse,
  type ServicePermissionSpec,
  type ConnectedAccount,
  type CustomConnector,
} from '../services/composioService';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import ConnectorPermissionModal from './ConnectorPermissionModal';
import DisconnectConfirmationModal from './DisconnectConfirmationModal';

type CustomAuthChoice = 'browser' | 'api_key' | 'none';

interface ConnectorsManagerProps {
  initialOpenCustom?: boolean;
}

export default function ConnectorsManager({ initialOpenCustom = false }: ConnectorsManagerProps) {
  const { user } = useAuth();
  const { profile } = useOnboarding();

  const [composioStatus, setComposioStatus] = useState<ComposioStatusResponse | null>(null);
  const [customConnectors, setCustomConnectors] = useState<CustomConnector[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Browser extension state
  const [extensionDetected, setExtensionDetected] = useState(profile.extensionInstalled || false);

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

  // Composio API key inline setup
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [runtimeKeyInput, setRuntimeKeyInput] = useState('');
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [keySaveMessage, setKeySaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Simple inline "New connector" form (matches reference UI)
  const [showNewCustomForm, setShowNewCustomForm] = useState(initialOpenCustom);
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customAuthChoice, setCustomAuthChoice] = useState<CustomAuthChoice>('browser');
  const [customApiKey, setCustomApiKey] = useState('');
  const [showCustomAdvanced, setShowCustomAdvanced] = useState(false);
  const [customType, setCustomType] = useState<CustomConnector['type']>('mcp_sse');
  const [customHeaderStyle, setCustomHeaderStyle] = useState<'bearer' | 'api_key_header' | 'basic'>('bearer');
  const [savingCustom, setSavingCustom] = useState(false);
  const [testingCustom, setTestingCustom] = useState(false);
  const [customFeedback, setCustomFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [compStatus, customList] = await Promise.all([
        checkComposioStatus(),
        getCustomConnectors(),
      ]);
      setComposioStatus(compStatus);
      setCustomConnectors(customList);
      if (!runtimeKeyInput) {
        setRuntimeKeyInput(getLocalComposioKey());
      }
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
        if (res.error.toLowerCase().includes('api key')) {
          setShowKeyForm(true);
        }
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
          message: 'No authorization URL was returned by Composio.',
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

  const handleSaveRuntimeKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runtimeKeyInput.trim()) return;
    setIsSavingKey(true);
    setKeySaveMessage(null);
    try {
      const ok = await syncComposioKeyToServer(runtimeKeyInput.trim());
      const nextStatus = await checkComposioStatus();
      setComposioStatus(nextStatus);
      if (ok && nextStatus.configured) {
        setKeySaveMessage({ ok: true, text: 'Composio key verified.' });
        setShowKeyForm(false);
      } else {
        setKeySaveMessage({ ok: false, text: nextStatus.message || 'Key could not be verified.' });
      }
    } catch {
      setKeySaveMessage({ ok: false, text: 'Failed to verify Composio key.' });
    } finally {
      setIsSavingKey(false);
    }
  };

  const resetCustomForm = () => {
    setCustomName('');
    setCustomUrl('');
    setCustomAuthChoice('browser');
    setCustomApiKey('');
    setShowCustomAdvanced(false);
    setCustomType('mcp_sse');
    setCustomHeaderStyle('bearer');
    setCustomFeedback(null);
    setShowNewCustomForm(false);
  };

  const resolvedAuthMethod = (): CustomConnector['authMethod'] => {
    if (customAuthChoice === 'api_key') return customHeaderStyle;
    return 'none';
  };

  const handleTestCustom = async () => {
    if (!customUrl.trim()) {
      setCustomFeedback({ ok: false, text: 'Enter a server URL first.' });
      return;
    }
    setTestingCustom(true);
    setCustomFeedback(null);
    try {
      const res = await testCustomConnector({
        endpointUrl: customUrl.trim(),
        type: customType,
        authMethod: resolvedAuthMethod(),
        credential: customAuthChoice === 'api_key' ? customApiKey.trim() || undefined : undefined,
      });
      setCustomFeedback({ ok: res.success, text: res.message });
    } finally {
      setTestingCustom(false);
    }
  };

  const handleAddCustomConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customUrl.trim()) {
      setCustomFeedback({ ok: false, text: 'Name and Server URL are required.' });
      return;
    }

    setSavingCustom(true);
    setCustomFeedback(null);
    try {
      const res = await saveCustomConnector({
        name: customName.trim(),
        type: customType,
        endpointUrl: customUrl.trim(),
        authMethod: resolvedAuthMethod(),
        credential: customAuthChoice === 'api_key' ? customApiKey.trim() || undefined : undefined,
      });
      if (res.error || !res.success) {
        setCustomFeedback({ ok: false, text: res.error || 'Could not add connector.' });
        return;
      }

      if (customAuthChoice === 'browser') {
        const opened = window.open(customUrl.trim(), '_blank', 'noopener,noreferrer');
        if (!opened) {
          setPendingRedirect({ serviceName: customName.trim(), url: customUrl.trim() });
        }
      }

      resetCustomForm();
      await loadData();
    } catch (err) {
      setCustomFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save connector.',
      });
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

  const isComposioConfigured = composioStatus?.configured === true;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center flex-shrink-0">
            <Plug className="w-4 h-4 text-rose-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-charcoal leading-tight">Integrations</h2>
            <p className="text-xs text-slate">Apps your workspace can reach into.</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowKeyForm(!showKeyForm)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate hover:text-charcoal transition-colors whitespace-nowrap"
        >
          <Key className="w-3.5 h-3.5" />
          <span>{isComposioConfigured ? 'Composio key active' : 'Set Composio key'}</span>
        </button>
      </div>

      {/* Inline Composio API key setup if needed */}
      {(!loading && !isComposioConfigured) || showKeyForm ? (
        <form
          onSubmit={handleSaveRuntimeKey}
          data-ph-mask="true"
          className="p-3.5 bg-card-white border border-card-border rounded-xl space-y-2.5 ph-no-capture"
        >
          <div className="flex items-start gap-2 text-xs text-charcoal">
            <AlertCircle className="w-4 h-4 text-burnt-orange flex-shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {isComposioConfigured
                  ? 'Update Composio API Key'
                  : 'Composio API key needed to connect apps'}
              </p>
              {!isComposioConfigured && composioStatus?.message && (
                <p className="text-[11px] text-slate mt-0.5">{composioStatus.message}</p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={runtimeKeyInput}
              onChange={(e) => setRuntimeKeyInput(e.target.value)}
              placeholder="Paste your Composio API key..."
              className="flex-1 bg-cream border border-card-border rounded-lg px-3 py-1.5 text-xs font-mono text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
            />
            <button
              type="submit"
              disabled={isSavingKey || !runtimeKeyInput.trim()}
              className="px-4 py-1.5 bg-charcoal text-white rounded-lg text-xs font-semibold hover:bg-charcoal/90 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {isSavingKey ? 'Verifying...' : 'Save Key'}
            </button>
          </div>

          {keySaveMessage && (
            <p className={`text-[11px] font-medium ${keySaveMessage.ok ? 'text-emerald-700' : 'text-red-600'}`}>
              {keySaveMessage.text}
            </p>
          )}
        </form>
      ) : null}

      {/* Browser Section */}
      <section className="space-y-1.5">
        <p className="text-xs font-medium text-slate">Browser</p>
        <div className="bg-card-white border border-card-border rounded-xl px-4 py-3.5 flex items-center justify-between gap-3">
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
                CLNCH can work in the sites you&apos;re signed into. Stop it anytime from the toolbar.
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
        <p className="text-[11px] text-slate/80">
          Works with Chrome, Edge, Brave, Arc and other Chromium-based browsers.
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

      {/* Inline "New connector" Card (matches clean reference) */}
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
                placeholder="e.g. Meta Ads"
                className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2.5 text-xs text-charcoal placeholder:text-slate/60 focus:outline-none focus:ring-1 focus:ring-charcoal"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-charcoal mb-1.5">Server URL</label>
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="e.g. https://mcp.example.com/mcp"
                className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2.5 text-xs font-mono text-charcoal placeholder:text-slate/60 focus:outline-none focus:ring-1 focus:ring-charcoal"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-charcoal">Authentication</label>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'browser', label: 'Sign in with browser' },
                    { id: 'api_key', label: 'API key' },
                    { id: 'none', label: 'None' },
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
                  placeholder="Paste API key or bearer token..."
                  className="w-full bg-cream border border-card-border rounded-xl px-3.5 py-2 text-xs font-mono text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                />
              )}
            </div>

            {/* Subtle Collapsed Advanced Toggle */}
            <div>
              <button
                type="button"
                onClick={() => setShowCustomAdvanced(!showCustomAdvanced)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate hover:text-charcoal transition-colors"
              >
                {showCustomAdvanced ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Advanced</span>
              </button>

              {showCustomAdvanced && (
                <div className="mt-3 pt-3 border-t border-card-border/60 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-medium text-slate mb-1">
                      Protocol
                    </label>
                    <select
                      value={customType}
                      onChange={(e) => setCustomType(e.target.value as CustomConnector['type'])}
                      className="w-full bg-cream border border-card-border rounded-lg px-2.5 py-1.5 text-xs text-charcoal"
                    >
                      <option value="mcp_sse">MCP Server (HTTP / SSE)</option>
                      <option value="rest_api">REST API</option>
                    </select>
                  </div>

                  {customAuthChoice === 'api_key' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate mb-1">
                        Header format
                      </label>
                      <select
                        value={customHeaderStyle}
                        onChange={(e) =>
                          setCustomHeaderStyle(
                            e.target.value as 'bearer' | 'api_key_header' | 'basic'
                          )
                        }
                        className="w-full bg-cream border border-card-border rounded-lg px-2.5 py-1.5 text-xs text-charcoal"
                      >
                        <option value="bearer">Bearer Token</option>
                        <option value="api_key_header">X-API-Key Header</option>
                        <option value="basic">HTTP Basic</option>
                      </select>
                    </div>
                  )}

                  <div className="sm:col-span-2 flex items-center justify-between">
                    <span className="text-[11px] text-slate">
                      Optional endpoint reachability check before saving.
                    </span>
                    <button
                      type="button"
                      onClick={handleTestCustom}
                      disabled={testingCustom || !customUrl.trim()}
                      className="text-xs font-semibold text-burnt-orange hover:underline disabled:opacity-50"
                    >
                      {testingCustom ? 'Checking...' : 'Test connection'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {customFeedback && (
              <p className={`text-xs font-medium ${customFeedback.ok ? 'text-emerald-700' : 'text-red-600'}`}>
                {customFeedback.text}
              </p>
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
                    <p className="text-[11px] text-slate font-mono truncate">{conn.endpointUrl}</p>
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
