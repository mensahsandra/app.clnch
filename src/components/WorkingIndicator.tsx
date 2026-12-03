import React from 'react';

export interface WorkingIndicatorProps {
  label?: string;
  size?: number;
  onStop?: () => void;
  className?: string;
}

/**
 * WorkingIndicator recreates the Swift/iOS `ballScaleRippleMultiple` indicator
 * from NVActivityIndicatorView for the web using pure CSS and concentric outlined rings.
 *
 * It features three concentric outlined circles with staggered expanding and fading animations,
 * styled in CLNCH's accent color (burnt-orange), respecting `prefers-reduced-motion` with a
 * static outline, marking visual circles as `aria-hidden="true"`, and announcing status
 * politely to assistive technologies via `aria-live="polite"`.
 */
export default function WorkingIndicator({
  label = 'Preparing your response',
  size = 28,
  onStop,
  className = '',
}: WorkingIndicatorProps) {
  return (
    <div
      role="status"
      className={`inline-flex items-center gap-3 px-3 py-2 bg-card-white border border-card-border rounded-xl shadow-2xs select-none ${className}`}
    >
      {/* Three concentric outlined expanding circles */}
      <div
        className="relative flex items-center justify-center flex-shrink-0 ball-scale-ripple-multiple"
        style={{ width: `${size}px`, height: `${size}px` }}
        aria-hidden="true"
      >
        <span className="absolute inset-0 rounded-full border-2 border-burnt-orange pointer-events-none ring-item-1" />
        <span className="absolute inset-0 rounded-full border-2 border-burnt-orange pointer-events-none ring-item-2" />
        <span className="absolute inset-0 rounded-full border-2 border-burnt-orange pointer-events-none ring-item-3" />
      </div>

      {/* Actual operation status label */}
      <span className="text-xs font-medium text-charcoal/90" aria-live="polite">
        {label}
      </span>

      {/* Optional cancellation Stop action */}
      {onStop && (
        <button
          type="button"
          onClick={onStop}
          className="ml-1 text-[11px] font-semibold text-slate hover:text-charcoal px-2 py-0.5 rounded-md border border-card-border/80 hover:bg-cream transition-colors"
          title="Cancel this request"
        >
          Stop
        </button>
      )}
    </div>
  );
}
