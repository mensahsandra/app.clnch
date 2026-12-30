import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export type TrailNodeColor = 'orange' | 'blue' | 'violet' | 'teal';

interface MeasuredNode {
  x: number;
  y: number;
  color: TrailNodeColor;
}

interface WindingCaptureTrailProps {
  children: ReactNode;
  nodeColors: TrailNodeColor[];
  layoutKey: string;
  showTopPlane?: boolean;
}

const NODE_PALETTE: Record<TrailNodeColor, { outer: string; inner: string }> = {
  orange: { outer: '#F27124', inner: '#FFF7F1' },
  blue: { outer: '#2E8BE6', inner: '#F2F8FF' },
  violet: { outer: '#8E54E9', inner: '#F8F4FF' },
  teal: { outer: '#215B52', inner: '#F2F9F7' },
};

const DESKTOP_X_WAVE = [27, 21, 33, 23, 30, 19];

function buildSmoothCurvePath(
  points: MeasuredNode[],
  startY: number,
  endY: number,
  isMobile: boolean
): string {
  if (points.length === 0) return '';

  const startX = isMobile ? 13 : 17;
  const segments: string[] = [];

  // Lead-in dashed curve from top of first date group to the first node
  const first = points[0];
  const leadMidY = Math.max(startY + 8, (startY + first.y) / 2);
  segments.push(
    `M ${startX} ${startY} C ${startX - (isMobile ? 2 : 6)} ${leadMidY}, ${first.x + (isMobile ? 1 : 4)} ${leadMidY}, ${first.x} ${first.y}`
  );

  // Organic S-curves connecting consecutive capture nodes
  for (let i = 0; i < points.length - 1; i += 1) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const dy = p2.y - p1.y;
    const bow = isMobile ? 0 : i % 2 === 0 ? -12 : 12;
    const c1x = p1.x + bow;
    const c1y = p1.y + dy * 0.42;
    const c2x = p2.x - bow;
    const c2y = p2.y - dy * 0.42;
    segments.push(`C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`);
  }

  // Gentle trailing curve fading out below the last capture card
  const last = points[points.length - 1];
  const tailEndY = Math.min(endY, last.y + 44);
  if (tailEndY > last.y + 6) {
    const tailX = isMobile ? last.x : last.x + 6;
    const tailMidY = (last.y + tailEndY) / 2;
    segments.push(
      `C ${last.x - (isMobile ? 0 : 8)} ${tailMidY}, ${tailX} ${tailMidY}, ${tailX} ${tailEndY}`
    );
  }

  return segments.join(' ');
}

