import { distance } from '../model/geo'
import type { EdgeKind, LiftType, ResortGraph, SkiLevel, Way } from '../model/model'
import { fold, key } from '../model/names'

/**
 * A named slope or lift the user can pick as start or destination. OSM often splits one piste into
 * several ways: they are grouped by name.
 */
export interface Place {
  id: string
  /** Name key, plus "|<nearest lift>" when one name is used in several places. */
  key: string
  name: string
  kind: EdgeKind
  difficulty: SkiLevel | null
  liftType: LiftType | null
  ways: number[]
  /** Slope tops / lift bottoms: where a route from or to this place starts or ends. */
  starts: number[]
  /** Slope bottoms / lift tops. */
  ends: number[]
  /** Set on the "My location" place (id MY_LOCATION_ID): the GPS fix it was made from. */
  position?: GpsFix
}

/** A GPS position, tied to the nearest point of the ski area. */
export interface GpsFix {
  lat: number
  lon: number
  accuracyM: number
  /** Distance from the position to the nearest routable point. */
  offsetM: number
  /** Name of a slope or lift at that point, to show where the route starts. */
  nearName: string | null
  atEpochMs: number
}

/** Ways of one name further apart than this are different places. */
const SAME_PLACE_M = 1_500

const first = (w: Way) => w.nodes[0]
const last = (w: Way) => w.nodes[w.nodes.length - 1]

export class PlaceIndex {
  readonly places: Place[]
  private readonly byIdMap: Map<string, Place>

  constructor(graph: ResortGraph) {
    const groups = new Map<string, { kind: EdgeKind; key: string; ways: number[] }>()
    graph.ways.forEach((way, index) => {
      if (way.name === null) return
      const k = key(way.name)
      const g = `${way.kind}\u0000${k}`
      if (!groups.has(g)) groups.set(g, { kind: way.kind, key: k, ways: [] })
      groups.get(g)!.ways.push(index)
    })
    const lifts = graph.ways.map((w, i) => ({ w, i })).filter((x) => x.w.kind === 'LIFT' && x.w.name !== null)
    const all: Place[] = []
    for (const { kind, key: k, ways } of groups.values()) {
      const clusters = cluster(graph, ways)
      for (const c of clusters) {
        const near = clusters.length > 1 ? nearestLift(graph, lifts, c) : null
        all.push(makePlace(graph, kind, k, c, near))
      }
    }
    // Two clusters near the same lift: number them.
    const seen = new Map<string, number>()
    for (const p of all) {
      const n = (seen.get(p.id) ?? 0) + 1
      seen.set(p.id, n)
      if (n > 1) p.id = `${p.id}#${n}`
    }
    this.places = all.sort((a, b) => (fold(a.name) < fold(b.name) ? -1 : fold(a.name) > fold(b.name) ? 1 : 0))
    this.byIdMap = new Map(this.places.map((p) => [p.id, p]))
  }

  byId(id: string): Place | undefined {
    return this.byIdMap.get(id)
  }

  /**
   * Places whose folded name contains every word of [query]. Names that start with it come first,
   * then shorter names. An empty query lists places alphabetically.
   */
  search(query: string, limit = 30): Place[] {
    const q = fold(query)
    if (!q) return this.places.slice(0, limit)
    const words = q.split(' ')
    const notPrefix = (p: Place) => (fold(p.name).startsWith(q) || key(p.name).startsWith(q) ? 0 : 1)
    return this.places
      .filter((p) => {
        const f = fold(p.name)
        return words.every((w) => f.includes(w))
      })
      .sort((a, b) => notPrefix(a) - notPrefix(b) || a.name.length - b.name.length)
      .slice(0, limit)
  }
}

/** Groups ways of one name into places: ways within SAME_PLACE_M of each other stay together. */
function cluster(graph: ResortGraph, ways: number[]): number[][] {
  const ends = (wi: number) => {
    const w = graph.ways[wi]
    const step = Math.max(1, Math.floor(w.nodes.length / 8))
    const pts = w.nodes.filter((_, i) => i % step === 0)
    return [...pts, last(w)].map((n) => graph.nodes[n])
  }
  const parent = ways.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const samples = ways.map(ends)
  for (let i = 0; i < ways.length; i++)
    for (let j = i + 1; j < ways.length; j++) {
      if (find(i) === find(j)) continue
      const close = samples[i].some((a) => samples[j].some((b) => distance(a, b) <= SAME_PLACE_M))
      if (close) parent[find(i)] = find(j)
    }
  const groups = new Map<number, number[]>()
  ways.forEach((w, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), w]))
  return [...groups.values()]
}

function nearestLift(graph: ResortGraph, lifts: { w: Way; i: number }[], ways: number[]): string | null {
  const own = new Set(ways)
  const point = graph.nodes[first(graph.ways[ways[0]])]
  let best: string | null = null
  let bd = Infinity
  for (const { w, i } of lifts) {
    if (own.has(i)) continue
    const d = Math.min(distance(point, graph.nodes[first(w)]), distance(point, graph.nodes[last(w)]))
    if (d < bd) {
      bd = d
      best = w.name
    }
  }
  return best
}

function makePlace(graph: ResortGraph, kind: EdgeKind, k: string, ways: number[], near: string | null): Place {
  const ws = ways.map((i) => graph.ways[i])
  // The most common spelling; colour and lift type of the longest piece.
  const counts = new Map<string, number>()
  for (const w of ws) counts.set(w.name!, (counts.get(w.name!) ?? 0) + 1)
  const name = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const main = ws.reduce((a, b) => (b.nodes.length > a.nodes.length ? b : a))
  // A start is a slope top / lift bottom no other piece of the same place flows into.
  const startsAll = ws.map(first)
  const endsAll = ws.map(last)
  const innerEnds = new Set(endsAll)
  const innerStarts = new Set(startsAll)
  let starts = startsAll.filter((n) => !innerEnds.has(n))
  let ends = endsAll.filter((n) => !innerStarts.has(n))
  if (starts.length === 0) starts = startsAll
  if (ends.length === 0) ends = endsAll
  const placeKey = near ? `${k}|${key(near)}` : k
  return {
    id: `${kind}:${placeKey}`,
    key: placeKey,
    name: near ? `${name} near ${near}` : name,
    kind,
    difficulty: kind === 'SLOPE' ? main.difficulty : null,
    liftType: kind === 'LIFT' ? main.liftType : null,
    ways,
    starts: [...new Set(starts)],
    ends: [...new Set(ends)],
  }
}
