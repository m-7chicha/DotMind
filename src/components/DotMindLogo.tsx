interface DotMindLogoProps {
  className?: string;
  showBackdrop?: boolean;
}

/**
 * DOT MIND custom brand mark — a lateral anatomical brain silhouette formed
 * strictly out of connected knowledge nodes and synaptic relationship filaments.
 */
export function DotMindLogo({
  className = 'w-6 h-6 shrink-0',
  showBackdrop = false,
}: DotMindLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      role="img"
      aria-label="DOT MIND Neural Brain Logo"
    >
      {showBackdrop && (
        <rect
          x="1"
          y="1"
          width="62"
          height="62"
          rx="12"
          fill="#070707"
          stroke="#262626"
          strokeWidth="1.5"
        />
      )}

      {/* Outer cortical silhouette relations */}
      <g
        stroke="#94A3B8"
        strokeWidth="1.4"
        strokeOpacity="0.68"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 31 L14 21 L22 14 L33 12 L44 15 L51 23 L52 33 L47 40 L39 42 L32 39 L22 40 L14 37 Z" />
        <path d="M39 42 L45 45 L42 50 L35 49 L32 45 L32 39" />
        <path d="M32 45 L30 53 L34 53 L35 49" />
      </g>

      {/* Internal synaptic relationship web */}
      <g stroke="#E2E8F0" strokeWidth="1.05" strokeOpacity="0.48" strokeLinecap="round">
        <line x1="12" y1="31" x2="21" y2="27" />
        <line x1="22" y1="14" x2="21" y2="27" />
        <line x1="14" y1="37" x2="21" y2="27" />
        <line x1="21" y1="27" x2="22" y2="40" />
        <line x1="22" y1="14" x2="31" y2="22" />
        <line x1="33" y1="12" x2="31" y2="22" />
        <line x1="44" y1="15" x2="31" y2="22" />
        <line x1="21" y1="27" x2="30" y2="32" />
        <line x1="22" y1="40" x2="30" y2="32" />
        <line x1="30" y1="32" x2="32" y2="39" />
        <line x1="44" y1="15" x2="42" y2="26" />
        <line x1="51" y1="23" x2="42" y2="26" />
        <line x1="52" y1="33" x2="42" y2="26" />
        <line x1="30" y1="32" x2="42" y2="26" />
        <line x1="42" y1="26" x2="47" y2="40" />
        <line x1="42" y1="26" x2="39" y2="42" />
        <line x1="30" y1="32" x2="39" y2="42" />
        <line x1="35" y1="49" x2="45" y2="45" />
        <line x1="39" y1="42" x2="42" y2="50" />
      </g>

      {/* Primary illuminated synaptic pathway */}
      <g stroke="#38BDF8" strokeWidth="1.6" strokeOpacity="0.92" strokeLinecap="round">
        <line x1="14" y1="21" x2="21" y2="27" />
        <line x1="21" y1="27" x2="31" y2="22" />
        <line x1="31" y1="22" x2="42" y2="26" />
        <line x1="31" y1="22" x2="30" y2="32" />
      </g>

      {/* Outer cortical lobe nodes */}
      <circle cx="12" cy="31" r="2.2" fill="#38BDF8" />
      <circle cx="14" cy="21" r="2.4" fill="#38BDF8" />
      <circle cx="14" cy="37" r="2.0" fill="#F59E0B" />
      <circle cx="22" cy="14" r="2.2" fill="#10B981" />
      <circle cx="33" cy="12" r="2.3" fill="#10B981" />
      <circle cx="44" cy="15" r="2.2" fill="#A78BFA" />
      <circle cx="51" cy="23" r="2.1" fill="#A78BFA" />
      <circle cx="52" cy="33" r="2.2" fill="#A78BFA" />
      <circle cx="47" cy="40" r="1.9" fill="#A78BFA" />
      <circle cx="22" cy="40" r="2.1" fill="#F59E0B" />
      <circle cx="32" cy="39" r="2.0" fill="#EC4899" />
      <circle cx="39" cy="42" r="2.0" fill="#F43F5E" />

      {/* Cerebellum & brainstem nodes */}
      <circle cx="45" cy="45" r="1.8" fill="#F43F5E" />
      <circle cx="42" cy="50" r="1.8" fill="#F43F5E" />
      <circle cx="35" cy="49" r="1.8" fill="#F43F5E" />
      <circle cx="32" cy="45" r="1.7" fill="#EC4899" />
      <circle cx="30" cy="53" r="1.5" fill="#CBD5E1" />
      <circle cx="34" cy="53" r="1.5" fill="#CBD5E1" />

      {/* Inner hub nodes */}
      <circle cx="21" cy="27" r="2.9" fill="#FFFFFF" />
      <circle cx="31" cy="22" r="3.1" fill="#F5C451" />
      <circle cx="42" cy="26" r="2.6" fill="#FFFFFF" />
      <circle cx="30" cy="32" r="2.5" fill="#38BDF8" />
    </svg>
  );
}
