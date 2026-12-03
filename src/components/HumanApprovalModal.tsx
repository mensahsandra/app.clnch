import React from 'react';
import { ShieldCheck, AlertCircle, ArrowRight, CheckCircle2, X } from 'lucide-react';
import type { ClnchPreparedAction } from '../types/intelligence';

interface HumanApprovalModalProps {
  action: ClnchPreparedAction | null;
  isOpen: boolean;
  isExecuting?: boolean;
  onApprove: (action: ClnchPreparedAction) => Promise<void> | void;
  onReject: () => void;
}

export default function HumanApprovalModal({
  action,
  isOpen,
  isExecuting = false,
  onApprove,
  onReject,
}: HumanApprovalModalProps) {
  if (!isOpen || !action) return null;

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-charcoal/40 backdrop-blur-sm animate-fade-in">
      <div
        className="w-full max-w-lg bg-card-white border border-card-border rounded-2xl shadow-2xl overflow-hidden animate-scale-up"
        role="dialog"
        aria-modal="true"
        aria-labelledby="approval-title"
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-card-border bg-cream-fill">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-burnt-orange/10 flex items-center justify-center text-burnt-orange">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="approval-title" className="text-sm font-bold text-charcoal">
                  Human Approval Required
                </h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-burnt-orange/10 text-burnt-orange border border-burnt-orange/20">
                  Decision Gate
                </span>
              </div>
              <p className="text-[11px] text-slate">CLNCH prepared this action. You decide whether to execute it.</p>
            </div>
          </div>
          <button
            onClick={onReject}
            disabled={isExecuting}
            className="p-1 text-slate hover:text-charcoal rounded-lg transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-4">
          <div>
            <span className="text-xs font-semibold text-slate uppercase tracking-wider">Action</span>
            <h4 className="text-base font-bold text-charcoal mt-0.5">{action.title}</h4>
            <p className="text-xs text-charcoal/80 mt-1 leading-relaxed">{action.description}</p>
          </div>

          {/* Consequence Box */}
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
              <div>
                <span className="text-xs font-bold text-amber-900 block">Consequence of Execution</span>
                <p className="text-xs text-amber-900/85 mt-0.5 leading-relaxed">{action.consequence}</p>
              </div>
            </div>
          </div>

          {/* Payload details if present */}
          {action.targetPayload && Object.keys(action.targetPayload).length > 0 && (
            <div className="p-3 rounded-xl bg-cream border border-card-border">
              <span className="text-[10px] font-semibold text-slate uppercase tracking-wider block mb-1.5">
                Prepared Modifications
              </span>
              <div className="space-y-1">
                {Object.entries(action.targetPayload).map(([key, value]) => (
                  <div key={key} className="flex items-center justify-between text-xs">
                    <span className="text-slate font-medium capitalize">{key.replace(/_/g, ' ')}:</span>
                    <span className="text-charcoal font-semibold">{String(value)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-card-border bg-cream/40">
          <button
            type="button"
            onClick={onReject}
            disabled={isExecuting}
            className="px-4 py-2 text-xs font-semibold text-charcoal hover:bg-card-border/30 rounded-lg transition-colors disabled:opacity-50"
          >
            Reject & Discard
          </button>
          <button
            type="button"
            onClick={() => onApprove(action)}
            disabled={isExecuting}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-burnt-orange text-white hover:bg-burnt-orange/90 active:scale-[0.98] rounded-lg shadow-sm transition-all disabled:opacity-50"
          >
            {isExecuting ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Executing…</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Approve & Execute</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
