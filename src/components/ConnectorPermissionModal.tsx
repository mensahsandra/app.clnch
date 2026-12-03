import { useState } from 'react';
import {
  X,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Lock,
  ArrowRight,
  Loader2,
  Key,
} from 'lucide-react';
import type { ServicePermissionSpec } from '../services/composioService';
import { connectComposioApp } from '../services/composioService';

interface ConnectorPermissionModalProps {
  isOpen: boolean;
  service: ServicePermissionSpec | null;
  onClose: () => void;
  onSuccess: () => void;
}

export default function ConnectorPermissionModal({
  isOpen,
  service,
  onClose,
  onSuccess,
}: ConnectorPermissionModalProps) {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !service) return null;

  const handleAuthorize = async () => {
    setConnecting(true);
    setError(null);
    try {
      const res = await connectComposioApp(service.id);
      if (res.error) {
        setError(res.error);
      } else if (res.redirectUrl) {
        window.open(res.redirectUrl, '_blank');
        onSuccess();
        onClose();
      } else {
        setError('No authorization URL was returned by the provider.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization request failed');
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-charcoal/60 backdrop-blur-xs animate-fade-in">
      <div
        className="bg-card-white border border-card-border rounded-2xl w-full max-w-lg shadow-xl overflow-hidden flex flex-col max-h-[90vh] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-card-border flex items-center justify-between bg-card-white flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cream flex items-center justify-center border border-card-border shadow-2xs">
              <span className="text-base font-bold text-charcoal">{service.name.charAt(0)}</span>
            </div>
            <div>
              <h2 className="text-base font-bold text-charcoal">Connect {service.name}</h2>
              <p className="text-xs text-slate">{service.category}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-xs">
          {/* Purpose */}
          <div className="p-3.5 bg-cream rounded-xl border border-card-border space-y-1">
            <span className="text-[10px] uppercase font-bold text-slate block tracking-wider">
              Why this access is useful
            </span>
            <p className="text-charcoal leading-relaxed">{service.whyAccessUseful}</p>
          </div>

          {/* What CLNCH Can Access */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal block">
              What CLNCH will access
            </span>
            <p className="text-slate leading-relaxed">{service.whatCanAccess}</p>
          </div>

          {/* Reading Permissions */}
          <div className="space-y-2 pt-1 border-t border-card-border/60">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate block">
              Read Permissions (Context Gathering)
            </span>
            <ul className="space-y-1.5">
              {service.readPermissions.map((perm) => (
                <li key={perm} className="flex items-start gap-2 text-charcoal">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0 mt-0.5" />
                  <span>{perm}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Writing Permissions */}
          {service.writePermissions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-card-border/60">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate block">
                  Write Actions (Preparation)
                </span>
                <span className="text-[10px] font-semibold text-burnt-orange bg-burnt-orange/10 px-2 py-0.5 rounded-full">
                  Requires Human Confirmation
                </span>
              </div>
              <ul className="space-y-1.5">
                {service.writePermissions.map((perm) => (
                  <li key={perm} className="flex items-start gap-2 text-charcoal">
                    <ShieldCheck className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0 mt-0.5" />
                    <span>{perm}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-slate/80 italic pt-1">
                CLNCH will never send emails, create issues, or alter external records automatically. All write actions pause for your explicit confirmation.
              </p>
            </div>
          )}

          {/* Revocation Guide */}
          <div className="pt-2 border-t border-card-border/60 space-y-1">
            <span className="text-[10px] uppercase font-bold text-slate block tracking-wider">
              How to revoke access later
            </span>
            <p className="text-slate leading-relaxed">{service.howToRevoke}</p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 space-y-1">
              <p className="font-semibold">Connection request failed</p>
              <p>{error}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-card-border bg-card-white flex items-center justify-end gap-2.5 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-card-border bg-card-white rounded-lg text-xs font-semibold text-slate hover:text-charcoal hover:bg-cream transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleAuthorize}
            disabled={connecting}
            className="inline-flex items-center gap-2 px-5 py-2 bg-charcoal text-white rounded-lg text-xs font-bold hover:bg-charcoal/90 transition-colors shadow-xs disabled:opacity-50"
          >
            {connecting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-burnt-orange" />
                <span>Redirecting...</span>
              </>
            ) : (
              <>
                <span>Authenticate with {service.name}</span>
                <ExternalLink className="w-3.5 h-3.5 text-burnt-orange" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
