import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Briefcase, Link2, Mail, MapPin, RotateCw } from 'lucide-react';
import QRCode from 'qrcode';
import { buildPublicProfileUrls, resolvePublicHandle } from '../utils/publicProfile';

export interface ClnchMemberCardProps {
  fullName?: string;
  headline?: string;
  organization?: string;
  location?: string;
  showLocation?: boolean;
  verifiedEmail?: string;
  showEmail?: boolean;
  publicHandle?: string;
  avatarUrl?: string;
  memberSince?: string;
  /** Optional handler when clicking the public profile link on the reverse face */
  onOpenPublicProfile?: (handle: string) => void;
  /** Optional initial side for controlled or standalone showcases */
  defaultFlipped?: boolean;
  className?: string;
}

function getInitials(name?: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'CL';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
}

function ClnchSwirlLogo({ size = 28 }: { size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradA = `clnch-swirl-a-${uid}`;
  const gradB = `clnch-swirl-b-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={gradA} x1="4" y1="6" x2="36" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#65f7e2" />
          <stop offset="48%" stopColor="#00d2ff" />
          <stop offset="100%" stopColor="#0066eb" />
        </linearGradient>
        <linearGradient id={gradB} x1="34" y1="8" x2="8" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#94fff2" />
          <stop offset="55%" stopColor="#14b8ff" />
          <stop offset="100%" stopColor="#0252c4" />
        </linearGradient>
      </defs>
      {/* Swirling ribbon arcs */}
      <path
        d="M20 4.5C11.5 4.5 5 10.9 5 19.2c0 3.2 1 6.2 2.8 8.7 1.3-3.4 4.2-6.1 8.1-7.4-2.8-1.4-4.5-3.8-4.5-6.6 0-4.1 3.7-7.2 8.7-7.2 3.3 0 6.1 1.3 8 3.6C26 6.7 23.2 4.5 20 4.5Z"
        fill={`url(#${gradA})`}
      />
      <path
        d="M35 20.5c0 8.3-6.5 14.8-15 14.8-3.8 0-7.2-1.3-9.8-3.5 3.6-.5 6.8-2.3 8.8-5.1 2.7 1.2 5.9 1 8.2-.9 2.4-2 3.4-5 2.7-7.9 1.9-1.6 3.5-3.6 4.5-6 .4 2.7.6 5.6.6 8.6Z"
        fill={`url(#${gradB})`}
      />
      {/* Paper plane */}
      <path
        d="M32.8 8.4L11.2 18.2c-.8.36-.74 1.5.1 1.78l6.7 2.2 2.45 6.65c.3.82 1.44.86 1.8.06L33.8 9.6c.35-.78-.24-1.54-1-1.2Z"
        fill="#e6fbff"
      />
      <path
        d="M32.8 8.4L18 22.18l2.45 6.65c.3.82 1.44.86 1.8.06L33.8 9.6c.35-.78-.24-1.54-1-1.2Z"
        fill={`url(#${gradA})`}
        opacity="0.88"
      />
    </svg>
  );
}

interface QrMatrix {
  size: number;
  modules: Uint8Array;
}

function ClnchProfileQrCode({ url }: { url: string }) {
  const matrix = useMemo<QrMatrix | null>(() => {
    try {
      const qr = QRCode.create(url, { errorCorrectionLevel: 'H' });
      return {
        size: qr.modules.size,
        modules: qr.modules.data,
      };
    } catch {
      return null;
    }
  }, [url]);

  if (!matrix) {
    return (
      <div className="w-[74px] h-[74px] sm:w-[86px] sm:h-[86px] bg-[#edf7fb] rounded-md flex items-center justify-center text-[10px] text-[#054467]">
        QR
      </div>
    );
  }

  const { size, modules } = matrix;
  const cells: Array<{ x: number; y: number }> = [];
  // Keep a small center clear zone so the embedded CLNCH mark stays crisp while H-error correction preserves 100% scan reliability
  const center = (size - 1) / 2;
  const clearRadius = size * 0.14;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!modules[y * size + x]) continue;
      if (Math.abs(x - center) < clearRadius && Math.abs(y - center) < clearRadius) {
        continue;
      }
      cells.push({ x, y });
    }
  }

  return (
    <div className="relative w-[74px] h-[74px] sm:w-[86px] sm:h-[86px] flex items-center justify-center">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="w-full h-full"
        role="img"
        aria-label={`QR code linking to ${url}`}
      >
        <rect width={size} height={size} fill="#ffffff" />
        {cells.map((c) => (
          <rect
            key={`${c.x}-${c.y}`}
            x={c.x}
            y={c.y}
            width={1}
            height={1}
            rx={0.18}
            fill="#043c5c"
          />
        ))}
      </svg>
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center pointer-events-none"
      >
        <div className="w-[20px] h-[20px] sm:w-[23px] sm:h-[23px] rounded-md bg-white flex items-center justify-center shadow-[0_1px_4px_rgba(4,54,87,0.16)]">
          <ClnchSwirlLogo size={16} />
        </div>
      </div>
    </div>
  );
}