export default function WindingCaptureTrail({
  children,
  nodeColors,
  layoutKey,
  showTopPlane = false,
}: WindingCaptureTrailProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [svgWidth, setSvgWidth] = useState(54);
  const [svgHeight, setSvgHeight] = useState(200);
  const [isMobile, setIsMobile] = useState(false);
  const [nodes, setNodes] = useState<MeasuredNode[]>([]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let rafId = 0;

    const measure = () => {
      if (!containerRef.current) return;
      const rootRect = containerRef.current.getBoundingClientRect();
      const mobile = window.innerWidth < 640;
      const gutterWidth = mobile ? 28 : 54;
      const cardEls = containerRef.current.querySelectorAll<HTMLElement>('[data-trail-node]');

      const measured: MeasuredNode[] = [];
      cardEls.forEach((cardEl, idx) => {
        const rect = cardEl.getBoundingClientRect();
        const centerY = rect.top - rootRect.top + Math.min(rect.height / 2, 48);
        const x = mobile ? 13 : DESKTOP_X_WAVE[idx % DESKTOP_X_WAVE.length];
        measured.push({
          x,
          y: Math.max(28, Math.round(centerY)),
          color: nodeColors[idx] ?? 'orange',
        });
      });

      setIsMobile(mobile);
      setSvgWidth(gutterWidth);
      setSvgHeight(Math.max(120, Math.round(rootRect.height)));
      setNodes(measured);
    };

    const schedule = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    measure();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    resizeObserver?.observe(el);
    el.querySelectorAll<HTMLElement>('[data-trail-node]').forEach((nodeEl) => {
      resizeObserver?.observe(nodeEl);
    });
    window.addEventListener('resize', schedule);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [layoutKey, nodeColors]);

  const topAnchorY = nodes.length > 0 ? Math.max(18, nodes[0].y - 34) : 18;
  const pathData = buildSmoothCurvePath(nodes, topAnchorY, svgHeight, isMobile);
  const accentIndexes = nodes
    .map((_, i) => i)
    .filter((i) => i > 0 && i % 6 === 0 && i < nodes.length - 1);

  return (
    <div ref={containerRef} className="relative pl-[28px] sm:pl-[54px]">
      {/* Continuous responsive winding SVG trail */}
      {nodes.length > 0 && (
        <svg
          aria-hidden="true"
          width={svgWidth}
          height={svgHeight}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="pointer-events-none absolute left-0 top-0 select-none overflow-visible"
          fill="none"
        >
          {/* Dashed organic connecting line */}
          <path
            d={pathData}
            stroke="#DFA072"
            strokeWidth={isMobile ? '1.5' : '1.75'}
            strokeDasharray="4 4"
            strokeLinecap="round"
            opacity="0.85"
          />

          {/* Optional top paper-plane accent */}
          {showTopPlane && (
            <g
              transform={`translate(${isMobile ? 4 : 6}, ${Math.max(2, topAnchorY - 12)}) rotate(-12)`}
            >
              <path
                d="M1 7.5L14 2L9.5 14L7.2 9.4L1 7.5Z"
                fill="#FFFDF9"
                stroke="#EA6D28"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M7.2 9.4L14 2"
                stroke="#EA6D28"
                strokeWidth="1.35"
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Subtle occasional paper-plane accents along long timelines */}
          {!isMobile &&
            accentIndexes.map((idx) => {
              const curr = nodes[idx];
              const prev = nodes[idx - 1];
              const midY = Math.round((prev.y + curr.y) / 2);
              return (
                <g
                  key={`plane-${idx}`}
                  transform={`translate(${Math.max(4, curr.x - 16)}, ${midY - 6}) rotate(-8)`}
                  opacity="0.8"
                >
                  <path
                    d="M1 6L11 1.5L7.6 11L5.8 7.5L1 6Z"
                    fill="#FFFDF9"
                    stroke="#EA6D28"
                    strokeWidth="1.3"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

          {/* Subtle tiny dot accents between wide gaps on desktop */}
          {!isMobile &&
            nodes.slice(0, -1).map((node, i) => {
              const next = nodes[i + 1];
              if (next.y - node.y < 145) return null;
              const midX = Math.round((node.x + next.x) / 2 + (i % 2 === 0 ? -4 : 4));
              const midY = Math.round((node.y + next.y) / 2);
              return (
                <circle
                  key={`dot-${i}`}
                  cx={midX}
                  cy={midY}
                  r="2.4"
                  fill="#E4AF86"
                  opacity="0.7"
                />
              );
            })}

          {/* Capture timeline nodes aligned to cards */}
          {nodes.map((node, i) => {
            const colors = NODE_PALETTE[node.color];
            return (
              <g key={`node-${i}`} transform={`translate(${node.x}, ${node.y})`}>
                <circle r={isMobile ? 6.5 : 8.5} fill="#FAF5ED" />
                <circle
                  r={isMobile ? 4.8 : 6.2}
                  fill={colors.outer}
                  stroke="#FFFDF9"
                  strokeWidth="1.5"
                />
                <circle r={isMobile ? 1.8 : 2.3} fill={colors.inner} />
              </g>
            );
          })}
        </svg>
      )}

      {/* Date groups and capture cards */}
      <div className="space-y-6">{children}</div>
    </div>
  );
}
