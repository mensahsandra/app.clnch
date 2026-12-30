import { useEffect, useRef, useState, type CSSProperties } from 'react';

const STICKERS = {
  plane: {
    webp: '/assets/auth-stickers/paper-airplane.webp',
    png: '/assets/auth-stickers/paper-airplane.png',
    width: 152,
    height: 111,
  },
  wordmark: {
    webp: '/assets/auth-stickers/clnch-wordmark.webp',
    png: '/assets/auth-stickers/clnch-wordmark.png',
    width: 264,
    height: 111,
  },
  board: {
    webp: '/assets/auth-stickers/opportunity-board.webp',
    png: '/assets/auth-stickers/opportunity-board.png',
    width: 312,
    height: 204,
  },
  folder: {
    webp: '/assets/auth-stickers/cv-folder.webp',
    png: '/assets/auth-stickers/cv-folder.png',
    width: 276,
    height: 214,
  },
  education: {
    webp: '/assets/auth-stickers/education-research.webp',
    png: '/assets/auth-stickers/education-research.png',
    width: 316,
    height: 227,
  },
} as const;

type StickerKey = keyof typeof STICKERS;

function StickerImg({
  name,
  className,
  eager = false,
}: {
  name: StickerKey;
  className?: string;
  eager?: boolean;
}) {
  const asset = STICKERS[name];
  return (
    <picture>
      <source srcSet={asset.webp} type="image/webp" />
      <img
        src={asset.png}
        alt=""
        width={asset.width}
        height={asset.height}
        decoding="async"
        loading={eager ? 'eager' : 'lazy'}
        draggable={false}
        className={className}
      />
    </picture>
  );
}

const DESKTOP_PATH =
  'M108 548 C 168 500, 214 448, 268 412 C 332 368, 378 392, 428 338 C 486 276, 534 292, 618 228';
const MOBILE_PATH =
  'M42 34 C 96 18, 138 46, 180 28 C 226 10, 274 40, 322 22';

/**
 * Calm illustrated backdrop for login / register.
 * Stickers stay in the decorative field (right scene on desktop, top band on mobile)
 * so they never sit behind the form controls.
 */
export default function AuthStickerBackground() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const root = rootRef.current;
    if (!root) return;

    const onMove = (event: PointerEvent) => {
      const rect = root.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      root.style.setProperty('--auth-px', x.toFixed(3));
      root.style.setProperty('--auth-py', y.toFixed(3));
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [reducedMotion]);

  return (
    <div
      ref={rootRef}
      className={`auth-sticker-scene${reducedMotion ? ' is-static' : ''}`}
      aria-hidden="true"
    >
      <div className="auth-sticker-wash auth-sticker-wash-a" />
      <div className="auth-sticker-wash auth-sticker-wash-b" />
      <div className="auth-sticker-grain" />

      <div className="auth-sticker-desktop">
        <svg className="auth-sticker-trail" viewBox="0 0 720 820" fill="none">
          <path
            d={DESKTOP_PATH}
            stroke="rgba(196, 92, 38, 0.28)"
            strokeWidth="2.2"
            strokeDasharray="3 11"
            strokeLinecap="round"
          />
          {reducedMotion ? (
            <image
              href={STICKERS.plane.png}
              x="392"
              y="300"
              width="76"
              height="56"
              transform="rotate(-18 430 328)"
            />
          ) : (
            <g>
              <image href={STICKERS.plane.png} x="-38" y="-28" width="76" height="56" />
              <animateMotion dur="16s" repeatCount="indefinite" rotate="auto" path={DESKTOP_PATH} />
            </g>
          )}
        </svg>

        <div
          className="auth-sticker-float auth-sticker-wordmark"
          style={{ '--depth': '6px', '--rot': '-8deg', '--delay': '0s' } as CSSProperties}
        >
          <StickerImg name="wordmark" className="auth-sticker-img auth-sticker-img-wordmark" eager />
        </div>

        <div
          className="auth-sticker-float auth-sticker-folder"
          style={{ '--depth': '14px', '--rot': '-7deg', '--delay': '0.2s' } as CSSProperties}
        >
          <StickerImg name="folder" className="auth-sticker-img" eager />
        </div>

        <div
          className="auth-sticker-float auth-sticker-board"
          style={{ '--depth': '10px', '--rot': '4deg', '--delay': '0.8s' } as CSSProperties}
        >
          <StickerImg name="board" className="auth-sticker-img" eager />
        </div>

        <div
          className="auth-sticker-float auth-sticker-education"
          style={{ '--depth': '16px', '--rot': '-3deg', '--delay': '1.3s' } as CSSProperties}
        >
          <StickerImg name="education" className="auth-sticker-img" eager />
        </div>

        <p className="auth-sticker-caption">
          Capture an opportunity.
          <span>Carry your context forward.</span>
        </p>
      </div>

      <div className="auth-sticker-mobile">
        <svg className="auth-sticker-trail-mobile" viewBox="0 0 360 120" fill="none">
          <path
            d={MOBILE_PATH}
            stroke="rgba(196, 92, 38, 0.3)"
            strokeWidth="1.8"
            strokeDasharray="2.5 8"
            strokeLinecap="round"
          />
          {reducedMotion ? (
            <image
              href={STICKERS.plane.png}
              x="168"
              y="8"
              width="48"
              height="35"
              transform="rotate(-16 192 26)"
            />
          ) : (
            <g>
              <image href={STICKERS.plane.png} x="-24" y="-18" width="48" height="35" />
              <animateMotion dur="12s" repeatCount="indefinite" rotate="auto" path={MOBILE_PATH} />
            </g>
          )}
        </svg>
        <div
          className="auth-sticker-float auth-sticker-mobile-folder"
          style={{ '--depth': '0px', '--rot': '-8deg', '--delay': '0s' } as CSSProperties}
        >
          <StickerImg name="folder" className="auth-sticker-img" eager />
        </div>
        <div
          className="auth-sticker-float auth-sticker-mobile-board"
          style={{ '--depth': '0px', '--rot': '5deg', '--delay': '0.6s' } as CSSProperties}
        >
          <StickerImg name="board" className="auth-sticker-img" eager />
        </div>
        <div
          className="auth-sticker-float auth-sticker-mobile-education"
          style={{ '--depth': '0px', '--rot': '-4deg', '--delay': '1s' } as CSSProperties}
        >
          <StickerImg name="education" className="auth-sticker-img" eager />
        </div>
      </div>
    </div>
  );
}
