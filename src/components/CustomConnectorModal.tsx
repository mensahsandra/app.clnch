import { useState } from 'react';
import {
  X,
  Zap,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
  Globe,
  Radio,
  FileCode,
} from 'lucide-react';
import {
  testCustomConnector,
  saveCustomConnector,
  type CustomConnector,
} from '../services/composioService';

interface CustomConnectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export default function CustomConnectorModal({
  isOpen,
  onClose,
  onSaved,
}: CustomConnectorModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<CustomConnector['type']>('mcp_sse');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authMethod, setAuthMethod] = useState<CustomConnector['authMethod']>('bearer');
  const [credential, setCredential] = useState('');
  const [description, setDescription] = useState('');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    discoveredTools?: Array<{ name: string; description: string; permissions: 'read' | 'write' | 'both' }>;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleTest = async () => {
    if (!endpointUrl.trim()) {
      setTestResult({ success: false, message: 'Please provide a valid endpoint URL.' });
      return;
    }

    setTesting(true);
    setTestResult(null);
    setSaveError(null);
    try {
      const res = await testCustomConnector({
        endpointUrl: endpointUrl.trim(),
        type,
        authMethod,
        credential: credential.trim() || undefined,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        success: false,
        message: err instanceof Error ? err.message : 'Test request failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !endpointUrl.trim()) return;

    setSaving(true);
    setSaveError(null);
    try {
      const res = await saveCustomConnector({
        name: name.trim(),
        type,
        endpointUrl: endpointUrl.trim(),
        authMethod,
        credential: credential.trim() || undefined,
        description: description.trim() || undefined,
      });
      if (res.error) {
        setSaveError(res.error);
      } else {
        onSaved();
        onClose();
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save connector.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-charcoal/60 backdrop-blur-xs animate-fade-in">
      <div
        className="bg-card-white border border-card-border rounded-2xl w-full max-w-lg shadow-xl overflow-hidden flex flex-col max-h-[92vh] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-card-border flex items-center justify-between bg-card-white flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-charcoal text-white flex items-center justify-center shadow-2xs">
              <Zap className="w-4 h-4 text-burnt-orange" />
            </div>
            <div>
              <h2 className="text-base font-bold text-charcoal">Add Custom Connector</h2>
              <p className="text-xs text-slate">Connect an external Model Context Protocol (MCP) server or REST API.</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-xs">
          {/* Connector Name */}
          <div>
            <label className="block text-xs font-semibold text-charcoal mb-1">
              Connector Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. University Admissions Portal MCP, Internal Research API"
              className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
            />
          </div>

          {/* Connection Type */}
          <div>
            <label className="block text-xs font-semibold text-charcoal mb-1">
              Connection Type *
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as CustomConnector['type'])}
              className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs font-medium text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
            >
              <option value="mcp_sse">Model Context Protocol (MCP) Server — Server-Sent Events (SSE)</option>
              <option value="mcp_stdio">Model Context Protocol (MCP) — Stdio Process</option>
              <option value="rest_api">Custom Verified REST API</option>
            </select>
            <p className="text-[11px] text-slate mt-1">
              MCP servers allow CLNCH to discover dynamic domain tools adhering to standard tool schemas.
            </p>
          </div>

          {/* Endpoint URL */}
          <div>
            <label className="block text-xs font-semibold text-charcoal mb-1">
              Server / Endpoint URL *
            </label>
            <input
              type="url"
              required
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              placeholder="https://mcp.your-domain.com/sse or https://api.your-domain.com/v1"
              className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal font-mono focus:outline-none focus:ring-1 focus:ring-charcoal"
            />
            <p className="text-[11px] text-slate mt-1">
              Only secure HTTP/HTTPS endpoints are permitted. Internal loopback or metadata addresses are rejected.
            </p>
          </div>

          {/* Authentication Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-charcoal mb-1">
                Authentication Method
              </label>
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as CustomConnector['authMethod'])}
                className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
              >
                <option value="bearer">Bearer Token (Authorization Header)</option>
                <option value="api_key_header">API Key Header (X-API-Key)</option>
                <option value="basic">HTTP Basic Authentication</option>
                <option value="none">No Authentication (Public)</option>
              </select>
            </div>

            {authMethod !== 'none' && (
              <div>
                <label className="block text-xs font-semibold text-charcoal mb-1">
                  Secure Credential / Token
                </label>
                <input
                  type="password"
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  placeholder="Paste token or key..."
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal font-mono focus:outline-none focus:ring-1 focus:ring-charcoal"
                />
              </div>
            )}
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-medium text-slate mb-1">
              Optional Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Describe what data or operations this connector provides..."
              className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none focus:outline-none"
            />
          </div>

          {/* Test Connection Button & Result Box */}
          <div className="pt-2 border-t border-card-border space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate">
                Endpoint Validation
              </span>
              <button
                type="button"
                onClick={handleTest}
                disabled={testing || !endpointUrl.trim()}
                className="text-xs font-semibold text-burnt-orange hover:underline flex items-center gap-1 disabled:opacity-50"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Test Connection Now</span>
              </button>
            </div>

            {testResult && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-2 ${
                  testResult.success
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <div className="flex items-start gap-2">
                  {testResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-semibold">{testResult.message}</p>
                  </div>
                </div>

                {testResult.discoveredTools && testResult.discoveredTools.length > 0 && (
                  <div className="pt-2 border-t border-emerald-200/60 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-emerald-800 block">
                      Discovered Tools ({testResult.discoveredTools.length})
                    </span>
                    {testResult.discoveredTools.map((t) => (
                      <div key={t.name} className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-medium">{t.name}</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-white font-semibold">
                          {t.permissions.toUpperCase()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {saveError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 text-xs">
              {saveError}
            </div>
          )}

          {/* Footer Controls */}
          <div className="pt-4 border-t border-card-border flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-card-border bg-card-white rounded-lg text-xs font-semibold text-slate hover:text-charcoal hover:bg-cream transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim() || !endpointUrl.trim()}
              className="px-5 py-2 bg-charcoal text-white rounded-lg text-xs font-bold hover:bg-charcoal/90 transition-colors shadow-xs disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Connector'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
