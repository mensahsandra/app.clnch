import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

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

type StickerKind = keyof typeof STICKERS;
const KINDS: StickerKind[] = ['plane', 'wordmark', 'board', 'folder', 'education'];

type Tile = {
  id: string;
  kind: StickerKind;
  x: number;
  y: number;
  size: number;
  rot: number;
};

function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function buildTiles(width: number, height: number): Tile[] {
  const cell = width < 640 ? 64 : width < 1024 ? 78 : 86;
  const cols = Math.ceil(width / cell) + 2;
  const rows = Math.ceil(height / cell) + 2;
  const tiles: Tile[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const i = row * cols + col;
      const kind = KINDS[i % KINDS.length];
      const jitterX = (hash(i + 1) - 0.5) * cell * 0.28;
      const jitterY = (hash(i + 9) - 0.5) * cell * 0.28;
      const size =
        kind === 'wordmark'
          ? cell * 0.7
          : kind === 'plane'
            ? cell * 0.52
            : cell * 0.58;
      tiles.push({
        id: `${row}-${col}`,
        kind,
        x: col * cell + (row % 2) * cell * 0.5 - cell * 0.4 + jitterX,
        y: row * cell - cell * 0.35 + jitterY,
        size,
        rot: (hash(i + 21) - 0.5) * 32,
      });
    }
  }
  return tiles;
}

function isInteractiveTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('a, button, input, textarea, select, label, [role="tab"], [role="button"]')
  );
}

/**
 * WhatsApp-style sticker wallpaper for the login/register background.
 * Tiles scale with the viewport. The paper airplane hops between stickers
 * unless the user prefers reduced motion.
 */
export default function AuthStickerBackground() {
  const rootRef = useRef<HTMLDivElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const tilesRef = useRef<Tile[]>([]);
  const hotIdRef = useRef<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hotId, setHotId] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  const tiles = useMemo(
    () => (size.width && size.height ? buildTiles(size.width, size.height) : []),
    [size.width, size.height]
  );
  tilesRef.current = tiles;
  hotIdRef.current = hotId;

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const rect = root.getBoundingClientRect();
      setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const hitTest = (clientX: number, clientY: number) => {
      const root = rootRef.current;
      if (!root) return null;
      const rect = root.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      let best: { id: string; dist: number } | null = null;
      for (const tile of tilesRef.current) {
        const dx = x - tile.x;
        const dy = y - tile.y;
        const radius = tile.size * 0.55;
        const dist = dx * dx + dy * dy;
        if (dist <= radius * radius && (!best || dist < best.dist)) {
          best = { id: tile.id, dist };
        }
      }
      return best?.id ?? null;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (isInteractiveTarget(event.target)) {
        setHotId(null);
        return;
      }
      setHotId(hitTest(event.clientX, event.clientY));
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      if (isInteractiveTarget(event.target)) return;
      const id = hitTest(event.clientX, event.clientY);
      if (!id) return;
      setHotId(id);
      window.setTimeout(() => {
        setHotId((current) => (current === id ? null : current));
      }, 700);
    };

    const onPointerLeave = () => setHotId(null);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const plane = planeRef.current;
    if (!plane || tiles.length < 2) return;

    const band = Math.max(56, size.height / 7);
    const stops = tiles
      .filter((tile) => tile.x > 24 && tile.y > 24 && tile.x < size.width - 24 && tile.y < size.height - 24)
      .sort((a, b) => {
        const rowA = Math.floor(a.y / band);
        const rowB = Math.floor(b.y / band);
        if (rowA !== rowB) return rowA - rowB;
        return rowA % 2 === 0 ? a.x - b.x : b.x - a.x;
      });
    if (stops.length < 2) return;

    let frame = 0;
    let stopIndex = 0;
    let targetIndex = 1;
    let phase: 'pause' | 'fly' = 'pause';
    let phaseStart = performance.now();
    const pauseMs = 680;
    const flyMs = 860;

    const place = (x: number, y: number, rot: number) => {
      plane.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(${rot}deg)`;
    };

    const tick = (now: number) => {
      const from = stops[stopIndex];
      const to = stops[targetIndex];
      const elapsed = now - phaseStart;

      if (phase === 'pause') {
        place(from.x, from.y, from.rot);
        if (elapsed >= pauseMs) {
          phase = 'fly';
          phaseStart = now;
        }
      } else {
        const t = Math.min(1, elapsed / flyMs);
        const ease = t * t * (3 - 2 * t);
        const cx = (from.x + to.x) / 2;
        const cy = Math.min(from.y, to.y) - 36;
        const x = (1 - ease) * (1 - ease) * from.x + 2 * (1 - ease) * ease * cx + ease * ease * to.x;
        const y = (1 - ease) * (1 - ease) * from.y + 2 * (1 - ease) * ease * cy + ease * ease * to.y;
        const rot = Math.atan2(to.y - from.y, to.x - from.x) * (180 / Math.PI);
        place(x, y, rot);
        if (t >= 1) {
          stopIndex = targetIndex;
          targetIndex = (stopIndex + 1) % stops.length;
          phase = 'pause';
          phaseStart = now;
        }
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reducedMotion, tiles, size.width, size.height]);

  return (
    <div ref={rootRef} className="auth-wallpaper" aria-hidden="true">
      {tiles.map((tile) => {
        const asset = STICKERS[tile.kind];
        const hot = hotId === tile.id;
        return (
          <div
            key={tile.id}
            className={`auth-wallpaper-sticker${hot ? ' is-hot' : ''}`}
            style={
              {
                width: tile.size,
                height: tile.size * (asset.height / asset.width),
                transform: `translate3d(${tile.x - tile.size / 2}px, ${tile.y - (tile.size * (asset.height / asset.width)) / 2}px, 0) rotate(${tile.rot}deg)`,
              } as CSSProperties
            }
          >
            <div className="auth-wallpaper-sticker-inner">
              <picture>
                <source srcSet={asset.webp} type="image/webp" />
                <img
                  src={asset.png}
                  alt=""
                  width={asset.width}
                  height={asset.height}
                  decoding="async"
                  draggable={false}
                />
              </picture>
            </div>
          </div>
        );
      })}

      {!reducedMotion && (
        <div ref={planeRef} className="auth-wallpaper-plane">
          <picture>
            <source srcSet={STICKERS.plane.webp} type="image/webp" />
            <img
              src={STICKERS.plane.png}
              alt=""
              width={STICKERS.plane.width}
              height={STICKERS.plane.height}
              decoding="async"
              draggable={false}
            />
          </picture>
        </div>
      )}
    </div>
  );
}
