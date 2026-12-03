import React from 'react';
import {
  Target,
  ShieldCheck,
  FileText,
  ExternalLink,
  Sparkles,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import type { ContextualAction } from '../utils/contextualActions';

interface ContextualActionsBarProps {
  actions: ContextualAction[];
  onActionClick: (action: ContextualAction) => void;
  loadingActionId?: string | null;
  disabled?: boolean;
}

export default function ContextualActionsBar({
  actions,
  onActionClick,
  loadingActionId,
  disabled = false,
}: ContextualActionsBarProps) {
  if (!actions || actions.length === 0) return null;

  const renderIcon = (action: ContextualAction, isLoading: boolean) => {
    if (isLoading) {
      return <Loader2 className="w-3.5 h-3.5 animate-spin" />;
    }
    switch (action.type) {
      case 'assess':
        return <Target className="w-3.5 h-3.5 text-burnt-orange" />;
      case 'prepare':
        return <FileText className="w-3.5 h-3.5" />;
      case 'open_url':
        return <ExternalLink className="w-3.5 h-3.5" />;
      case 'status_change':
        return <ShieldCheck className="w-3.5 h-3.5" />;
      case 'ask_query':
      default:
        return <Sparkles className="w-3.5 h-3.5 text-burnt-orange/80" />;
    }
  };

  return (
    <div className="flex items-center gap-2 flex-wrap pt-2">
      {actions.map((action) => {
        const isLoading = loadingActionId === action.id;

        let styleClasses = '';
        switch (action.variant) {
          case 'primary':
            styleClasses =
              'bg-burnt-orange text-white hover:bg-burnt-orange/90 shadow-2xs border border-transparent';
            break;
          case 'secondary':
            styleClasses =
              'bg-card-white border border-card-border text-charcoal hover:border-burnt-orange/50 hover:bg-cream-fill shadow-2xs';
            break;
          case 'external':
            styleClasses =
              'bg-cream-fill border border-card-border text-slate hover:text-charcoal hover:border-slate/40';
            break;
          case 'outline':
          default:
            styleClasses =
              'bg-card-white border border-card-border text-slate hover:text-burnt-orange hover:border-burnt-orange/40';
            break;
        }

        return (
          <button
            key={action.id}
            onClick={() => onActionClick(action)}
            disabled={disabled || isLoading}
            title={action.description || action.label}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed ${styleClasses}`}
          >
            {renderIcon(action, isLoading)}
            <span>{action.label}</span>
            {action.type === 'ask_query' && (
              <ArrowRight className="w-3 h-3 opacity-40 ml-0.5" />
            )}
          </button>
        );
      })}
    </div>
  );
}
