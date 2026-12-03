import { useState, useEffect } from 'react';
import {
  Download,
  Chrome,
  CheckCircle2,
  ExternalLink,
  Layers,
  Copy,
  Check,
  ShieldCheck,
  Zap,
  ArrowUpRight,
  Terminal,
} from 'lucide-react';

export default function ExtensionsPage() {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [extensionDetected, setExtensionDetected] = useState(false);

  useEffect(() => {
    // Check if chrome extension is responding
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

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
      {/* Header */}
      <div className="px-8 py-6 bg-card-white border-b border-card-border flex-shrink-0">
        <div className="flex items-center gap-2 mb-1">
          <Download className="w-5 h-5 text-burnt-orange" />
          <h1 className="text-xl font-bold text-charcoal">Get Extensions & Integrations</h1>
        </div>
        <p className="text-xs text-slate">
          Connect CLNCH directly to your browser and external web tools for seamless 1-click capture.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-8 space-y-6 max-w-4xl">
        {/* Chrome Extension Feature Card */}
        <div className="bg-card-white border border-card-border rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-cream-fill flex items-center justify-center text-burnt-orange border border-card-border">
                <Chrome className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-charcoal">CLNCH Chrome Browser Extension</h2>
                <p className="text-xs text-slate mt-0.5">Manifest V3 · Instant Web Capture & Direct Text Injection</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-cream-fill border border-card-border">
              {extensionDetected ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Connected to Browser</span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <span className="text-slate">Ready for installation</span>
                </>
              )}
            </div>
          </div>

          <p className="text-xs text-charcoal/80 leading-relaxed">
            The CLNCH browser extension allows you to capture any grant, job opening, fellowship, or research document directly from your active browser tab without copying URLs or switching windows.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="p-3 bg-cream rounded-xl border border-card-border text-xs space-y-1">
              <Zap className="w-4 h-4 text-burnt-orange" />
              <p className="font-semibold text-charcoal">1-Click Fast Capture</p>
              <p className="text-[11px] text-slate">Instant page extraction via floating icon on any webpage.</p>
            </div>
            <div className="p-3 bg-cream rounded-xl border border-card-border text-xs space-y-1">
              <Layers className="w-4 h-4 text-burnt-orange" />
              <p className="font-semibold text-charcoal">Form Text Injection</p>
              <p className="text-[11px] text-slate">Paste prepared answers directly into online application fields.</p>
            </div>
            <div className="p-3 bg-cream rounded-xl border border-card-border text-xs space-y-1">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <p className="font-semibold text-charcoal">Local & Private</p>
              <p className="text-[11px] text-slate">No background browsing surveillance; activates only when clicked.</p>
            </div>
          </div>

          {/* Installation Steps */}
          <div className="mt-4 pt-4 border-t border-card-border space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate">
              Installation Instructions (Developer Mode):
            </h3>
            <ol className="space-y-2 text-xs text-charcoal">
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-cream-fill font-bold flex items-center justify-center text-[10px] flex-shrink-0 mt-0.5">1</span>
                <span>Open your browser and navigate to <code className="bg-cream-fill px-1.5 py-0.5 rounded text-[11px] font-mono text-burnt-orange">chrome://extensions</code></span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-cream-fill font-bold flex items-center justify-center text-[10px] flex-shrink-0 mt-0.5">2</span>
                <span>Enable <strong>Developer mode</strong> using the toggle in the top-right corner.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-cream-fill font-bold flex items-center justify-center text-[10px] flex-shrink-0 mt-0.5">3</span>
                <span>Click <strong>Load unpacked</strong> and select the <code className="bg-cream-fill px-1.5 py-0.5 rounded text-[11px] font-mono text-charcoal">/extension</code> directory from this workspace.</span>
              </li>
            </ol>

            <div className="pt-2 flex items-center gap-3">
              <button
                onClick={() => window.open('chrome://extensions', '_blank')}
                className="px-4 py-2 bg-burnt-orange text-white text-xs font-semibold rounded-xl hover:bg-burnt-orange/90 transition-all flex items-center gap-1.5"
              >
                <span>Open Chrome Extensions</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleCopy('dir', 'extension')}
                className="px-4 py-2 bg-cream-fill text-charcoal text-xs font-medium rounded-xl hover:bg-cream transition-colors flex items-center gap-1.5 border border-card-border"
              >
                {copiedId === 'dir' ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5 text-slate" />}
                <span>Copy Folder Path</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
