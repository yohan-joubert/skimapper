/**
 * Slope colours and skier levels, from easiest to hardest. A resort uses one scale: European (green, blue,
 * red, black) or North American (green circle, blue square, black diamond, double black diamond).
 */
export const LEVELS = ['GREEN', 'BLUE', 'RED', 'BLACK', 'DOUBLE_BLACK'] as const
export type SkiLevel = (typeof LEVELS)[number]

export const LEVEL_LABEL: Record<SkiLevel, string> = { GREEN: 'Green', BLUE: 'Blue', RED: 'Red', BLACK: 'Black', DOUBLE_BLACK: 'Double black' }
export const LEVEL_EMOJI: Record<SkiLevel, string> = { GREEN: '🟢', BLUE: '🔵', RED: '🔴', BLACK: '⚫', DOUBLE_BLACK: '⚫⚫' }

export type DifficultyScale = 'europe' | 'north_america'

/** The levels a resort's map uses. */
export const SCALE_LEVELS: Record<DifficultyScale, readonly SkiLevel[]> = {
  europe: ['GREEN', 'BLUE', 'RED', 'BLACK'],
  north_america: ['GREEN', 'BLUE', 'BLACK', 'DOUBLE_BLACK'],
}

/** North American scale for areas centred in the United States, Canada or Mexico; European elsewhere. */
export function scaleAt(b: Bounds): DifficultyScale {
  const lat = (b.south + b.north) / 2
  const lon = (b.west + b.east) / 2
  return lon > -170 && lon < -50 && lat > 14 && lat < 75 ? 'north_america' : 'europe'
}

export const graphScale = (g: Pick<ResortGraph, 'scale' | 'bounds'>): DifficultyScale => g.scale ?? scaleAt(g.bounds)

/** [level] on [scale]: the hardest level of the scale not above it (red → blue in North America, double black → black in Europe). */
export function levelOn(scale: DifficultyScale, level: SkiLevel): SkiLevel {
  let best: SkiLevel = 'GREEN'
  for (const l of SCALE_LEVELS[scale]) if (ordinal(l) <= ordinal(level)) best = l
  return best
}

/** Position of [level] on [scale] (0 = green): one step on the scale is one level, red or not. */
export const rankOn = (scale: DifficultyScale, level: SkiLevel): number => SCALE_LEVELS[scale].indexOf(levelOn(scale, level))

/** Colour assumed for slopes without a tag: one below the top, so beginners avoid them. */
export const unknownLevel = (scale: DifficultyScale): SkiLevel => (scale === 'north_america' ? 'BLACK' : 'RED')

export const ordinal = (l: SkiLevel): number => LEVELS.indexOf(l)

/** A skier of [level] may ski any slope at or below it. */
export const allows = (level: SkiLevel, slope: SkiLevel): boolean => ordinal(slope) <= ordinal(level)

/** The hardest of the given levels, or null. */
export function hardestOf(levels: Iterable<SkiLevel | null | undefined>): SkiLevel | null {
  let best: SkiLevel | null = null
  for (const l of levels) if (l && (best === null || ordinal(l) > ordinal(best))) best = l
  return best
}

/** OSM difficulty → colour in North America (green circle, blue square, black diamond, double black). */
export function levelFromOsmNorthAmerica(value: string | undefined | null): SkiLevel | null {
  switch (value?.trim().toLowerCase()) {
    case 'novice':
    case 'easy':
      return 'GREEN'
    case 'intermediate':
      return 'BLUE'
    case 'advanced':
      return 'BLACK'
    case 'expert':
    case 'freeride':
    case 'extreme':
      return 'DOUBLE_BLACK'
    default:
      return null
  }
}

/** OSM `piste:difficulty` → colour (European scale), or null when missing or unknown. */
export function levelFromOsm(value: string | undefined | null): SkiLevel | null {
  switch (value?.trim().toLowerCase()) {
    case 'novice':
      return 'GREEN'
    case 'easy':
      return 'BLUE'
    case 'intermediate':
      return 'RED'
    case 'advanced':
    case 'expert':
    case 'freeride':
    case 'extreme':
      return 'BLACK'
    default:
      return null
  }
}


export type EdgeKind = 'SLOPE' | 'LIFT' | 'CONNECTOR'
export type LiftType = 'CABLE_CAR' | 'GONDOLA' | 'CHAIR_LIFT' | 'DRAG_LIFT' | 'MAGIC_CARPET' | 'FUNICULAR' | 'OTHER'

