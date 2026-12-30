import type { SVGProps } from 'react';

/**
 * Clean angled paper airplane icon matching CLNCH's signature mark.
 * Pointed forward/up-right with a crisp center fold crease.
 */
export default function PaperAirplaneIcon({
  className = 'w-4 h-4',
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M21.5 2.5 10.6 13.4" />
      <path d="M21.5 2.5 14.5 21.5 10.6 13.4 2.5 9.5 21.5 2.5Z" />
    </svg>
  );
}

export interface AssistantAvatarProps {
  isStreaming?: boolean;
  size?: 'sm' | 'md';
  variant?: 'subtle' | 'solid';
  className?: string;
}

/**
 * Circular CLNCH assistant avatar badge that stays calm and subtly animated
 * while streaming (`isStreaming === true`), then settles immediately into a
 * crisp stationary state when finished (`isStreaming === false`).
 */
export function AssistantAvatar({
  isStreaming = false,
  size = 'md',
  variant = 'subtle',
  className = '',
}: AssistantAvatarProps) {
  const containerSize = size === 'sm' ? 'w-6 h-6' : 'w-7 h-7';
  const iconSize = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';
  const surfaceClasses =
    variant === 'solid'
      ? 'bg-gradient-to-br from-burnt-orange to-orange-400 text-white'
      : 'bg-burnt-orange/15 text-burnt-orange';

  return (
    <div
      data-streaming={isStreaming ? 'true' : 'false'}
      aria-label={isStreaming ? 'CLNCH is responding' : 'CLNCH'}
      className={`${containerSize} ${surfaceClasses} rounded-full flex items-center justify-center flex-shrink-0 ${
        isStreaming ? 'clnch-avatar-streaming' : ''
      } ${className}`}
    >
      <PaperAirplaneIcon
        className={`${iconSize} clnch-avatar-plane ${
          variant === 'solid' ? 'text-white' : 'text-burnt-orange'
        }`}
      />
    </div>
  );
}
