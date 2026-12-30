import { useState, useEffect } from 'react';
import {
  Sparkles,
  Bot,
  Cpu,
  Route,
  Check,
  Key,
  Eye,
  EyeOff,
  Loader2,
  Trash2,
} from 'lucide-react';
import {
  AI_PROVIDER_SPECS,
  loadAiProviderPreferences,
  saveAiProviderPreferences,
  verifyAiProviderKey,
  checkServerGeminiConfigured,
  maskApiKey,
  type AiProviderId,
  type AiProviderPreferences,
} from '../services/aiProviderService';
import { useAuth } from '../context/AuthContext';

export default function AiProvidersManager() {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<AiProviderPreferences>(() =>
    loadAiProviderPreferences(user?.id)
  );
  const [serverGeminiActive, setServerGeminiActive] = useState<boolean | null>(null);
  const [editingId, setEditingId] = useState<AiProviderId | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setPrefs(loadAiProviderPreferences(user?.id));
  }, [user?.id]);

  useEffect(() => {
    checkServerGeminiConfigured().then(setServerGeminiActive);
  }, []);

  const persist = (next: AiProviderPreferences) => {
    setPrefs(next);
    saveAiProviderPreferences(next, user?.id);
  };

  const openEditor = (providerId: AiProviderId) => {
    const spec = AI_PROVIDER_SPECS.find((p) => p.id === providerId);
    const existing = prefs.configs[providerId];
    setEditingId(editingId === providerId ? null : providerId);
    setKeyInput(existing?.apiKey || '');
    setModelInput(existing?.model || spec?.models[0]?.id || '');
    setShowKey(false);
    setFeedback(null);
  };

  const handleSaveProvider = async (e: React.FormEvent, providerId: AiProviderId) => {
    e.preventDefault();
    const trimmedKey = keyInput.trim();
    if (!trimmedKey) {
      setFeedback({ type: 'error', text: 'Paste an API key first.' });
      return;
    }

    setVerifying(true);
    setFeedback(null);
    const check = await verifyAiProviderKey(providerId, trimmedKey);
    setVerifying(false);

    if (!check.valid) {
      setFeedback({ type: 'error', text: check.message });
      return;
    }

    const next: AiProviderPreferences = {
      activeProvider: providerId,
      configs: {
        ...prefs.configs,
        [providerId]: {
          provider: providerId,
          apiKey: trimmedKey,
          model: modelInput,
          verifiedAt: new Date().toISOString(),
        },
      },
    };
    persist(next);
    setEditingId(null);
    setKeyInput('');
  };

  const handleDisconnect = (providerId: AiProviderId) => {
    const nextConfigs = { ...prefs.configs };
    delete nextConfigs[providerId];
    const nextActive: AiProviderId =
      prefs.activeProvider === providerId ? 'gemini' : prefs.activeProvider;
    persist({ activeProvider: nextActive, configs: nextConfigs });
    if (editingId === providerId) {
      setEditingId(null);
    }
  };

  const handleSelectActive = (providerId: AiProviderId) => {
    persist({ ...prefs, activeProvider: providerId });
  };

  const renderIcon = (id: AiProviderId) => {
    switch (id) {
      case 'gemini':
        return <Sparkles className="w-4 h-4 text-burnt-orange" />;
      case 'openai':
        return <Bot className="w-4 h-4 text-charcoal" />;
      case 'anthropic':
        return <Cpu className="w-4 h-4 text-amber-700" />;
      case 'openrouter':
        return <Route className="w-4 h-4 text-indigo-600" />;
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-charcoal">AI Providers</h2>
        <p className="text-xs text-slate mt-0.5">
          Connect your own AI API keys just like tools, or use the built-in CLNCH Gemini workspace key.
        </p>
      </div>

      <div className="bg-card-white border border-card-border rounded-xl divide-y divide-card-border/60 overflow-hidden">
        {AI_PROVIDER_SPECS.map((spec) => {
          const saved = prefs.configs[spec.id];
          const isBuiltInReady = spec.id === 'gemini' && Boolean(serverGeminiActive);
          const isConnected = Boolean(saved?.apiKey) || isBuiltInReady;
          const isActive = prefs.activeProvider === spec.id && isConnected;
          const isEditing = editingId === spec.id;

          return (
            <div key={spec.id} className="p-4 transition-colors">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-cream border border-card-border flex items-center justify-center flex-shrink-0">
                    {renderIcon(spec.id)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-charcoal">{spec.name}</span>
                      {isActive && (
                        <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          Active
                        </span>
                      )}
                      {!isActive && isConnected && (
                        <span className="text-[11px] text-slate">Connected</span>
                      )}
                    </div>
                    <p className="text-xs text-slate mt-0.5 leading-snug">{spec.tagline}</p>
                    {saved?.apiKey && (
                      <p className="text-[11px] font-mono text-slate/80 mt-1">
                        Key {maskApiKey(saved.apiKey)} · {saved.model}
                      </p>
                    )}
                    {!saved?.apiKey && isBuiltInReady && (
                      <p className="text-[11px] text-slate/80 mt-1">
                        Using workspace server key · Gemini 3.8 Flash
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  {isConnected && !isActive && (
                    <button
                      type="button"
                      onClick={() => handleSelectActive(spec.id)}
                      className="px-3 py-1.5 rounded-lg border border-card-border text-xs font-semibold text-charcoal hover:bg-cream transition-colors whitespace-nowrap"
                    >
                      Use Default
                    </button>
                  )}

                  {saved?.apiKey && (
                    <button
                      type="button"
                      onClick={() => handleDisconnect(spec.id)}
                      className="p-1.5 rounded-lg text-slate hover:text-red-600 hover:bg-red-50 transition-colors"
                      title={`Remove ${spec.name} key`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openEditor(spec.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      isEditing
                        ? 'bg-cream text-charcoal border border-card-border'
                        : saved?.apiKey
                        ? 'border border-card-border text-charcoal hover:bg-cream'
                        : 'bg-charcoal text-white hover:bg-charcoal/90'
                    }`}
                  >
                    {isEditing
                      ? 'Close'
                      : saved?.apiKey
                      ? 'Configure'
                      : spec.id === 'gemini' && isBuiltInReady
                      ? 'Add Own Key'
                      : 'Connect'}
                  </button>
                </div>
              </div>

              {isEditing && (
                <form
                  onSubmit={(e) => handleSaveProvider(e, spec.id)}
                  data-ph-mask="true"
                  className="mt-3 pt-3 border-t border-card-border/60 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end ph-no-capture"
                >
                  <div className="sm:col-span-6">
                    <label className="text-[11px] font-medium text-slate mb-1 block">
                      {spec.name} API Key
                    </label>
                    <div className="relative">
                      <Key className="w-3.5 h-3.5 text-slate/60 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                        placeholder={spec.placeholder}
                        className="w-full bg-cream border border-card-border rounded-lg pl-8 pr-9 py-2 text-xs font-mono text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate hover:text-charcoal"
                        aria-label={showKey ? 'Hide key' : 'Show key'}
                      >
                        {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-4">
                    <label className="text-[11px] font-medium text-slate mb-1 block">Model</label>
                    <select
                      value={modelInput}
                      onChange={(e) => setModelInput(e.target.value)}
                      className="w-full bg-cream border border-card-border rounded-lg px-2.5 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                    >
                      {spec.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={verifying}
                      className="w-full px-3 py-2 bg-burnt-orange text-white rounded-lg text-xs font-semibold hover:bg-burnt-orange/90 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      <span>{verifying ? 'Checking' : 'Save'}</span>
                    </button>
                  </div>

                  {feedback && (
                    <p
                      className={`sm:col-span-12 text-[11px] font-medium ${
                        feedback.type === 'error' ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {feedback.text}
                    </p>
                  )}
                </form>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
