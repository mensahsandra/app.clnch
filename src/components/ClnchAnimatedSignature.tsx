import { useState, useEffect } from 'react';

export const CLNCH_ANIMATED_PLANE_GIF_URL =
  '/assets/Animated%20Teal%20Paper%20Plane%20Flight.gif';
export const CLNCH_STATIC_PLANE_URL = '/assets/aistudio/clnch-nav-plane.png';

export type ClnchSignatureSize = 'inline' | 'signature' | 'hero';

const SIZE_CLASSES: Record<ClnchSignatureSize, string> = {
  inline: 'w-5 h-5',
  signature: 'w-7 h-7',
  hero: 'w-12 h-12',
};

const ACKNOWLEDGEMENT_PATTERNS = [
  /^\s*(saved\.?|found it\.?|let'?s check\.?|i checked\.?|locked in\.?|a deadline is getting close\.?|i don'?t have that saved\.?|i don'?t have a confirmed match)/i,
];

/**
 * Selectively detects meaningful CLNCH acknowledgement openings so the animated
 * paper plane acts as a calm brand signature instead of repeating on every message.
 */
export function detectClnchAcknowledgement(content: string): boolean {
  if (!content || typeof content !== 'string') return false;
  const firstLine = content.trim().split('\n')[0] || '';
  return ACKNOWLEDGEMENT_PATTERNS.some((re) => re.test(firstLine));
}

export interface ClnchAnimatedSignatureProps {
  size?: ClnchSignatureSize;
  alt?: string;
  className?: string;
  decorative?: boolean;
}

/**
 * Official CLNCH animated teal paper-plane signature.
 * Renders the optimized 8-frame GIF (`Animated Teal Paper Plane Flight.gif`),
 * automatically falling back to the static CLNCH plane mark for reduced-motion
 * preferences or when animation playback fails to load.
 */
export function ClnchAnimatedSignature({
  size = 'inline',
  alt = 'CLNCH',
  className = '',
  decorative = true,
}: ClnchAnimatedSignatureProps) {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  const src =
    prefersReducedMotion || failed
      ? CLNCH_STATIC_PLANE_URL
      : CLNCH_ANIMATED_PLANE_GIF_URL;

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 align-middle select-none pointer-events-none ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden={decorative ? 'true' : undefined}
    >
      <img
        src={src}
        alt={decorative ? '' : alt}
        decoding="async"
        loading="eager"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain"
      />
    </span>
  );
}

export default ClnchAnimatedSignature;
