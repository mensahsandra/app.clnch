import { useState, useEffect } from 'react';
import { Chrome, Globe, Plus, Trash2, Check, ExternalLink } from 'lucide-react';
import {
  getCustomConnectors,
  deleteCustomConnector,
  type CustomConnector,
} from '../services/composioService';
import { useOnboarding } from '../context/OnboardingContext';
import CustomConnectorModal from './CustomConnectorModal';
import DisconnectConfirmationModal from './DisconnectConfirmationModal';

export default function CustomAndBrowserManager() {
  const { profile } = useOnboarding();
  const [customConnectors, setCustomConnectors] = useState<CustomConnector[]>([]);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [extensionDetected, setExtensionDetected] = useState(profile.extensionInstalled || false);
  const [disconnectItem, setDisconnectItem] = useState<{
    isOpen: boolean;
    name: string;
    id?: string;
  }>({ isOpen: false, name: '' });

  const loadCustom = async () => {
    const list = await getCustomConnectors();
    setCustomConnectors(list);
  };

  useEffect(() => {
    loadCustom();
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

  const handleConfirmDelete = async () => {
    if (disconnectItem.id) {
      await deleteCustomConnector(disconnectItem.id);
    }
    await loadCustom();
  };

  return (
    <div className="space-y-6">
      {/* Browser Extension */}
      <div className="space-y-2">
        <div>
          <h2 className="text-base font-bold text-charcoal">Browser Extension</h2>
          <p className="text-xs text-slate mt-0.5">
            Capture opportunity pages directly from Chrome, Edge, Brave, or Arc.
          </p>
        </div>

        <div className="bg-card-white border border-card-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
              <Chrome className="w-4 h-4 text-amber-600" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-charcoal">CLNCH Chrome Extension</span>
                {extensionDetected && (
                  <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    Connected
                  </span>
                )}
              </div>
              <p className="text-xs text-slate mt-0.5">
                Brings active tab context into CLNCH when you click capture.
              </p>
            </div>
          </div>

          <a
            href="/extensions"
            className="px-3.5 py-1.5 rounded-lg bg-charcoal hover:bg-charcoal/90 text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 self-start sm:self-center whitespace-nowrap"
          >
            <span>{extensionDetected ? 'Manage Extension' : 'Install Guide'}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Custom Connectors (MCP / REST) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-charcoal">Custom Connectors (MCP & REST)</h2>
            <p className="text-xs text-slate mt-0.5">
              Optional private MCP servers or REST endpoints for your workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsCustomModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-card-white hover:bg-cream border border-card-border rounded-lg text-xs font-semibold text-charcoal transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-burnt-orange" />
            <span>Add Endpoint</span>
          </button>
        </div>

        <div className="bg-card-white border border-card-border rounded-xl divide-y divide-card-border/60 overflow-hidden">
          {customConnectors.length === 0 ? (
            <div className="py-7 px-4 text-center text-xs text-slate">
              No custom endpoints added. Most users only need the 1-click apps tab.
            </div>
          ) : (
            customConnectors.map((conn) => (
              <div key={conn.id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
                    <Globe className="w-4 h-4 text-burnt-orange" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-charcoal truncate">{conn.name}</p>
                    <p className="text-[11px] text-slate font-mono truncate">{conn.endpointUrl}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDisconnectItem({ isOpen: true, name: conn.name, id: conn.id })
                  }
                  className="p-1.5 text-slate hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  title="Remove custom connector"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <CustomConnectorModal
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
        onSaved={loadCustom}
      />

      <DisconnectConfirmationModal
        isOpen={disconnectItem.isOpen}
        serviceName={disconnectItem.name}
        onClose={() => setDisconnectItem({ isOpen: false, name: '' })}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
