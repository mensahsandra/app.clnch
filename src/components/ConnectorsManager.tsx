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
  Info,
  ExternalLink,
  Check,
} from 'lucide-react';
import {
  INTEGRATION_SPECS,
  checkComposioStatus,
  syncComposioKeyToServer,
  getLocalComposioKey,
  connectComposioApp,
  disconnectComposioApp,
  type ComposioStatusResponse,
  type ServicePermissionSpec,
  type ConnectedAccount,
} from '../services/composioService';
import { useAuth } from '../context/AuthContext';
import ConnectorPermissionModal from './ConnectorPermissionModal';
import DisconnectConfirmationModal from './DisconnectConfirmationModal';

type FilterTab = 'all' | 'connected' | 'available';

export default function ConnectorsManager() {
  const { user } = useAuth();

  const [composioStatus, setComposioStatus] = useState<ComposioStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  // 1-click connect state per service
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<{ serviceId: string; message: string } | null>(null);
  const [pendingRedirect, setPendingRedirect] = useState<{ serviceName: string; url: string } | null>(null);

  // Optional details modal (only opened when user clicks the subtle info button)
  const [detailsService, setDetailsService] = useState<ServicePermissionSpec | null>(null);

  // Disconnect confirmation
  const [disconnectModalData, setDisconnectModalData] = useState<{
    isOpen: boolean;
    serviceName: string;
    accountIdentifier?: string;
    connectionId?: string;
  }>({ isOpen: false, serviceName: '' });

  // Composio API key inline setup (shown only when needed or requested)
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [runtimeKeyInput, setRuntimeKeyInput] = useState('');
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [keySaveMessage, setKeySaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const compStatus = await checkComposioStatus();
      setComposioStatus(compStatus);
      if (!runtimeKeyInput) {
        setRuntimeKeyInput(getLocalComposioKey());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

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
        setKeySaveMessage({ ok: true, text: 'Composio key verified. You can connect any app in one click.' });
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

  const handleConfirmDisconnect = async () => {
    if (disconnectModalData.connectionId) {
      await disconnectComposioApp(disconnectModalData.connectionId);
    }
    await loadData();
  };

  const renderServiceIcon = (iconName: string) => {
    switch (iconName) {
      case 'mail':
        return <Mail className="w-4 h-4 text-red-500" />;
      case 'calendar':
        return <Calendar className="w-4 h-4 text-blue-600" />;
      case 'github':
        return <Github className="w-4 h-4 text-charcoal" />;
      case 'file-text':
        return <FileText className="w-4 h-4 text-emerald-600" />;
      case 'check-square':
        return <CheckSquare className="w-4 h-4 text-indigo-600" />;
      case 'message-circle':
        return <MessageCircle className="w-4 h-4 text-amber-600" />;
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
    return allServices.filter((svc) => {
      const isConnected = connectedServiceMap.has(svc.id.toLowerCase());
      if (filterTab === 'connected' && !isConnected) return false;
      if (filterTab === 'available' && isConnected) return false;
      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.description.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q)
      );
    });
  }, [allServices, connectedServiceMap, filterTab, searchQuery]);

  const connectedCount = allServices.filter((svc) =>
    connectedServiceMap.has(svc.id.toLowerCase())
  ).length;
  const isComposioConfigured = composioStatus?.configured === true;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-charcoal">Connected Apps</h2>
          <p className="text-xs text-slate mt-0.5">
            One-click sign in powered by Composio. Write actions always wait for your approval.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowKeyForm(!showKeyForm)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate hover:text-charcoal transition-colors self-start sm:self-center whitespace-nowrap"
        >
          <Key className="w-3.5 h-3.5" />
          <span>{isComposioConfigured ? 'Composio key active' : 'Set Composio key'}</span>
        </button>
      </div>

      {/* Compact inline Composio key banner when unconfigured or toggled */}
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
                {isComposioConfigured ? 'Update Composio API Key' : 'Composio API key needed for 1-click OAuth'}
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

      {/* Fallback link if browser blocked popup */}
      {pendingRedirect && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 text-xs">
          <span className="text-emerald-900 font-medium">
            Finish connecting {pendingRedirect.serviceName} in Composio:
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

      {/* Search & concise filter bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter apps..."
            className="w-full bg-card-white border border-card-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate focus:outline-none focus:ring-1 focus:ring-charcoal"
          />
        </div>

        <div className="inline-flex rounded-lg border border-card-border bg-cream p-0.5 text-xs self-start">
          {(
            [
              { id: 'all', label: `All (${allServices.length})` },
              { id: 'connected', label: `Connected (${connectedCount})` },
              { id: 'available', label: `Available (${allServices.length - connectedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                filterTab === tab.id
                  ? 'bg-card-white text-charcoal shadow-2xs'
                  : 'text-slate hover:text-charcoal'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Flat single-elevation app list */}
      <div className="bg-card-white border border-card-border rounded-xl divide-y divide-card-border/60 overflow-hidden">
        {filteredServices.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate space-y-1">
            <p className="font-medium text-charcoal">No matching apps</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilterTab('all');
              }}
              className="text-burnt-orange font-semibold hover:underline"
            >
              Show all apps
            </button>
          </div>
        ) : (
          filteredServices.map((svc) => {
            const accounts = connectedServiceMap.get(svc.id.toLowerCase()) || [];
            const isConnected = accounts.length > 0;
            const isConnecting = connectingId === svc.id;
            const rowError = connectError?.serviceId === svc.id ? connectError.message : null;

            return (
              <div key={svc.id} className="p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
                      {renderServiceIcon(svc.icon)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-charcoal">{svc.name}</h3>
                        {isConnected && (
                          <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            Connected
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate mt-0.5 leading-snug">{svc.description}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setDetailsService(svc)}
                      title={`View ${svc.name} permissions`}
                      aria-label={`View ${svc.name} permissions`}
                      className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>

                    {!isConnected ? (
                      <button
                        type="button"
                        onClick={() => handleOneClickConnect(svc)}
                        disabled={isConnecting}
                        className="px-3.5 py-1.5 bg-charcoal text-white hover:bg-charcoal/90 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {isConnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        <span>{isConnecting ? 'Connecting...' : 'Connect'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOneClickConnect(svc)}
                        disabled={isConnecting}
                        className="px-3 py-1.5 border border-card-border hover:bg-cream rounded-lg text-xs font-medium text-charcoal transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Account</span>
                      </button>
                    )}
                  </div>
                </div>

                {rowError && (
                  <p className="text-[11px] text-red-600 pl-0 sm:pl-12">{rowError}</p>
                )}

                {accounts.length > 0 && (
                  <div className="pl-0 sm:pl-12 space-y-1.5">
                    {accounts.map((acc, idx) => {
                      const displayId =
                        acc.identifier || user?.email || `Account (${acc.id.slice(0, 8)})`;
                      return (
                        <div
                          key={acc.id || idx}
                          className="px-3 py-2 bg-cream/60 border border-card-border/80 rounded-lg flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-charcoal">{displayId}</span>
                            {acc.createdAt && (
                              <span className="text-slate text-[11px] ml-2">
                                · Connected {new Date(acc.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                              </span>
                            )}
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
                            className="text-[11px] font-semibold text-slate hover:text-red-600 transition-colors whitespace-nowrap"
                          >
                            Disconnect
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Optional Permission Details Modal */}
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