export const LIFT_INFO: Record<LiftType, { label: string; defaultSpeedMs: number }> = {
  CABLE_CAR: { label: 'Cable car', defaultSpeedMs: 10 },
  GONDOLA: { label: 'Gondola', defaultSpeedMs: 5 },
  CHAIR_LIFT: { label: 'Chairlift', defaultSpeedMs: 2.5 },
  DRAG_LIFT: { label: 'Drag lift', defaultSpeedMs: 3 },
  MAGIC_CARPET: { label: 'Magic carpet', defaultSpeedMs: 0.8 },
  FUNICULAR: { label: 'Funicular', defaultSpeedMs: 8 },
  OTHER: { label: 'Lift', defaultSpeedMs: 3 },
}

/** OSM `aerialway` / `railway` → lift type, or null for what can't be ridden (zip lines, goods, pylons…). */
export function liftTypeFromOsm(aerialway: string | undefined, railway: string | undefined): LiftType | null {
  if (railway === 'funicular') return 'FUNICULAR'
  switch (aerialway) {
    case 'cable_car':
      return 'CABLE_CAR'
    case 'gondola':
    case 'mixed_lift':
      return 'GONDOLA'
    case 'chair_lift':
      return 'CHAIR_LIFT'
    case 'drag_lift':
    case 't-bar':
    case 'j-bar':
    case 'platter':
    case 'rope_tow':
      return 'DRAG_LIFT'
    case 'magic_carpet':
      return 'MAGIC_CARPET'
    default:
      return null
  }
}

export interface LatLon {
  lat: number
  lon: number
  /** Graph nodes: height in metres (OpenSkiData's terrain model), when the data has it. */
  ele?: number
}

export interface Bounds {
  south: number
  west: number
  north: number
  east: number
}

export interface Way {
  osmId: number
  kind: 'SLOPE' | 'LIFT'
  name: string | null
  difficulty: SkiLevel | null
  liftType: LiftType | null
  /** Ride time from OSM `aerialway:duration`. */
  durationS: number | null
  detachable: boolean
  /** Node indices, in travel order (slopes downhill, lifts bottom → top). */
  nodes: number[]
  /** Lifts: positions in `nodes` where riders get on or off (bottom, mid-stations, top). Default: both ends. */
  stops?: number[]
  /** Lifts: also ridden downhill, from any stop to a lower one. */
  twoWay?: boolean
  /** Lifts: the whole ride's length, to share `durationS` between the legs between stops. */
  lengthM?: number
}

/** `way` is an index into ResortGraph.ways, or -1 for a connector (a short walk or traverse). */
export interface Edge {
  from: number
  to: number
  way: number
  lengthM: number
}

export interface ResortGraph {
  id: string
  name: string
  bounds: Bounds
  nodes: LatLon[]
  ways: Way[]
  edges: Edge[]
  /** When the OSM data was produced (epoch ms), if known. */
  osmTimestampMs: number | null
  /** resortDataVersion() of a verified resort when this graph was built. */
  dataVersion?: string
  /** Difficulty scale of the slopes. Missing in graphs saved before double blacks: see graphScale(). */
  scale?: DifficultyScale
}

/**
 * A graph saved before scales existed, of a North American area: its slopes were read on the European
 * scale (easy = blue, intermediate = red). Moves them to the North American one. Experts can't be told
 * from advanced runs any more: they stay black until the area is updated.
 */
export function migrateScale(graph: ResortGraph): ResortGraph {
  if (graph.scale) return graph
  const scale = scaleAt(graph.bounds)
  if (scale === 'north_america' && !graph.dataVersion) {
    const move: Partial<Record<SkiLevel, SkiLevel>> = { BLUE: 'GREEN', RED: 'BLUE' }
    for (const w of graph.ways) if (w.difficulty && move[w.difficulty]) w.difficulty = move[w.difficulty]!
  }
  graph.scale = scale
  return graph
}

export const isConnector = (e: Edge): boolean => e.way === -1

/** Outgoing edge indices per node. */
export function buildOutgoing(graph: ResortGraph): Int32Array[] {
  const lists: number[][] = graph.nodes.map(() => [])
  graph.edges.forEach((e, i) => lists[e.from].push(i))
  return lists.map((l) => Int32Array.from(l))
}