/**
 * Horizontal, two-sided physical-style 3D CLNCH digital membership card.
 * Front displays visual identity; reverse displays verified public details and scannable QR code.
 */
export default function ClnchMemberCard({
  fullName,
  headline,
  organization,
  location,
  showLocation = false,
  verifiedEmail,
  showEmail = false,
  publicHandle,
  avatarUrl,
  memberSince,
  onOpenPublicProfile,
  defaultFlipped = false,
  className = '',
}: ClnchMemberCardProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const [isFlipped, setIsFlipped] = useState(defaultFlipped);
  const [isAnimating, setIsAnimating] = useState(false);
  const [flashPhase, setFlashPhase] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const isAnimatingRef = useRef(false);
  const isFlippedRef = useRef(defaultFlipped);
  const pointerInsideRef = useRef(false);
  const hoverSuppressedUntilLeaveRef = useRef(false);
  const animTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
      }
    };
  }, []);

  const triggerFlip = (nextFlipped: boolean) => {
    if (isAnimatingRef.current || nextFlipped === isFlippedRef.current) return;

    isAnimatingRef.current = true;
    isFlippedRef.current = nextFlipped;
    setIsAnimating(true);
    setIsFlipped(nextFlipped);

    if (!prefersReducedMotion) {
      setFlashPhase((prev) => prev + 1);
    }

    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
    }

    const duration = prefersReducedMotion ? 160 : 610;
    animTimerRef.current = window.setTimeout(() => {
      isAnimatingRef.current = false;
      setIsAnimating(false);
      animTimerRef.current = null;
    }, duration);
  };

  const canHoverDesktop = () =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !canHoverDesktop()) return;
    pointerInsideRef.current = true;
    if (hoverSuppressedUntilLeaveRef.current) return;
    if (!isFlippedRef.current) {
      triggerFlip(true);
    }
  };

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !canHoverDesktop()) return;
    pointerInsideRef.current = false;
    hoverSuppressedUntilLeaveRef.current = false;
    if (isFlippedRef.current) {
      triggerFlip(false);
    }
  };

  const handleCardToggle = (isMousePointer = false) => {
    if (isAnimatingRef.current) return;
    if (isMousePointer && pointerInsideRef.current) {
      // Clicking while hovered locks the toggled face until pointer exits so hover-leave doesn't immediately snap back
      hoverSuppressedUntilLeaveRef.current = true;
    }
    triggerFlip(!isFlippedRef.current);
  };

  const displayName = (fullName || '').trim() || 'Your Name';
  const hasRealName = Boolean((fullName || '').trim());
  const displayHeadline = (headline || '').trim() || 'Add your headline or role';
  const hasRealHeadline = Boolean((headline || '').trim());
  const displayOrg = (organization || '').trim();
  const displayLocation = showLocation ? (location || '').trim() : '';
  const displayEmail = showEmail ? (verifiedEmail || '').trim() : '';

  const resolvedHandle = resolvePublicHandle(
    publicHandle,
    hasRealName ? displayName : '',
    verifiedEmail
  );
  const { path: publicPath, displayUrl: publicDisplayUrl, qrUrl } =
    buildPublicProfileUrls(resolvedHandle);
  const initials = getInitials(hasRealName ? displayName : '');

  const gradIds = {
    frontTurq: `clnch-front-turq-${uid}`,
    frontCobalt: `clnch-front-cobalt-${uid}`,
    frontHighlight: `clnch-front-hi-${uid}`,
    backTurq: `clnch-back-turq-${uid}`,
    backCobalt: `clnch-back-cobalt-${uid}`,
  };

  return (
    <div className={`w-full max-w-[420px] mx-auto select-none ${className}`}>
      {/* Interactive 3D Perspective Container */}
      <div
        role="button"
        tabIndex={0}
        aria-pressed={isFlipped}
        aria-label={`CLNCH membership card (${isFlipped ? 'back side showing details' : 'front side showing identity'}). Activate to view other side.`}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onClick={(e) => {
          // Allow clicking real public URL link on back face without flipping the card
          if ((e.target as HTMLElement).closest('a[data-card-link="true"]')) return;
          const nativeEvt = e.nativeEvent as MouseEvent;
          handleCardToggle(nativeEvt.detail > 0 && canHoverDesktop());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardToggle(false);
          }
        }}
        className={`relative aspect-[1.586/1] w-full rounded-[20px] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#028db8] focus-visible:ring-offset-4 ${
          prefersReducedMotion ? '' : '[perspective:1250px]'
        }`}
      >
        {/* 3D Rotating Wrapper */}
        <div
          className={`relative w-full h-full ${
            prefersReducedMotion
              ? ''
              : 'transition-transform duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)] [transform-style:preserve-3d]'
          }`}
          style={
            prefersReducedMotion
              ? undefined
              : {
                  transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                }
          }
        >
          {/* ── FRONT FACE: VISUAL IDENTITY ───────────────────────────── */}
          <div
            aria-hidden={isFlipped}
            className={`absolute inset-0 w-full h-full rounded-[20px] overflow-hidden border border-white/30 shadow-[0_24px_48px_-14px_rgba(1,48,79,0.36),0_10px_22px_-6px_rgba(2,126,166,0.22)] ${
              prefersReducedMotion
                ? `transition-opacity duration-150 ${isFlipped ? 'opacity-0 pointer-events-none' : 'opacity-100'}`
                : '[backface-visibility:hidden] [-webkit-backface-visibility:hidden]'
            }`}
            style={{
              background:
                'radial-gradient(circle at 12% 10%, rgba(162, 247, 255, 0.36) 0%, transparent 45%), linear-gradient(128deg, #064266 0%, #025b82 44%, #007ea6 74%, #024372 100%)',
            }}
          >
            {/* Specular Corner Glint */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-10 -left-10 w-36 h-36 rounded-full bg-[#b8fbff]/25 blur-xl"
            />

            {/* Flowing Front Ribbons SVG */}
            <svg
              viewBox="0 0 420 265"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              <defs>
                <linearGradient id={gradIds.frontTurq} x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0095e8" />
                  <stop offset="50%" stopColor="#09e3da" />
                  <stop offset="100%" stopColor="#5cffd4" />
                </linearGradient>
                <linearGradient id={gradIds.frontCobalt} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#00b4ff" />
                  <stop offset="55%" stopColor="#0066ec" />
                  <stop offset="100%" stopColor="#003db8" />
                </linearGradient>
                <linearGradient id={gradIds.frontHighlight} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#a3faff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#0095e8" stopOpacity="0.1" />
                </linearGradient>
              </defs>

              {/* Top-right sweeping cyan/cobalt ribbons framing portrait */}
              <path
                d="M 248 0 C 296 22 362 28 420 0 L 420 142 C 390 112 362 72 308 38 C 282 22 260 10 248 0 Z"
                fill={`url(#${gradIds.frontHighlight})`}
              />
              <path
                d="M 294 0 C 338 30 374 68 420 112 L 420 24 C 392 14 366 4 342 0 Z"
                fill={`url(#${gradIds.frontTurq})`}
                opacity="0.88"
              />

              {/* Bottom flowing wave ribbons */}
              <path
                d="M 48 265 C 148 232 282 192 420 132 L 420 265 Z"
                fill={`url(#${gradIds.frontCobalt})`}
                opacity="0.85"
              />
              <path
                d="M 102 265 C 194 236 308 214 420 172 L 420 265 Z"
                fill={`url(#${gradIds.frontTurq})`}
                opacity="0.92"
              />
              <path
                d="M 164 265 C 246 244 334 228 420 202 L 420 265 Z"
                fill={`url(#${gradIds.frontCobalt})`}
                opacity="0.94"
              />
            </svg>

            {/* Glossy Transition Reflection Sweep (Front) */}
            {!prefersReducedMotion && flashPhase > 0 && (
              <div
                key={`front-sheen-${flashPhase}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-2/3 z-30 animate-clnch-sheen"
                style={{
                  background:
                    'linear-gradient(110deg, transparent 15%, rgba(255,255,255,0.46) 48%, rgba(166,247,255,0.34) 55%, transparent 82%)',
                }}
              />
            )}

            {/* Front Content Grid */}
            <div className="relative z-20 h-full w-full p-5 sm:p-6 flex items-center justify-between gap-4">
              {/* Left Column: Brand + Identity + Member Mark */}
              <div className="flex-1 min-w-0 h-full flex flex-col justify-between py-0.5">
                <div className="flex items-center gap-2">
                  <ClnchSwirlLogo size={28} />
                  <span className="text-[16px] sm:text-[17px] font-bold tracking-[0.04em] text-white leading-none">
                    CLNCH
                  </span>
                </div>

                <div className="my-auto py-2">
                  <h3
                    className={`text-[21px] sm:text-[25px] font-bold tracking-[-0.02em] leading-[1.12] break-words ${
                      hasRealName ? 'text-white' : 'text-white/80'
                    }`}
                  >
                    {displayName}
                  </h3>
                  <p
                    className={`text-[12px] sm:text-[13.5px] leading-snug mt-1 line-clamp-2 ${
                      hasRealHeadline ? 'text-[#dbf5fc]' : 'text-[#b2e2f2]/85 italic'
                    }`}
                  >
                    {displayHeadline}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center px-3 py-1 rounded-full border border-[#6be8ff]/50 bg-[#013756]/55 text-[10.5px] sm:text-[11px] font-medium tracking-[0.02em] text-[#e3f9ff] whitespace-nowrap">
                    CLNCH Member
                  </span>
                  {memberSince && (
                    <span className="text-[10px] text-[#b4e7f7]/80 whitespace-nowrap">
                      Since {memberSince}
                    </span>
                  )}
                </div>
              </div>

              {/* Right Column: Prominent Circular Portrait */}
              <div className="shrink-0 flex items-center justify-center">
                <div className="w-[104px] h-[104px] sm:w-[126px] sm:h-[126px] rounded-full border-[3.5px] border-white/95 shadow-[0_12px_28px_rgba(1,29,51,0.36)] overflow-hidden bg-gradient-to-br from-[#d9f8fd] via-[#a7ebf7] to-[#68d2ea] flex items-center justify-center">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={hasRealName ? `${displayName} portrait` : 'Member portrait'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <span className="text-[28px] sm:text-[34px] font-bold tracking-tight text-[#034469]">
                      {initials}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ── REVERSE FACE: DETAILS + QR CODE ───────────────────────── */}
          <div
            aria-hidden={!isFlipped}
            className={`absolute inset-0 w-full h-full rounded-[20px] overflow-hidden border border-[#d6ecf6] shadow-[0_24px_48px_-14px_rgba(1,48,79,0.28),0_10px_22px_-6px_rgba(2,126,166,0.16)] ${
              prefersReducedMotion
                ? `transition-opacity duration-150 ${isFlipped ? 'opacity-100' : 'opacity-0 pointer-events-none'}`
                : '[backface-visibility:hidden] [-webkit-backface-visibility:hidden] [transform:rotateY(180deg)]'
            }`}
            style={{
              background: 'linear-gradient(148deg, #fcfefe 0%, #f1f7fb 68%, #e4f4fb 100%)',
            }}
          >
            {/* Matching Flowing Reverse Ribbons SVG */}
            <svg
              viewBox="0 0 420 265"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              <defs>
                <linearGradient id={gradIds.backTurq} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#3ff7d0" />
                  <stop offset="55%" stopColor="#00c4ff" />
                  <stop offset="100%" stopColor="#0066eb" />
                </linearGradient>
                <linearGradient id={gradIds.backCobalt} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#00b0ff" />
                  <stop offset="100%" stopColor="#0052d4" />
                </linearGradient>
              </defs>

              {/* Top-right sweeping ribbon */}
              <path
                d="M 244 0 C 304 18 360 66 420 158 L 420 0 Z"
                fill={`url(#${gradIds.backTurq})`}
                opacity="0.88"
              />
              <path
                d="M 288 0 C 336 22 378 62 420 128 L 420 0 Z"
                fill={`url(#${gradIds.backCobalt})`}
                opacity="0.82"
              />
              <path
                d="M 332 0 C 368 24 396 62 420 112 L 420 0 Z"
                fill="#5ff7d5"
                opacity="0.65"
              />

              {/* Bottom-left subtle ribbon fold */}
              <path
                d="M 0 186 C 36 226 88 248 156 265 L 0 265 Z"
                fill={`url(#${gradIds.backTurq})`}
                opacity="0.88"
              />
              <path
                d="M 0 212 C 42 238 92 254 150 265 L 0 265 Z"
                fill={`url(#${gradIds.backCobalt})`}
                opacity="0.72"
              />
            </svg>

            {/* Glossy Transition Reflection Sweep (Back) */}
            {!prefersReducedMotion && flashPhase > 0 && (
              <div
                key={`back-sheen-${flashPhase}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-2/3 z-30 animate-clnch-sheen"
                style={{
                  background:
                    'linear-gradient(110deg, transparent 15%, rgba(255,255,255,0.65) 48%, rgba(166,247,255,0.38) 55%, transparent 82%)',
                }}
              />
            )}

            {/* Reverse Content Layout */}
            <div className="relative z-20 h-full w-full p-5 sm:p-6 flex flex-col justify-between">
              {/* Top Header: Name & Headline */}
              <div className="pr-16">
                <h3
                  className={`text-[18px] sm:text-[21px] font-bold tracking-[-0.02em] leading-tight truncate ${
                    hasRealName ? 'text-[#053655]' : 'text-[#053655]/75'
                  }`}
                >
                  {displayName}
                </h3>
                <p
                  className={`text-[11.5px] sm:text-[12.5px] leading-snug mt-0.5 truncate ${
                    hasRealHeadline ? 'text-[#285e7c]' : 'text-[#527d95] italic'
                  }`}
                >
                  {displayHeadline}
                </p>
                <div className="mt-2 h-px w-full max-w-[240px] bg-gradient-to-r from-[#028db8]/30 via-[#028db8]/15 to-transparent" />
              </div>

              {/* Lower Row: Verified Contact / Profile Details + QR Code */}
              <div className="flex items-end justify-between gap-3 pt-1">
                <div className="flex-1 min-w-0 space-y-1.5 pb-0.5">
                  {displayOrg && (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-[#dcf2fa] text-[#0277a0] flex items-center justify-center shrink-0">
                        <Briefcase className="w-3 h-3" />
                      </span>
                      <span className="text-[11px] sm:text-[12px] font-medium text-[#0c3f5c] truncate">
                        {displayOrg}
                      </span>
                    </div>
                  )}

                  {displayLocation && (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-[#dcf2fa] text-[#0277a0] flex items-center justify-center shrink-0">
                        <MapPin className="w-3 h-3" />
                      </span>
                      <span className="text-[11px] sm:text-[12px] font-medium text-[#0c3f5c] truncate">
                        {displayLocation}
                      </span>
                    </div>
                  )}

                  {displayEmail && (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-[#dcf2fa] text-[#0277a0] flex items-center justify-center shrink-0">
                        <Mail className="w-3 h-3" />
                      </span>
                      <span className="text-[11px] sm:text-[12px] font-medium text-[#0c3f5c] truncate">
                        {displayEmail}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-md bg-[#dcf2fa] text-[#0277a0] flex items-center justify-center shrink-0">
                      <Link2 className="w-3 h-3" />
                    </span>
                    {onOpenPublicProfile ? (
                      <a
                        data-card-link="true"
                        href={publicPath}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onOpenPublicProfile(resolvedHandle);
                        }}
                        className="text-[11px] sm:text-[12px] font-medium text-[#026991] hover:underline truncate"
                      >
                        {publicDisplayUrl}
                      </a>
                    ) : (
                      <a
                        data-card-link="true"
                        href={publicPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] sm:text-[12px] font-medium text-[#026991] hover:underline truncate"
                      >
                        {publicDisplayUrl}
                      </a>
                    )}
                  </div>
                </div>

                {/* Scannable Public Profile QR Code */}
                <div className="shrink-0 flex flex-col items-center">
                  <div className="rounded-xl bg-white p-1.5 sm:p-2 shadow-[0_8px_20px_rgba(3,54,87,0.12)] border border-[#d6ecf6]">
                    <ClnchProfileQrCode url={qrUrl} />
                  </div>
                  <span className="text-[9.5px] sm:text-[10px] font-semibold text-[#184f6e] mt-1 whitespace-nowrap">
                    View my CLNCH Profile
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Subtle Flip Indicator Button */}
      <div className="mt-3 flex items-center justify-center">
        <button
          type="button"
          disabled={isAnimating}
          onClick={() => handleCardToggle(false)}
          className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#2c5e7a] hover:text-[#043b5c] transition-colors cursor-pointer disabled:opacity-60 px-2 py-1 rounded-lg"
        >
          <RotateCw
            className={`w-3.5 h-3.5 transition-transform duration-300 ${
              isFlipped ? 'rotate-180' : ''
            }`}
          />
          <span>View other side</span>
        </button>
      </div>
    </div>
  );
}
