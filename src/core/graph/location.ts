import { distance } from '../model/geo'
import type { ResortGraph } from '../model/model'
import type { Place } from './places'

export const MY_LOCATION_ID = 'gps'
export const MY_LOCATION_NAME = 'My location'

/** Further than this from every slope and lift (plus the fix's accuracy), you're not in the ski area. */
export const MAX_OFFSET_M = 500
/** Routes may start or end at any point this much further than the nearest one. */
const SLACK_M = 30

export type LocateResult = { type: 'found'; place: Place } | { type: 'tooFar'; distanceM: number }

/**
 * The "My location" place for a GPS position: the routable points (nodes with an edge) nearest to it.
 * A route from it starts at one of them; a route to it ends there.
 */
export function locationPlace(graph: ResortGraph, fix: { lat: number; lon: number; accuracyM: number }, atEpochMs = Date.now()): LocateResult {
  const routable = new Uint8Array(graph.nodes.length)
  for (const e of graph.edges) routable[e.from] = routable[e.to] = 1
  const dist: { n: number; d: number }[] = []
  let best = Infinity
  // Cheap filter first: 0.05° is more than 3 km.
  for (let n = 0; n < graph.nodes.length; n++) {
    if (!routable[n]) continue
    const p = graph.nodes[n]
    if (Math.abs(p.lat - fix.lat) > 0.05 || Math.abs(p.lon - fix.lon) > 0.05) continue
    const d = distance(fix, p)
    dist.push({ n, d })
    if (d < best) best = d
  }
  if (best === Infinity) best = nearestAnywhere(graph, routable, fix)
  if (best > MAX_OFFSET_M + fix.accuracyM) return { type: 'tooFar', distanceM: best }
  const starts = dist.filter((x) => x.d <= best + SLACK_M).sort((a, b) => a.d - b.d).map((x) => x.n)
  return {
    type: 'found',
    place: {
      id: MY_LOCATION_ID,
      key: MY_LOCATION_ID,
      name: MY_LOCATION_NAME,
      kind: 'CONNECTOR',
      difficulty: null,
      liftType: null,
      ways: [],
      starts,
      ends: starts,
      position: { lat: fix.lat, lon: fix.lon, accuracyM: fix.accuracyM, offsetM: best, nearName: nameAt(graph, starts[0]), atEpochMs },
    },
  }
}

function nearestAnywhere(graph: ResortGraph, routable: Uint8Array, fix: { lat: number; lon: number }): number {
  let best = Infinity
  for (let n = 0; n < graph.nodes.length; n++) if (routable[n]) best = Math.min(best, distance(fix, graph.nodes[n]))
  return best
}

/** A slope or lift through [node]: lifts first (a station is a clearer landmark), then slopes. */
function nameAt(graph: ResortGraph, node: number): string | null {
  let slope: string | null = null
  for (const w of graph.ways) {
    if (w.name === null || !w.nodes.includes(node)) continue
    if (w.kind === 'LIFT') return w.name
    slope ??= w.name
  }
  return slope
}
