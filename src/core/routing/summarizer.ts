import { isConnector, LEVEL_LABEL, type Edge, type EdgeKind, type LiftType, type ResortGraph, type SkiLevel, type Way } from '../model/model'
import { flatStretches } from './gradient'
import { edgeTimeS, SKIS, type Rider } from './travelTimes'

/** One instruction: "Take X", "Ski Y", "Short traverse". */
export interface Step {
  kind: EdgeKind
  name: string
  difficulty: SkiLevel | null
  liftType: LiftType | null
  durationS: number
  lengthM: number
  edges: number[]
  /** False for "Unnamed blue run"-style steps. */
  named: boolean
  /** Slopes: flat stretches of MIN_FLAT_M or more in this step (metres in all, and the longest). */
  flatM: number
  longestFlatM: number
}

/** Slope pieces shorter than this fold into a neighbouring step. */
const MINOR_SLOPE_M = 200
/** Unnamed slope pieces shorter than this fold too. */
const MINOR_UNNAMED_SLOPE_M = 600
/** Connectors shorter than this fold. */
const MINOR_CONNECTOR_M = 60

const kindOf = (graph: ResortGraph, e: Edge): EdgeKind => (isConnector(e) ? 'CONNECTOR' : graph.ways[e.way].kind)

function displayName(way: Way): string {
  if (way.name) return way.name
  if (way.kind === 'LIFT') return 'Unnamed lift'
  return way.difficulty ? `Unnamed ${LEVEL_LABEL[way.difficulty].toLowerCase()} run` : 'Unnamed run'
}

/**
 * Turns an edge path into a few readable steps: consecutive edges on the same way merge, and short
 * pieces (OSM splits pistes into many small ways and junction links) fold into a neighbouring step.
 */
export function summarize(graph: ResortGraph, path: number[], level: SkiLevel, gradients?: Float32Array, rider: Rider = SKIS): Step[] {
  let steps = mergeRuns(
    path.map((ei): Step => {
      const e = graph.edges[ei]
      const way = isConnector(e) ? null : graph.ways[e.way]
      return {
        kind: kindOf(graph, e),
        name: way ? displayName(way) : 'Short traverse',
        difficulty: way?.difficulty ?? null,
        liftType: way?.liftType ?? null,
        durationS: edgeTimeS(graph, e, level, gradients?.[ei] ?? NaN, rider),
        lengthM: e.lengthM,
        edges: [ei],
        named: way?.name != null,
        flatM: 0,
        longestFlatM: 0,
      }
    }),
  )
  // Fold minor steps into a neighbour until nothing changes.
  for (let changed = true; changed && steps.length > 1; ) {
    changed = false
    const i = steps.findIndex(isMinor)
    if (i < 0) break
    const target = foldTarget(steps, i)
    if (target === null) break
    const into = steps[target]
    const minor = steps[i]
    steps[target] = {
      ...into,
      durationS: into.durationS + minor.durationS,
      lengthM: into.lengthM + minor.lengthM,
      edges: target < i ? [...into.edges, ...minor.edges] : [...minor.edges, ...into.edges],
    }
    steps.splice(i, 1)
    steps = mergeRuns(steps)
    changed = true
  }
  if (!gradients) return steps
  return steps.map((s) => {
    if (s.kind !== 'SLOPE') return s
    const flat = flatStretches(graph, gradients, s.edges)
    return { ...s, flatM: flat.totalM, longestFlatM: flat.longestM }
  })
}

function isMinor(s: Step): boolean {
  if (s.kind === 'CONNECTOR') return s.lengthM < MINOR_CONNECTOR_M
  if (s.kind === 'SLOPE') return s.lengthM < (s.named ? MINOR_SLOPE_M : MINOR_UNNAMED_SLOPE_M)
  return false
}

/** The neighbour a minor step folds into: a slope neighbour first, the longer one if both are. */
function foldTarget(steps: Step[], i: number): number | null {
  const candidates = [i - 1, i + 1].filter((j) => j >= 0 && j < steps.length && steps[j].kind !== 'LIFT')
  const nonMinor = candidates.filter((j) => !isMinor(steps[j]))
  const pool = nonMinor.length > 0 ? nonMinor : candidates
  if (pool.length === 0) return null
  // Prefer a slope of the same kind, then the longer neighbour.
  return pool.sort((a, b) => Number(steps[b].kind === steps[i].kind) - Number(steps[a].kind === steps[i].kind) || steps[b].lengthM - steps[a].lengthM)[0]
}

/** Merges consecutive steps on the same named way (or the same unnamed kind and colour). */
function mergeRuns(steps: Step[]): Step[] {
  const out: Step[] = []
  for (const s of steps) {
    const prev = out[out.length - 1]
    if (prev && prev.kind === s.kind && prev.name === s.name && (s.kind !== 'LIFT' || prev.edges.length === 0)) {
      out[out.length - 1] = { ...prev, durationS: prev.durationS + s.durationS, lengthM: prev.lengthM + s.lengthM, edges: [...prev.edges, ...s.edges] }
    } else out.push(s)
  }
  return out
}
