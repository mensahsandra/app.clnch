import React, { useId } from 'react';

interface IllustratedBackgroundProps {
  className?: string;
  opacity?: number;
  patternSize?: number;
}

/**
 * CLNCH Theme-Aware Illustrated Background System
 * 
 * Renders a delicate, seamless repeating pattern of hand-crafted CLNCH vector icons:
 * - Origami folded paper airplanes (CLNCH brand emblem)
 * - Magnifying glasses
 * - Books and notebooks
 * - Documents and files
 * - Bookmarks
 * - Graduation caps
 * - Globes
 * - Briefcases
 * - Calendars & clocks
 * - Checkmarks
 * - Chat bubbles
 * - Links and nodes
 * - Lightbulbs
 * - Sparkles and stars
 * - Leaves
 * - Notifications
 * 
 * Fully responsive to active theme and accent colors via CSS variables:
 * --bg-pattern-icon-1 (muted sage)
 * --bg-pattern-icon-2 (pale olive)
 * --bg-pattern-icon-3 (warm beige)
 * --bg-pattern-icon-4 (subtle accent)
 * --bg-pattern-opacity
 */
export default function IllustratedBackground({
  className = '',
  opacity,
  patternSize = 460,
}: IllustratedBackgroundProps) {
  const generatedId = useId().replace(/:/g, '');
  const patternId = `clnch-pattern-${generatedId}`;

  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 pointer-events-none overflow-hidden select-none z-0 ${className}`}
      style={{
        opacity: opacity !== undefined ? opacity : 'var(--bg-pattern-opacity, 0.16)',
        transition: 'opacity 0.3s ease',
      }}
    >
      <svg
        className="w-full h-full"
        xmlns="http://www.w3.org/2000/svg"
        style={{ width: '100%', height: '100%' }}
      >
        <defs>
          <pattern
            id={patternId}
            width={patternSize}
            height={patternSize}
            patternUnits="userSpaceOnUse"
          >
            {/* 1. CLNCH Folded Paper Airplane (Brand Emblem) */}
            <g
              transform="translate(42, 48) rotate(-18)"
              stroke="var(--bg-pattern-icon-1, #4A6B5D)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M2 11.5L21.5 2.5L12.5 21.5L10.5 13.5L2 11.5Z" />
              <path d="M21.5 2.5L10.5 13.5" />
              <path d="M10.5 13.5L14.5 17" />
            </g>

            {/* 2. Magnifying Glass */}
            <g
              transform="translate(185, 36) rotate(16)"
              stroke="var(--bg-pattern-icon-2, #6F8B76)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <circle cx="9" cy="9" r="6.5" />
              <path d="M14 14L20 20" />
            </g>

            {/* 3. Open Book / Notebook */}
            <g
              transform="translate(325, 55) rotate(-10)"
              stroke="var(--bg-pattern-icon-3, #B5A593)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M2 5C5 4 8 4 11 6V19C8 17 5 17 2 18V5Z" />
              <path d="M20 5C17 4 14 4 11 6V19C14 17 17 17 20 18V5Z" />
            </g>

            {/* 4. Sparkle / 4-Point Star */}
            <g
              transform="translate(415, 105) rotate(12)"
              stroke="var(--bg-pattern-icon-4, #F47316)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M10 2C10 6.5 14.5 10 19 10C14.5 10 10 13.5 10 18C10 13.5 5.5 10 1 10C5.5 10 10 6.5 10 2Z" />
            </g>

            {/* 5. Graduation Cap */}
            <g
              transform="translate(98, 145) rotate(-12)"
              stroke="var(--bg-pattern-icon-1, #4A6B5D)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M11 2L1 7L11 12L21 7L11 2Z" />
              <path d="M5 9V14C5 14 7.5 16.5 11 16.5C14.5 16.5 17 14 17 14V9" />
              <path d="M21 7V13.5" />
            </g>

            {/* 6. Chat Bubble */}
            <g
              transform="translate(230, 128) rotate(8)"
              stroke="var(--bg-pattern-icon-2, #6F8B76)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M18 12C18 15.3 14.4 18 10 18C8.8 18 7.6 17.8 6.5 17.3L2 19L3.3 15.2C2.5 14.3 2 13.2 2 12C2 8.7 5.6 6 10 6C14.4 6 18 8.7 18 12Z" />
            </g>

            {/* 7. Document with Folded Corner */}
            <g
              transform="translate(362, 168) rotate(-16)"
              stroke="var(--bg-pattern-icon-3, #B5A593)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M4 2H13L18 7V20C18 21.1 17.1 22 16 22H4C2.9 22 2 21.1 2 20V4C2 2.9 2.9 2 4 2Z" />
              <path d="M13 2V7H18" />
              <line x1="6" y1="12" x2="14" y2="12" />
              <line x1="6" y1="16" x2="12" y2="16" />
            </g>

            {/* 8. Globe */}
            <g
              transform="translate(48, 235) rotate(14)"
              stroke="var(--bg-pattern-icon-2, #6F8B76)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <circle cx="10" cy="10" r="8" />
              <line x1="2" y1="10" x2="18" y2="10" />
              <path d="M10 2C12.5 5 13.8 7.5 13.8 10C13.8 12.5 12.5 15 10 18C7.5 15 6.2 12.5 6.2 10C6.2 7.5 7.5 5 10 2Z" />
            </g>

            {/* 9. Second CLNCH Paper Airplane (Alternate angle & accent color) */}
            <g
              transform="translate(178, 218) rotate(26)"
              stroke="var(--bg-pattern-icon-4, #F47316)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M2 11.5L21.5 2.5L12.5 21.5L10.5 13.5L2 11.5Z" />
              <path d="M21.5 2.5L10.5 13.5" />
            </g>

            {/* 10. Clock */}
            <g
              transform="translate(295, 240) rotate(-6)"
              stroke="var(--bg-pattern-icon-1, #4A6B5D)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <circle cx="10" cy="10" r="8" />
              <polyline points="10 5 10 10 13.5 12" />
            </g>

            {/* 11. Organic Leaf */}
            <g
              transform="translate(418, 272) rotate(-22)"
              stroke="var(--bg-pattern-icon-2, #6F8B76)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M3 18C3 18 5 9 13 4C17 1.5 19 2 19 2C19 2 19.5 4 17 8C12 16 3 18 3 18Z" />
              <path d="M3 18L10 11" />
            </g>

            {/* 12. Lightbulb */}
            <g
              transform="translate(88, 335) rotate(15)"
              stroke="var(--bg-pattern-icon-3, #B5A593)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M6 14C4.5 12.8 3.5 11 3.5 9C3.5 5.4 6.4 2.5 10 2.5C13.6 2.5 16.5 5.4 16.5 9C16.5 11 15.5 12.8 14 14V16C14 16.6 13.6 17 13 17H7C6.4 17 6 16.6 6 16V14Z" />
              <line x1="8" y1="20" x2="12" y2="20" />
            </g>

            {/* 13. Bookmark Ribbon */}
            <g
              transform="translate(225, 320) rotate(-8)"
              stroke="var(--bg-pattern-icon-1, #4A6B5D)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M4 2H14C14.6 2 15 2.4 15 3V19L9.5 15.5L4 19V3C4 2.4 4.4 2 4 2Z" />
            </g>

            {/* 14. Briefcase */}
            <g
              transform="translate(348, 338) rotate(10)"
              stroke="var(--bg-pattern-icon-2, #6F8B76)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <rect x="2" y="6" width="18" height="13" rx="2" />
              <path d="M7 6V4C7 2.9 7.9 2 9 2H13C14.1 2 15 2.9 15 4V6" />
              <line x1="2" y1="11" x2="20" y2="11" />
            </g>

            {/* 15. Notification Bell */}
            <g
              transform="translate(44, 412) rotate(-14)"
              stroke="var(--bg-pattern-icon-3, #B5A593)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path d="M15 14C15 14 16 15 17 15H3C4 15 5 14 5 14V8C5 5.2 7.2 3 10 3C12.8 3 15 5.2 15 8V14Z" />
              <path d="M8.5 18C8.8 19.2 9.8 20 11 20C12.2 20 13.2 19.2 13.5 18" />
            </g>

            {/* 16. Checkmark */}
            <g
              transform="translate(162, 418) rotate(5)"
              stroke="var(--bg-pattern-icon-1, #4A6B5D)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <circle cx="9" cy="9" r="7.5" />
              <polyline points="5.5 9 8 11.5 12.5 6.5" />
            </g>

            {/* 17. Calendar */}
            <g
              transform="translate(278, 412) rotate(-12)"
              stroke="var(--bg-pattern-icon-4, #F47316)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <rect x="2" y="4" width="16" height="15" rx="2" />
              <line x1="6" y1="2" x2="6" y2="6" />
              <line x1="14" y1="2" x2="14" y2="6" />
              <line x1="2" y1="9" x2="18" y2="9" />
              <circle cx="6" cy="13" r="0.8" fill="currentColor" />
              <circle cx="10" cy="13" r="0.8" fill="currentColor" />
              <circle cx="14" cy="13" r="0.8" fill="currentColor" />
            </g>

            {/* 18. Connected Link Nodes */}
            <g
              transform="translate(394, 424) rotate(16)"
              stroke="var(--bg-pattern-icon-2, #6F8B76)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <circle cx="4" cy="4" r="2.5" />
              <circle cx="16" cy="7" r="2.5" />
              <circle cx="8" cy="16" r="2.5" />
              <line x1="6" y1="5.5" x2="14" y2="6.5" />
              <line x1="5.5" y1="6" x2="7.5" y2="14" />
            </g>

            {/* Supplementary subtle micro-stars for organic scatter */}
            <path
              d="M245 48L246 51L249 52L246 53L245 56L244 53L241 52L244 51Z"
              fill="var(--bg-pattern-icon-3, #B5A593)"
              opacity="0.8"
            />
            <path
              d="M135 265L136 268L139 269L136 270L135 273L134 270L131 269L134 268Z"
              fill="var(--bg-pattern-icon-1, #4A6B5D)"
              opacity="0.8"
            />
            <path
              d="M335 120L336 122L338 123L336 124L335 126L334 124L332 123L334 122Z"
              fill="var(--bg-pattern-icon-2, #6F8B76)"
              opacity="0.8"
            />
          </pattern>
        </defs>

        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    </div>
  );
}
