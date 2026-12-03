import { useState } from 'react';
import { AlertTriangle, X, Loader2, ShieldCheck } from 'lucide-react';

interface DisconnectConfirmationModalProps {
  isOpen: boolean;
  serviceName: string;
  accountIdentifier?: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export default function DisconnectConfirmationModal({
  isOpen,
  serviceName,
  accountIdentifier,
  onClose,
  onConfirm,
}: DisconnectConfirmationModalProps) {
  const [disconnecting, setDisconnecting] = useState(false);

  if (!isOpen) return null;

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-charcoal/60 backdrop-blur-xs animate-fade-in">
      <div
        className="bg-card-white border border-card-border rounded-2xl w-full max-w-md shadow-xl overflow-hidden flex flex-col animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-card-border flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-charcoal font-bold text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>Disconnect {serviceName}?</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          {accountIdentifier && (
            <div className="p-2.5 bg-cream rounded-lg border border-card-border">
              <span className="text-[10px] uppercase font-bold text-slate block mb-0.5">Account to disconnect</span>
              <p className="font-semibold text-charcoal">{accountIdentifier}</p>
            </div>
          )}

          <div className="space-y-2 text-slate leading-relaxed">
            <p className="text-charcoal font-medium">What happens when you disconnect:</p>
            <ul className="space-y-1.5 list-disc pl-4 text-slate">
              <li>CLNCH will immediately stop reading or requesting context from this {serviceName} account.</li>
              <li>Any automated calendar checks, email inquiry scans, or repository searches will pause.</li>
              <li>
                <strong className="text-charcoal">Your data is preserved:</strong> Previously captured opportunities, notes, documents, and activity timeline logs will remain securely stored in CLNCH. Disconnecting does not erase your historical workspace data.
              </li>
            </ul>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-card-border bg-card-white flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-card-border bg-card-white rounded-lg text-xs font-semibold text-slate hover:text-charcoal hover:bg-cream transition-colors"
          >
            Keep Connected
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            disabled={disconnecting}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700 transition-colors disabled:opacity-50"
          >
            {disconnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>Disconnect Account</span>
          </button>
        </div>
      </div>
    </div>
  );
}
