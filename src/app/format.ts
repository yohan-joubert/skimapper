import type { EdgeKind, LiftType, SkiLevel } from '../core/model/model'

export function formatDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60))
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
}

export function formatDistance(m: number): string {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`
}

export function liftEmoji(type: LiftType | null): string {
  switch (type) {
    case 'CABLE_CAR':
      return '🚡'
    case 'GONDOLA':
      return '🚠'
    case 'CHAIR_LIFT':
      return '🪑'
    case 'FUNICULAR':
      return '🚞'
    default:
      return '⬆️'
  }
}

const SLOPE_COLOUR: Record<SkiLevel, string> = { GREEN: '#2e9d4a', BLUE: '#1e6fd9', RED: '#d32f2f', BLACK: '#202124', DOUBLE_BLACK: '#000000' }

/** The colour a route step is drawn in: slope colour, purple for lifts, grey for walks. */
export function stepColour(kind: EdgeKind, difficulty: SkiLevel | null): string {
  if (kind === 'LIFT') return '#7b4fa8'
  if (kind === 'CONNECTOR') return '#9aa0a6'
  return SLOPE_COLOUR[difficulty ?? 'RED']
}
