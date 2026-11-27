import React, { useId } from "react";

export interface PayvifyLogoProps {
  variant?: "full" | "mark";
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
  showTagline?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: {
    box: 28,
    textClass: "text-[1.05rem]",
    taglineClass: "text-[9px]",
    gapClass: "gap-2",
  },
  md: {
    box: 34,
    textClass: "text-[1.2rem]",
    taglineClass: "text-[10px]",
    gapClass: "gap-2.5",
  },
  lg: {
    box: 44,
    textClass: "text-[1.55rem]",
    taglineClass: "text-[11px]",
    gapClass: "gap-3",
  },
} as const;

/**
 * Institutional Fintech Monogram & Wordmark for Payvify (2026 Obsidian Identity).
 *
 * Geometry (viewBox="0 0 32 32"):
 * - Crisp Obsidian #05070B squircle container (rx="7.5") with a 1px specular border gradient.
 * - Two precision 4px-weight architectural vectors forming a geometric "P" separated by a
 *   razor-sharp 45-degree negative-space split channel:
 *     1. Primary Merchant Pillar & Forward Beam (#F8FAFC pure crisp white)
 *     2. Atomic Routing Loop (#10B981 -> #06B6D4 emerald-cyan gradient)
 * - Uses React useId() so multiple logo instances on one page never collide on SVG gradient IDs.
 */
export function PayvifyLogo({
  variant = "full",
  size = "md",
  showWordmark,
  showTagline = false,
  className = "",
}: PayvifyLogoProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const accentGradId = `pvf-accent-${uid}`;
  const borderGradId = `pvf-border-${uid}`;

  const cfg = SIZE_MAP[size];
  const renderWordmark =
    showWordmark !== undefined ? showWordmark : variant === "full";

  return (
    <span
      className={`inline-flex items-center select-none ${cfg.gapClass} ${className}`}
    >
      <svg
        width={cfg.box}
        height={cfg.box}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden={renderWordmark ? "true" : undefined}
        role={!renderWordmark ? "img" : undefined}
        aria-label={!renderWordmark ? "Payvify" : undefined}
        className="shrink-0"
      >
        <defs>
          <linearGradient
            id={borderGradId}
            x1="2"
            y1="1"
            x2="30"
            y2="31"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.18" />
            <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.32" />
          </linearGradient>
          <linearGradient
            id={accentGradId}
            x1="15"
            y1="10.5"
            x2="25"
            y2="20.5"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
        </defs>

        {/* Obsidian Rounded-Square Container */}
        <rect x="1" y="1" width="30" height="30" rx="7.5" fill="#05070B" />
        <rect
          x="1.5"
          y="1.5"
          width="29"
          height="29"
          rx="7"
          stroke={`url(#${borderGradId})`}
          strokeWidth="1"
        />

        {/* Primary Merchant Rail: Vertical Architectural Stem + Upper Forward Beam (#F8FAFC) */}
        <path
          d="M8.5 8.5C8.5 7.94772 8.94772 7.5 9.5 7.5H18.5C20.48 7.5 22.14 8.32 23.16 9.68L20.06 12.78C19.54 11.98 18.66 11.5 17.55 11.5H12.5V23.5C12.5 24.0523 12.0523 24.5 11.5 24.5H9.5C8.94772 24.5 8.5 24.0523 8.5 23.5V8.5Z"
          fill="#F8FAFC"
        />

        {/* Secondary Protocol Split Vector: Precision Diagonal-Cut P Loop (#10B981 -> #06B6D4) */}
        <path
          d="M24.22 11.24C24.67 12.15 24.9 13.19 24.9 14.3C24.9 17.82 22.12 20.5 18.45 20.5H14.25L16.25 16.5H18.25C19.74 16.5 20.9 15.56 20.9 14.25C20.9 13.94 20.84 13.65 20.73 13.39L24.22 11.24Z"
          fill={`url(#${accentGradId})`}
        />
      </svg>

      {renderWordmark && (
        <span className="inline-flex flex-col leading-none">
          <span
            className={`font-sans font-bold tracking-[-0.03em] text-[#F8FAFC] ${cfg.textClass}`}
          >
            Payvify
          </span>
          {showTagline && (
            <span
              className={`font-mono uppercase tracking-[0.12em] text-emerald-400 mt-1 ${cfg.taglineClass}`}
            >
              Non-Custodial Router
            </span>
          )}
        </span>
      )}
    </span>
  );
}
