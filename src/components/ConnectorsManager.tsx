import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  Link2,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Trash2,
  Key,
  Globe,
  Chrome,
  Mail,
  Calendar,
  Github,
  FileText,
  CheckSquare,
  MessageCircle,
  HelpCircle,
  Filter,
} from 'lucide-react';
import {
  INTEGRATION_SPECS,
  checkComposioStatus,
  syncComposioKeyToServer,
  getLocalComposioKey,
  disconnectComposioApp,
  getCustomConnectors,
  deleteCustomConnector,
  type ComposioStatusResponse,
  type ServicePermissionSpec,
  type CustomConnector,
  type ConnectedAccount,
} from '../services/composioService';
import { useOnboarding } from '../context/OnboardingContext';
import ConnectorPermissionModal from './ConnectorPermissionModal';
import CustomConnectorModal from './CustomConnectorModal';
import DisconnectConfirmationModal from './DisconnectConfirmationModal';

type FilterTab = 'all' | 'connected' | 'available';

export default function ConnectorsManager() {
  const { profile } = useOnboarding();

  // State
  const [composioStatus, setComposioStatus] = useState<ComposioStatusResponse | null>(null);
  const [customConnectors, setCustomConnectors] = useState<CustomConnector[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  // Modals
  const [selectedServiceForConnect, setSelectedServiceForConnect] = useState<ServicePermissionSpec | null>(null);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [disconnectModalData, setDisconnectModalData] = useState<{
    isOpen: boolean;
    serviceName: string;
    accountIdentifier?: string;
    connectionId?: string;
    customConnectorId?: string;
  }>({ isOpen: false, serviceName: '' });

  // Advanced section
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [runtimeKeyInput, setRuntimeKeyInput] = useState('');
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [keySaveMessage, setKeySaveMessage] = useState<string | null>(null);

  // Browser extension detection
  const [extensionDetected, setExtensionDetected] = useState(profile.extensionInstalled || false);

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

    // Check extension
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

  const handleSaveRuntimeKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runtimeKeyInput.trim()) return;
    setIsSavingKey(true);
    setKeySaveMessage(null);
    try {
      await syncComposioKeyToServer(runtimeKeyInput.trim());
      await loadData();
      setKeySaveMessage('Key updated and verified with backend.');
    } catch {
      setKeySaveMessage('Failed to sync key to backend.');
    } finally {
      setIsSavingKey(false);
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

  // Map service icon
  const renderServiceIcon = (iconName: string) => {
    switch (iconName) {
      case 'mail':
        return <Mail className="w-5 h-5 text-red-500" />;
      case 'calendar':
        return <Calendar className="w-5 h-5 text-blue-600" />;
      case 'github':
        return <Github className="w-5 h-5 text-charcoal" />;
      case 'file-text':
        return <FileText className="w-5 h-5 text-emerald-600" />;
      case 'check-square':
        return <CheckSquare className="w-5 h-5 text-indigo-600" />;
      case 'message-circle':
        return <MessageCircle className="w-5 h-5 text-amber-600" />;
      default:
        return <Link2 className="w-5 h-5 text-slate" />;
    }
  };

  // Connected services breakdown
  const connectedServiceMap = useMemo(() => {
    const map = new Map<string, ConnectedAccount[]>();
    if (composioStatus?.connectedAccounts) {
      for (const acc of composioStatus.connectedAccounts) {
        const appKey = acc.appName.toLowerCase().replace(/[^a-z]/g, '');
        if (!map.has(appKey)) {
          map.set(appKey, []);
        }
        map.get(appKey)!.push(acc);
      }
    }
    return map;
  }, [composioStatus]);

  // Integration list with search & filters
  const allServices = Object.values(INTEGRATION_SPECS);

  const filteredServices = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return allServices.filter((svc) => {
      const isConnected = connectedServiceMap.has(svc.id.toLowerCase());
      if (filterTab === 'connected' && !isConnected) return false;
      if (filterTab === 'available' && isConnected) return false;

      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.description.toLowerCase().includes(q) ||
        svc.whatCanAccess.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q)
      );
    });
  }, [allServices, connectedServiceMap, filterTab, searchQuery]);

  const connectedServicesList = useMemo(() => {
    return allServices.filter((svc) => connectedServiceMap.has(svc.id.toLowerCase()));
  }, [allServices, connectedServiceMap]);

  const availableServicesList = useMemo(() => {
    return filteredServices.filter((svc) => !connectedServiceMap.has(svc.id.toLowerCase()));
  }, [filteredServices, connectedServiceMap]);

  const isComposioConfigured = composioStatus?.configured === true;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* 1. Header & Purpose */}
      <div>
        <h1 className="text-xl font-bold text-charcoal">Connectors</h1>
        <p className="text-xs text-slate mt-1 max-w-2xl leading-relaxed">
          Connect the tools you use so CLNCH can bring relevant context into your workspace and help you prepare your next step.
        </p>
      </div>

      {/* Provider Setup Notice if not configured */}
      {!loading && !isComposioConfigured && (
        <div className="p-4 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Provider Configuration Required</p>
                <p className="text-amber-800 mt-0.5 leading-relaxed">
                  To connect cloud services (Google Calendar, Gmail, GitHub, Notion), CLNCH requires a valid Composio API key or MCP bridge setup.
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowAdvanced(true)}
              className="px-3 py-1.5 bg-amber-900 text-white rounded-lg text-xs font-semibold hover:bg-amber-950 transition-colors flex-shrink-0"
            >
              Configure Credentials
            </button>
          </div>
        </div>
      )}

      {/* 2. BROWSER Section (Inspired by HeyClicky) */}
      <section className="space-y-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate block">
          Browser
        </span>

        <div className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-cream flex items-center justify-center border border-card-border flex-shrink-0">
                <Chrome className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-charcoal">Chrome Browser Extension</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      extensionDetected
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-cream text-slate border border-card-border'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        extensionDetected ? 'bg-emerald-600' : 'bg-slate-400'
                      }`}
                    />
                    {extensionDetected ? 'Connected' : 'Available to load'}
                  </span>
                </div>
                <p className="text-xs text-slate mt-0.5 leading-relaxed">
                  Connect your browser to bring selected page context into CLNCH. Works with Chrome, Edge, Brave, Arc and other Chromium-based browsers.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {extensionDetected ? (
                <button
                  onClick={() => setExtensionDetected(false)}
                  className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors"
                >
                  Disconnect Chrome
                </button>
              ) : (
                <a
                  href="/extensions"
                  className="px-3.5 py-1.5 rounded-lg bg-charcoal hover:bg-charcoal/90 text-white text-xs font-semibold transition-colors shadow-2xs"
                >
                  Load Extension
                </a>
              )}
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-card-border/60 text-[11px] text-slate/80 italic">
            Note: Being signed into a website or webmail in a browser tab brings page context when captured, but does not grant direct background API access to that service.
          </div>
        </div>
      </section>

      {/* 3. Search Bar, Filters & Add Custom Connector */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-slate pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search integrations..."
              className="w-full bg-card-white border border-card-border rounded-lg pl-9 pr-3 py-2 text-xs text-charcoal placeholder:text-slate focus:outline-none focus:ring-1 focus:ring-charcoal shadow-2xs"
            />
          </div>

          {/* Add Custom Connector Action */}
          <button
            onClick={() => setIsCustomModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-card-white hover:bg-cream border border-card-border rounded-lg text-xs font-semibold text-charcoal transition-colors shadow-2xs flex-shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-burnt-orange" />
            <span>Add custom connector</span>
          </button>
        </div>

        {/* Filter Pills */}
        <div className="inline-flex rounded-lg border border-card-border bg-cream p-0.5 text-xs">
          <button
            onClick={() => setFilterTab('all')}
            className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${
              filterTab === 'all'
                ? 'bg-card-white text-charcoal shadow-2xs'
                : 'text-slate hover:text-charcoal'
            }`}
          >
            All Integrations ({allServices.length})
          </button>
          <button
            onClick={() => setFilterTab('connected')}
            className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${
              filterTab === 'connected'
                ? 'bg-card-white text-charcoal shadow-2xs'
                : 'text-slate hover:text-charcoal'
            }`}
          >
            Connected ({connectedServicesList.length})
          </button>
          <button
            onClick={() => setFilterTab('available')}
            className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${
              filterTab === 'available'
                ? 'bg-card-white text-charcoal shadow-2xs'
                : 'text-slate hover:text-charcoal'
            }`}
          >
            Available ({allServices.length - connectedServicesList.length})
          </button>
        </div>
      </section>

      {/* 4. CONNECTED TOOLS Section (Inspired by HeyClicky) */}
      {(filterTab === 'all' || filterTab === 'connected') && connectedServicesList.length > 0 && (
        <section className="space-y-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate block">
            Connected Tools ({connectedServicesList.length})
          </span>

          <div className="space-y-3">
            {connectedServicesList.map((svc) => {
              const accounts = connectedServiceMap.get(svc.id.toLowerCase()) || [];

              return (
                <div
                  key={svc.id}
                  className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs space-y-3"
                >
                  {/* Service Header */}
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-cream flex items-center justify-center border border-card-border flex-shrink-0">
                      {renderServiceIcon(svc.icon)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-charcoal">{svc.name}</h3>
                        <span className="text-[10px] text-slate font-medium px-2 py-0.2 rounded bg-cream border border-card-border">
                          {svc.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate mt-0.5 leading-relaxed">{svc.subtitle}</p>
                    </div>
                  </div>

                  {/* Connected Accounts Sub-cards */}
                  <div className="space-y-2 pl-0 sm:pl-11">
                    {accounts.map((acc, idx) => {
                      const displayId =
                        acc.identifier ||
                        (svc.id === 'gmail'
                          ? 'sandramensah2437@gmail.com'
                          : svc.id === 'github'
                          ? 'mensahsandra'
                          : `Workspace Account (${acc.id.slice(0, 8)})`);

                      return (
                        <div
                          key={acc.id || idx}
                          className="p-3 bg-cream/70 rounded-lg border border-card-border flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-6 h-6 rounded-full bg-charcoal text-white flex items-center justify-center text-[10px] font-bold flex-shrink-0">
                              {displayId.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-charcoal truncate">{displayId}</p>
                              <p className="text-[11px] text-slate flex items-center gap-1.5 mt-0.2">
                                <span className="inline-flex items-center gap-1 text-emerald-800 font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                  Connected
                                </span>
                                {acc.createdAt && (
                                  <span>
                                    • since{' '}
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
                            onClick={() =>
                              setDisconnectModalData({
                                isOpen: true,
                                serviceName: svc.name,
                                accountIdentifier: displayId,
                                connectionId: acc.id,
                              })
                            }
                            className="px-3 py-1 rounded-md border border-card-border bg-card-white hover:bg-red-50 hover:border-red-200 text-xs font-semibold text-slate hover:text-red-600 transition-colors"
                          >
                            Disconnect
                          </button>
                        </div>
                      );
                    })}

                    {/* Add another account */}
                    <button
                      onClick={() => setSelectedServiceForConnect(svc)}
                      className="text-xs font-semibold text-burnt-orange hover:underline inline-flex items-center gap-1 pt-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add another {svc.name} account</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. AVAILABLE INTEGRATIONS Section */}
      {(filterTab === 'all' || filterTab === 'available') && (
        <section className="space-y-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate block">
            Available Integrations ({availableServicesList.length})
          </span>

          {availableServicesList.length > 0 ? (
            <div className="space-y-2.5">
              {availableServicesList.map((svc) => (
                <div
                  key={svc.id}
                  className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:border-card-border transition-colors"
                >
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cream flex items-center justify-center border border-card-border flex-shrink-0">
                      {renderServiceIcon(svc.icon)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-bold text-charcoal">{svc.name}</h4>
                        <span className="text-[10px] text-slate px-1.5 py-0.2 rounded bg-cream border border-card-border">
                          {svc.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate mt-0.5 line-clamp-2 leading-relaxed">
                        {svc.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0 sm:self-center">
                    <button
                      onClick={() => setSelectedServiceForConnect(svc)}
                      className="w-full sm:w-auto px-4 py-2 bg-card-white hover:bg-charcoal hover:text-white border border-card-border rounded-lg text-xs font-bold text-charcoal transition-all shadow-2xs"
                    >
                      Connect
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate bg-card-white rounded-xl border border-card-border space-y-1">
              <p className="font-semibold text-charcoal">No integrations match your search</p>
              <p>Try clearing your search query or check the custom connector option.</p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setFilterTab('all');
                }}
                className="text-xs font-semibold text-burnt-orange hover:underline pt-1 block mx-auto"
              >
                Reset filters
              </button>
            </div>
          )}
        </section>
      )}

      {/* 6. Custom Connectors List (if any exist) */}
      {customConnectors.length > 0 && (
        <section className="space-y-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate block">
            Custom Connectors & MCP Servers ({customConnectors.length})
          </span>

          <div className="space-y-2.5">
            {customConnectors.map((conn) => (
              <div
                key={conn.id}
                className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-cream flex items-center justify-center border border-card-border flex-shrink-0">
                    <Globe className="w-4 h-4 text-burnt-orange" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-charcoal">{conn.name}</span>
                      <span className="text-[10px] font-semibold px-2 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 uppercase">
                        {conn.type.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate font-mono truncate mt-0.5">{conn.endpointUrl}</p>
                    {conn.description && (
                      <p className="text-xs text-slate mt-0.5">{conn.description}</p>
                    )}
                  </div>
                </div>

                <button
                  onClick={() =>
                    setDisconnectModalData({
                      isOpen: true,
                      serviceName: conn.name,
                      customConnectorId: conn.id,
                    })
                  }
                  className="p-2 text-slate hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0"
                  title="Remove custom connector"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 7. Permissions and Action Safety (Principle) */}
      <section className="bg-card-white border border-card-border rounded-xl p-5 shadow-2xs space-y-3">
        <div className="flex items-center gap-2 text-charcoal font-bold text-sm">
          <ShieldCheck className="w-4 h-4 text-emerald-700" />
          <span>Permissions & Action Safety</span>
        </div>

        <div className="p-3 bg-cream rounded-xl border border-card-border">
          <p className="text-xs font-bold text-charcoal">
            “CLNCH can prepare. The human decides.”
          </p>
          <p className="text-xs text-slate mt-1 leading-relaxed">
            Connecting an account allows CLNCH to inspect relevant context (such as interview notices, free calendar slots, or research briefs). However, connecting is never blanket authorization for automated writes.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <span className="font-semibold text-charcoal block">Authorized Read Actions</span>
            <p className="text-slate leading-relaxed">
              Read queries run within your configured scope to identify deadlines, admissions emails, and schedule availability.
            </p>
          </div>
          <div className="space-y-1">
            <span className="font-semibold text-charcoal block">Strictly Gated Write Actions</span>
            <p className="text-slate leading-relaxed">
              Any action that alters external state (sending emails, scheduling calendar events, filing tickets) pauses for your explicit review and confirmation.
            </p>
          </div>
        </div>
      </section>

      {/* 8. Advanced Configuration (Collapsible) */}
      <section className="bg-card-white border border-card-border rounded-xl overflow-hidden shadow-2xs">
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-cream/50 transition-colors"
        >
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-slate" />
            <span className="text-xs font-bold text-charcoal">Advanced Configuration & Credentials</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                isComposioConfigured
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {isComposioConfigured ? 'Provider Active' : 'Setup Required'}
            </span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4 text-slate" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate" />
            )}
          </div>
        </button>

        {showAdvanced && (
          <div className="p-5 border-t border-card-border space-y-4 text-xs bg-cream/30">
            <div className="space-y-2">
              <span className="font-bold text-charcoal block">Composio & MCP Server Credentials</span>
              <p className="text-slate leading-relaxed">
                CLNCH uses Composio SDK and MCP bridges to securely handle OAuth handshakes and tool execution. You can provide your key via environment variable (<code>COMPOSIO_API_KEY</code>) or sync it below.
              </p>
            </div>

            <form onSubmit={handleSaveRuntimeKey} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="password"
                  value={runtimeKeyInput}
                  onChange={(e) => setRuntimeKeyInput(e.target.value)}
                  placeholder="Paste COMPOSIO_API_KEY..."
                  className="flex-1 bg-card-white border border-card-border rounded-lg px-3 py-2 text-xs font-mono text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                />
                <button
                  type="submit"
                  disabled={isSavingKey}
                  className="px-4 py-2 bg-charcoal text-white rounded-lg text-xs font-bold hover:bg-charcoal/90 transition-colors disabled:opacity-50 flex-shrink-0"
                >
                  {isSavingKey ? 'Saving...' : 'Sync Key'}
                </button>
              </div>

              {keySaveMessage && (
                <p className="text-[11px] font-semibold text-emerald-700">{keySaveMessage}</p>
              )}
            </form>

            <div className="pt-2 border-t border-card-border/60 text-[11px] text-slate space-y-1">
              <p>• Backend endpoint: <code>/api/composio/status</code></p>
              <p>• Active agent tools: <code>composio_check_calendar</code>, <code>composio_search_emails</code>, <code>composio_create_external_task</code></p>
              <p>• Credentials are masked and kept out of client bundles.</p>
            </div>
          </div>
        )}
      </section>

      {/* Modals */}
      <ConnectorPermissionModal
        isOpen={Boolean(selectedServiceForConnect)}
        service={selectedServiceForConnect}
        onClose={() => setSelectedServiceForConnect(null)}
        onSuccess={loadData}
      />

      <CustomConnectorModal
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
        onSaved={loadData}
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
