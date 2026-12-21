import { graphScale, isConnector, LIFT_INFO, rankOn, unknownLevel, type DifficultyScale, type Edge, type LiftType, type ResortGraph, type SkiLevel } from '../model/model'

/** Rough time estimates, tuned to give sensible minutes rather than exact ones. */

/** Average skiing speed including short stops, by skier level (m/s, horizontal distance). */
const BASE_SPEED: Record<SkiLevel, number> = { GREEN: 4, BLUE: 6, RED: 7.5, BLACK: 9, DOUBLE_BLACK: 9.5 }
const WALK_SPEED_MS = 1.2
const CONNECTOR_FIXED_S = 20

/** Slower on a slope at your limit (×0.75) or one level below it on the resort's scale (×0.9). */
export function skiSpeedMs(level: SkiLevel, slope: SkiLevel, scale: DifficultyScale = 'europe'): number {
  const margin = rankOn(scale, level) - rankOn(scale, slope)
  const factor = margin === 0 ? 0.75 : margin === 1 ? 0.9 : 1
  return BASE_SPEED[level] * factor
}

export function waitS(type: LiftType | null): number {
  if (type === 'MAGIC_CARPET') return 30
  if (type === 'DRAG_LIFT') return 120
  return 180
}

export function liftSpeedMs(type: LiftType | null, detachable: boolean): number {
  if (type === 'CHAIR_LIFT') return detachable ? 5 : 2.3
  return LIFT_INFO[type ?? 'OTHER'].defaultSpeedMs
}

/** Skis or a snowboard: a board glides worse on flats and must be pushed or walked sooner. */
export interface Rider {
  board: boolean
}
export const SKIS: Rider = { board: false }
export const SNOWBOARD: Rider = { board: true }

/**
 * The fastest average speed a gradient allows (m/s), with stops and pushes: [gradient, speed] points,
 * interpolated; steeper than the last point, the skier's level limits the speed instead.
 * Uphill (negative) means skating, poling or, on a board, walking.
 */
const GLIDE: Record<'ski' | 'board', [number, number][]> = {
  ski: [[-0.05, 1.2], [0, 2.2], [0.02, 3], [0.04, 4.2], [0.06, 6], [0.08, 8.5], [0.1, 12]],
  board: [[-0.05, 0.9], [0, 1.1], [0.02, 1.5], [0.04, 2.8], [0.06, 4.8], [0.08, 7.5], [0.1, 12]],
}

export function glideCapMs(gradient: number, rider: Rider): number {
  const pts = GLIDE[rider.board ? 'board' : 'ski']
  if (gradient >= pts[pts.length - 1][0]) return Infinity
  if (gradient <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++) {
    const [g1, v1] = pts[i]
    if (gradient <= g1) {
      const [g0, v0] = pts[i - 1]
      return v0 + ((v1 - v0) * (gradient - g0)) / (g1 - g0)
    }
  }
  return Infinity
}

/** Gradient above which a skier of each level slows down further (steep pitches, more turns). */
const STEEP_FROM: Record<SkiLevel, number> = { GREEN: 0.15, BLUE: 0.25, RED: 0.35, BLACK: 0.5, DOUBLE_BLACK: 0.7 }

export function steepFactor(gradient: number, level: SkiLevel): number {
  const over = gradient - STEEP_FROM[level]
  return over > 0 ? Math.max(0.6, 1 - over * 1.5) : 1
}

/**
 * Seconds to travel [edge] for a skier of [level]. On a slope with a known [gradient] (drop per metre,
 * from gradient.ts), the speed is the lower of the level's speed (slower on pitches steep for that level)
 * and what the gradient allows on skis or a board.
 */
export function edgeTimeS(graph: ResortGraph, edge: Edge, level: SkiLevel, gradient = NaN, rider: Rider = SKIS): number {
  if (isConnector(edge)) return CONNECTOR_FIXED_S + edge.lengthM / WALK_SPEED_MS
  const way = graph.ways[edge.way]
  if (way.kind === 'LIFT') {
    // A leg between two stops takes its share of the tagged ride time.
    const ride = way.durationS !== null && way.lengthM ? (way.durationS * edge.lengthM) / way.lengthM : edge.lengthM / liftSpeedMs(way.liftType, way.detachable)
    return ride + waitS(way.liftType)
  }
  const scale = graphScale(graph)
  const base = skiSpeedMs(level, way.difficulty ?? unknownLevel(scale), scale)
  if (Number.isNaN(gradient)) return edge.lengthM / base
  return edge.lengthM / Math.min(base * steepFactor(gradient, level), glideCapMs(gradient, rider))
}
