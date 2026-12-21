import type { DifficultyScale, SkiLevel } from '../model/model'

/**
 * Corrections applied on top of OpenStreetMap, written after checking a resort against its official
 * piste map (src/resorts/<id>/overrides.json). The official map wins. Names are compared with key().
 */
export interface ResortOverrides {
  /**
   * The resort's difficulty scale. "north_america": OSM easy is a green circle, intermediate a blue square,
   * advanced a black diamond, expert a double black (GREEN, BLUE, BLACK, DOUBLE_BLACK; no red). "europe":
   * novice green, easy blue, intermediate red, advanced and expert black. Default: from the bounds (scaleAt).
   */
  difficultyConvention?: DifficultyScale
  /** OSM name → official name. */
  renames?: Record<string, string>
  /**
   * OSM names the map doesn't use: their ways stay as unnamed links (a connection the map draws without
   * a name), so they route but aren't offered in search.
   */
  unnamed?: string[]
  /** Official name → official colour (wins over OSM's piste:difficulty). */
  difficultyByName?: Record<string, SkiLevel>
  /**
   * One OSM name used for runs of different colours that the map names apart:
   * OSM name → colour → official name. Keeps working when OSM splits ways (unlike `ways`).
   */
  namesByColour?: Record<string, Partial<Record<SkiLevel, string>>>
  /** Per-way fixes, by OSM way id. */
  ways?: WayOverride[]
  /** Connections the automatic snapping misses (they count as walks). */
  extraLinks?: ExtraLink[]
  /** Slopes on the official map that are missing from OSM. */
  addedSlopes?: AddedSlope[]
  /** Mid-stations: riders get on or off the lift `lift` at its point closest to `near` [lat, lon]. */
  liftStops?: { lift: string; near: [number, number] }[]
  /** Lifts that also carry skiers down (by name). */
  twoWayLifts?: string[]
  /** Junctions the data has and the official map doesn't: no way between the two places near `near`. */
  cutLinks?: CutLink[]
}

/** Separates places `a` and `b` within `radiusM` (default 150) of `near` [lat, lon], in both directions. */
export interface CutLink {
  a: string
  b: string
  near: [number, number]
  radiusM?: number
}

export interface WayOverride {
  osmId: number
  /** "" removes the name (the way stays as an unnamed link). */
  name?: string
  difficulty?: SkiLevel
  /** Drawn uphill in OSM: flip it. */
  reverse?: boolean
  exclude?: boolean
}

/** "start" = slope top / lift bottom, "end" = slope bottom / lift top. */
export type End = 'start' | 'end'

/** A slope from the `fromEnd` of place `from` to the `toEnd` of place `to`, through `via` points [lat, lon]. */
export interface AddedSlope {
  name: string
  difficulty: SkiLevel
  from: string
  to: string
  fromEnd?: End
  /** "nearest": join the closest point anywhere along `to` (a slope that runs into the middle of another). */
  toEnd?: End | 'nearest'
  via?: [number, number][]
}

/** Links the `fromEnd` of place `from` to the `toEnd` of place `to`. */
export interface ExtraLink {
  from: string
  to: string
  fromEnd?: End
  toEnd?: End
}
