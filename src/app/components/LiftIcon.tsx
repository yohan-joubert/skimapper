import { LIFT_INFO, type LiftType } from '../../core/model/model'

/** The lift purple of route steps (stepColour). */
const BADGE = '#7b4fa8'
const INK = '#ffffff'

/** White line drawings on a 24×24 grid; the badge is drawn behind them. */
const GLYPH: Record<LiftType, React.ReactNode> = {
  // A large cabin with two windows, hanging from a steep cable.
  CABLE_CAR: (
    <>
      <path d="M3 7.5 21 3.5" />
      <path d="M12 5.5V9" />
      <rect x="6.5" y="9" width="11" height="9.5" rx="1.6" fill={INK} stroke="none" />
      <rect x="8" y="10.6" width="3.4" height="3.4" rx=".6" fill={BADGE} stroke="none" />
      <rect x="12.6" y="10.6" width="3.4" height="3.4" rx=".6" fill={BADGE} stroke="none" />
    </>
  ),
  // A small rounded cabin with one window.
  GONDOLA: (
    <>
      <path d="M3 7.5 21 3.5" />
      <path d="M12 5.5V9.2" />
      <rect x="8.2" y="9.2" width="7.6" height="9.3" rx="3.2" fill={INK} stroke="none" />
      <rect x="9.6" y="11" width="4.8" height="3.2" rx="1" fill={BADGE} stroke="none" />
    </>
  ),
  // A chair: hanger, backrest, seat and footrest.
  CHAIR_LIFT: (
    <>
      <path d="M3 7 21 3.5" />
      <path d="M12.5 5.2V9.5H8.2V15.5H16" />
      <path d="M16 15.5V13.8" />
      <path d="M14.5 15.5V19H17.5" />
    </>
  ),
  // A T-bar under a cable.
  DRAG_LIFT: (
    <>
      <path d="M3 7 21 3.5" />
      <path d="M12 5.3V16" />
      <circle cx="12" cy="8.6" r="1.3" fill={INK} stroke="none" />
      <path d="M7.5 16H16.5" />
      <path d="M7.5 16V17.5M16.5 16V17.5" />
    </>
  ),
  // A conveyor belt with an arrow.
  MAGIC_CARPET: (
    <>
      <rect x="3" y="13" width="18" height="5" rx="2.5" />
      <circle cx="5.6" cy="15.5" r=".9" fill={INK} stroke="none" />
      <circle cx="18.4" cy="15.5" r=".9" fill={INK} stroke="none" />
      <path d="M6.5 9H16.5M13.5 6 16.5 9 13.5 12" />
    </>
  ),
  // A railcar with two windows on a rising track, drawn level then tilted to the slope.
  FUNICULAR: (
    <g transform="rotate(-26.6 12 13.5)">
      <path d="M1.5 17.2H22.5" />
      <rect x="5.5" y="8.6" width="13" height="6.2" rx="1.5" fill={INK} stroke="none" />
      <rect x="7.1" y="10" width="4" height="2.7" rx=".5" fill={BADGE} stroke="none" />
      <rect x="12.9" y="10" width="4" height="2.7" rx=".5" fill={BADGE} stroke="none" />
      <circle cx="8.3" cy="15.6" r="1.1" fill={INK} stroke="none" />
      <circle cx="15.7" cy="15.6" r="1.1" fill={INK} stroke="none" />
    </g>
  ),
  OTHER: <path d="M12 18.5V6M7 11 12 6 17 11" />,
}

/** A lift type as a badge the size of one emoji, for lists and route steps. */
export function LiftIcon({ type, size = '1.25em' }: { type: LiftType | null; size?: string }) {
  const t = type ?? 'OTHER'
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role="img"
      aria-label={LIFT_INFO[t].label}
      className="inline-block shrink-0 align-middle"
      fill="none"
      stroke={INK}
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="24" height="24" rx="6" fill={BADGE} stroke="none" />
      {GLYPH[t]}
    </svg>
  )
}
