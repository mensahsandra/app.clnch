export type ClnchLogoVariant = 'middle' | 'right' | 'top-right';

const LOGO_SRC_MAP: Record<ClnchLogoVariant, string> = {
  middle: '/assets/aistudio/airplane-logo-middle.png',
  right: '/assets/aistudio/airplane-logo-right.png',
  'top-right': '/assets/aistudio/airplane-logo-top-right.png',
};

interface ClnchLogoProps {
  variant?: ClnchLogoVariant;
  alt?: string;
  className?: string;
}

export default function ClnchLogo({
  variant = 'middle',
  alt = 'CLNCH',
  className = 'w-7 h-7 object-contain',
}: ClnchLogoProps) {
  return (
    <img
      src={LOGO_SRC_MAP[variant]}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`select-none pointer-events-none ${className}`}
    />
  );
}
