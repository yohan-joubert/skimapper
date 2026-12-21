import { distance, polylineLengthM } from '../model/geo'
import {
  levelFromOsm,
  levelFromOsmNorthAmerica,
  scaleAt,
  liftTypeFromOsm,
  type Bounds,
  type Edge,
  type LatLon,
  type ResortGraph,
  type SkiLevel,
  type Way,
} from '../model/model'
import { key } from '../model/names'
import type { RawData } from '../skidata/skidata'
import type { AddedSlope, CutLink, End, ExtraLink, ResortOverrides } from './overrides'

export interface BuilderOptions {
  /** Nodes of different ways closer than this are linked. */
  snapRadiusM: number
  /** Lift stations are linked to slopes up to this far: OSM often puts stations 100–300 m from the pistes. */
  stationRadiusM: number
  /** Around a station, only slope nodes within this of the closest one are linked. */
  stationSlackM: number
  /** Slope starts near a lift top (and slope ends near a lift bottom) are linked up to this far. */
  stationEndpointRadiusM: number
}

const DEFAULTS: BuilderOptions = { snapRadiusM: 40, stationRadiusM: 350, stationSlackM: 60, stationEndpointRadiusM: 200 }

/** Lift pieces whose ends are this close are one ride (tunnels, mid-stations). */
const LIFT_CHAIN_M = 30

export interface BuildInput {
  id: string
  name: string
  bounds: Bounds
  data: RawData
  overrides?: ResortOverrides
  options?: Partial<BuilderOptions>
}

/**
 * Builds the routable graph:
 * - Slopes: one edge per pair of consecutive nodes, in drawing order (OSM draws pistes downhill).
 * - Lifts: one edge bottom → top. Pieces of one lift are chained into one ride.
 * - Overrides from the official map: names, colours, direction, removals, added slopes and links.
 * - Connectors: OSM slopes and lifts rarely share nodes, so short links are added (snapping), and
 *   lift stations are linked to the slopes around them.
 */
export function buildGraph(input: BuildInput): ResortGraph {
  const opt = { ...DEFAULTS, ...input.options }
  const ov = input.overrides ?? {}
  const wayFix = new Map((ov.ways ?? []).map((w) => [w.osmId, w]))
  const renames = new Map(Object.entries(ov.renames ?? {}).map(([k, v]) => [key(k), v]))
  const unnamed = new Set((ov.unnamed ?? []).map(key))
  const byColour = new Map(Object.entries(ov.namesByColour ?? {}).map(([k, v]) => [key(k), v]))
  const colourOf = new Map(Object.entries(ov.difficultyByName ?? {}).map(([k, v]) => [key(k), v]))
  const scale = ov.difficultyConvention ?? scaleAt(input.bounds)
  const toLevel = scale === 'north_america' ? levelFromOsmNorthAmerica : levelFromOsm

  const nodes: LatLon[] = []
  const nodeIndex = new Map<number, number>()
  const indexOf = (osmId: number): number | null => {
    const known = nodeIndex.get(osmId)
    if (known !== undefined) return known
    const n = input.data.nodes.get(osmId)
    if (!n) return null
    nodes.push(n.ele === undefined ? { lat: n.lat, lon: n.lon } : { lat: n.lat, lon: n.lon, ele: n.ele })
    nodeIndex.set(osmId, nodes.length - 1)
    return nodes.length - 1
  }

  let ways: Way[] = []
  for (const w of input.data.ways) {
    const t = w.tags
    const fix = wayFix.get(w.id)
    if (fix?.exclude) continue
    const isSlope = t['piste:type'] === 'downhill' && t.area !== 'yes'
    const liftType = liftTypeFromOsm(t.aerialway, t.railway)
    if (!isSlope && !liftType) continue
    const ids = w.nodes.map(indexOf).filter((n): n is number => n !== null)
    if (ids.length < 2) continue
    if (fix?.reverse) ids.reverse()

    let name: string | null = (isSlope ? (t.name ?? t['piste:name']) : (t.name ?? t.ref)) ?? null
    let difficulty: SkiLevel | null = isSlope ? toLevel(t['piste:difficulty']) : null
    if (name && unnamed.has(key(name))) name = null
    if (name) {
      const k = key(name)
      const colourNames = byColour.get(k)
      if (colourNames && difficulty && colourNames[difficulty]) name = colourNames[difficulty]!
      else if (renames.has(k)) name = renames.get(k)!
    }
    if (fix?.name !== undefined) name = fix.name || null
    if (isSlope && name && colourOf.has(key(name))) difficulty = colourOf.get(key(name))!
    if (isSlope && fix?.difficulty) difficulty = fix.difficulty

    ways.push({
      osmId: w.id,
      kind: isSlope ? 'SLOPE' : 'LIFT',
      name: name?.trim() || null,
      difficulty,
      liftType: isSlope ? null : liftType,
      durationS: isSlope ? null : parseDuration(t['aerialway:duration']),
      detachable: t['aerialway:detachable'] === 'yes',
      nodes: ids,
    })
  }

  ways = chainLifts(ways, nodes)
  addMissingSlopes(ov.addedSlopes ?? [], ways, nodes)

  const cuts = ov.cutLinks ?? []
  splitSharedNodes(cuts, ways, nodes)

  applyLiftStops(ov, ways, nodes)

  const edges: Edge[] = []
  ways.forEach((way, wi) => {
    if (way.kind === 'LIFT') {
      // One edge between every pair of stops, in the riding direction (and back down on two-way lifts).
      const stops = way.stops ?? [0, way.nodes.length - 1]
      const legLength = (i: number, j: number) => polylineLengthM(way.nodes.slice(i, j + 1).map((n) => nodes[n]))
      way.lengthM = legLength(0, way.nodes.length - 1)
      for (let a = 0; a < stops.length; a++)
        for (let b = a + 1; b < stops.length; b++) {
          const lengthM = legLength(stops[a], stops[b])
          edges.push({ from: way.nodes[stops[a]], to: way.nodes[stops[b]], way: wi, lengthM })
          if (way.twoWay) edges.push({ from: way.nodes[stops[b]], to: way.nodes[stops[a]], way: wi, lengthM })
        }
    } else {
      for (let i = 1; i < way.nodes.length; i++) {
        const a = way.nodes[i - 1]
        const b = way.nodes[i]
        if (a !== b) edges.push({ from: a, to: b, way: wi, lengthM: distance(nodes[a], nodes[b]) })
      }
    }
  })

  const roles = nodeRoles(ways, nodes.length)
  addSnapLinks(opt, nodes, ways, roles, edges)
  addStationLinks(opt, nodes, ways, edges)
  addExtraLinks(ov.extraLinks ?? [], ways, nodes, edges)
  const kept = removeCutLinks(cuts, ways, nodes, edges)

  return {
    id: input.id,
    name: input.name,
    bounds: input.bounds,
    scale,
    nodes,
    ways,
    edges: dedupe(kept),
    osmTimestampMs: input.data.timestampMs,
  }
}

const first = (w: Way) => w.nodes[0]
const last = (w: Way) => w.nodes[w.nodes.length - 1]

/** The node at [end] of a way: start = slope top / lift bottom, end = slope bottom / lift top. */
const endNode = (w: Way, end: End | undefined, fallback: End) => ((end ?? fallback) === 'start' ? first(w) : last(w))

/** Mid-stations and two-way lifts from the overrides. */
function applyLiftStops(ov: ResortOverrides, ways: Way[], nodes: LatLon[]) {
  const named = (name: string) => ways.filter((w) => w.kind === 'LIFT' && w.name !== null && key(w.name) === key(name))
  for (const { lift, near } of ov.liftStops ?? []) {
    const point = { lat: near[0], lon: near[1] }
    for (const w of named(lift)) {
      let best = -1
      let bd = Infinity
      w.nodes.forEach((n, i) => {
        const d = distance(nodes[n], point)
        if (d < bd) {
          bd = d
          best = i
        }
      })
      if (best > 0 && best < w.nodes.length - 1 && bd <= 400) w.stops = [...new Set([0, ...(w.stops ?? []), best, w.nodes.length - 1])].sort((a, b) => a - b)
    }
  }
  for (const name of ov.twoWayLifts ?? []) for (const w of named(name)) w.twoWay = true
}

/** Joins pieces of the same lift whose ends meet into one ride. */
function chainLifts(ways: Way[], nodes: LatLon[]): Way[] {
  const out = ways.filter((w) => w.kind === 'SLOPE' || !w.name)
  const byName = new Map<string, Way[]>()
  for (const w of ways) if (w.kind === 'LIFT' && w.name) byName.set(key(w.name), [...(byName.get(key(w.name)) ?? []), w])
  for (const group of byName.values()) {
    const pieces = group.map((w) => ({ ...w, nodes: [...w.nodes] }))
    let merged = true
    while (merged) {
      merged = false
      outer: for (const a of pieces)
        for (const b of pieces) {
          if (a === b) continue
          if (distance(nodes[last(a)], nodes[first(b)]) <= LIFT_CHAIN_M) {
            a.nodes.push(...(last(a) === first(b) ? b.nodes.slice(1) : b.nodes))
            a.durationS = a.durationS !== null && b.durationS !== null ? a.durationS + b.durationS : null
            pieces.splice(pieces.indexOf(b), 1)
            merged = true
            break outer
          }
        }
    }
    out.push(...pieces)
  }
  return out
}

/** Slopes missing from OSM, drawn between two named places through `via` points. */
function addMissingSlopes(added: AddedSlope[], ways: Way[], nodes: LatLon[]) {
  const named = (name: string) => ways.filter((w) => w.name !== null && key(w.name) === key(name))
  added.forEach((a, i) => {
    // A name can cover several ways: join the closest ends (to the via points, if any).
    const froms = named(a.from).map((w) => endNode(w, a.fromEnd, 'end'))
    const tos = named(a.to).flatMap((w) => (a.toEnd === 'nearest' ? w.nodes : [endNode(w, a.toEnd, 'start')]))
    if (froms.length === 0 || tos.length === 0) return
    const via = (a.via ?? []).map(([lat, lon]) => nodes.push({ lat, lon }) - 1)
    const closest = (candidates: number[], target: number) =>
      candidates.reduce((b, n) => (distance(nodes[n], nodes[target]) < distance(nodes[b], nodes[target]) ? n : b))
    let from: number
    let to: number
    if (via.length > 0) {
      from = closest(froms, via[0])
      to = closest(tos, via[via.length - 1])
    } else {
      const pairs = froms.flatMap((f) => tos.filter((t) => t !== f).map((t) => [f, t] as const))
      if (pairs.length === 0) return
      ;[from, to] = pairs.reduce((b, p) => (distance(nodes[p[0]], nodes[p[1]]) < distance(nodes[b[0]], nodes[b[1]]) ? p : b))
    }
    // Via points read from the map have no height: interpolate between the two ends, by distance.
    const line = [from, ...via, to]
    const fromEle = nodes[from].ele
    const toEle = nodes[to].ele
    if (fromEle !== undefined && toEle !== undefined && via.length > 0) {
      const total = polylineLengthM(line.map((n) => nodes[n]))
      let along = 0
      for (let k = 1; k < line.length - 1; k++) {
        along += distance(nodes[line[k - 1]], nodes[line[k]])
        nodes[line[k]].ele = total > 0 ? fromEle + ((toEle - fromEle) * along) / total : fromEle
      }
    }
    ways.push({
      osmId: -(i + 1),
      kind: 'SLOPE',
      name: a.name,
      difficulty: a.difficulty,
      liftType: null,
      durationS: null,
      detachable: false,
      nodes: [from, ...via, to],
    })
  })
}

const SLOPE_START = 1
const SLOPE_END = 2
const SLOPE_MID = 4
const LIFT_BOTTOM = 8
const LIFT_TOP = 16
const LIFT_MID = 32

function nodeRoles(ways: Way[], n: number): Uint8Array {
  const roles = new Uint8Array(n)
  for (const w of ways) {
    w.nodes.forEach((node, i) => {
      const atStart = i === 0
      const atEnd = i === w.nodes.length - 1
      if (w.kind === 'SLOPE') roles[node] |= atStart ? SLOPE_START : atEnd ? SLOPE_END : SLOPE_MID
      else if (atStart || atEnd || w.stops?.includes(i) || w.twoWay) {
        // Two-way lifts and mid-stations: riders both get on and off there.
        if (w.twoWay || (!atStart && !atEnd)) roles[node] |= LIFT_BOTTOM | LIFT_TOP
        else roles[node] |= atStart ? LIFT_BOTTOM : LIFT_TOP
      } else roles[node] |= LIFT_MID
    })
  }
  return roles
}

/** Where a skier can leave from: a slope's bottom or a lift's top. */
const isExit = (r: number) => (r & (SLOPE_END | LIFT_TOP)) !== 0
/** Where a skier can join: a slope's top or a lift's bottom. */
const isEntry = (r: number) => (r & (SLOPE_START | LIFT_BOTTOM)) !== 0
/** Nodes a skier can stand on, outside lift rides. */
const isOnSnow = (r: number) => (r & (SLOPE_START | SLOPE_END | SLOPE_MID | LIFT_BOTTOM | LIFT_TOP)) !== 0

/**
 * Snapping: links nodes of different ways closer than snapRadiusM. A link must leave an exit (slope
 * end, lift top) or reach an entry (slope start, lift bottom), so skiers don't jump between two
 * slopes running side by side. Lifts are only boarded at the bottom and left at the top.
 */
function addSnapLinks(opt: BuilderOptions, nodes: LatLon[], ways: Way[], roles: Uint8Array, edges: Edge[]) {
  const wayOf = new Map<number, Set<number>>()
  ways.forEach((w, wi) => w.nodes.forEach((n) => (wayOf.get(n) ?? wayOf.set(n, new Set()).get(n)!).add(wi)))
  const candidates = [...wayOf.keys()].filter((n) => isOnSnow(roles[n]) && !(roles[n] & LIFT_MID && !(roles[n] & ~LIFT_MID)))
  if (candidates.length === 0) return
  const refLat = nodes[candidates[0]].lat
  const dLat = opt.snapRadiusM / 111_320
  const dLon = opt.snapRadiusM / (111_320 * Math.cos((refLat * Math.PI) / 180))
  const cell = (n: number) => `${Math.floor(nodes[n].lat / dLat)},${Math.floor(nodes[n].lon / dLon)}`
  const grid = new Map<string, number[]>()
  for (const n of candidates) (grid.get(cell(n)) ?? grid.set(cell(n), []).get(cell(n))!).push(n)

  for (const a of candidates) {
    const ra = roles[a]
    const ci = Math.floor(nodes[a].lat / dLat)
    const cj = Math.floor(nodes[a].lon / dLon)
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        for (const b of grid.get(`${ci + di},${cj + dj}`) ?? []) {
          if (a === b) continue
          const rb = roles[b]
          // Never board a lift at its top, and never step off a lift before its top.
          if (rb & LIFT_TOP && !(rb & ~(LIFT_TOP | LIFT_MID))) continue
          if (ra & LIFT_BOTTOM && !(ra & ~(LIFT_BOTTOM | LIFT_MID))) continue
          if (!isExit(ra) && !isEntry(rb)) continue
          const shared = [...wayOf.get(a)!].some((w) => wayOf.get(b)!.has(w))
          if (shared) continue
          const d = distance(nodes[a], nodes[b])
          if (d <= opt.snapRadiusM) edges.push({ from: a, to: b, way: -1, lengthM: d })
        }
      }
  }
}

/**
 * Lift stations: links slopes around a lift's bottom to it, and its top to the slopes around it,
 * up to stationRadiusM (keeping the nodes within stationSlackM of the closest), plus slope ends near
 * the bottom and slope starts near the top up to stationEndpointRadiusM, and the bottoms of other
 * lifts near its top (walks between lifts of the same base area).
 */
function addStationLinks(opt: BuilderOptions, nodes: LatLon[], ways: Way[], edges: Edge[]) {
  const slopes = ways.filter((w) => w.kind === 'SLOPE')
  const lifts = ways.filter((w) => w.kind === 'LIFT')

  /** The closest node of each slope near [station], filtered by stationSlackM. */
  const nearbySlopeNodes = (station: number): [number, number][] => {
    const best: [number, number][] = []
    for (const s of slopes) {
      let bn = -1
      let bd = Infinity
      for (const n of s.nodes) {
        const d = distance(nodes[station], nodes[n])
        if (d < bd) {
          bd = d
          bn = n
        }
      }
      if (bd <= opt.stationRadiusM && bn !== station) best.push([bn, bd])
    }
    if (best.length === 0) return []
    const closest = Math.min(...best.map((b) => b[1]))
    return best.filter((b) => b[1] <= Math.max(opt.snapRadiusM, closest + opt.stationSlackM))
  }

  // Every stop of a lift is a station: a bottom where riders board, a top where they get off. Mid-stations
  // and two-way lifts are both.
  const stations = lifts.flatMap((lift) => {
    const stops = lift.stops ?? [0, lift.nodes.length - 1]
    return stops.map((pos, i) => {
      const board = lift.twoWay || i < stops.length - 1
      const alight = lift.twoWay || i > 0
      return { lift, node: lift.nodes[pos], board, alight }
    })
  })
  for (const { lift, node, board, alight } of stations) {
    if (board) {
      for (const [n, d] of nearbySlopeNodes(node)) edges.push({ from: n, to: node, way: -1, lengthM: d })
      for (const sl of slopes) {
        const end = last(sl)
        const d = distance(nodes[end], nodes[node])
        if (end !== node && d <= opt.stationEndpointRadiusM) edges.push({ from: end, to: node, way: -1, lengthM: d })
      }
    }
    if (alight) {
      for (const [n, d] of nearbySlopeNodes(node)) edges.push({ from: node, to: n, way: -1, lengthM: d })
      for (const sl of slopes) {
        const start = first(sl)
        const d = distance(nodes[node], nodes[start])
        if (start !== node && d <= opt.stationEndpointRadiusM) edges.push({ from: node, to: start, way: -1, lengthM: d })
      }
      // Walks to the boarding points of other lifts close by.
      const others = stations
        .filter((o) => o.lift !== lift && o.board && o.node !== node)
        .map((o) => [o.node, distance(nodes[node], nodes[o.node])] as const)
        .filter(([, d]) => d <= opt.stationRadiusM)
      if (others.length > 0) {
        const closest = Math.min(...others.map((o) => o[1]))
        for (const [b, d] of others) if (d <= Math.max(opt.snapRadiusM, closest + opt.stationSlackM)) edges.push({ from: node, to: b, way: -1, lengthM: d })
      }
    }
  }
}

/** Links from the overrides: the closest pair of ends of two named places. */
function addExtraLinks(links: ExtraLink[], ways: Way[], nodes: LatLon[], edges: Edge[]) {
  const named = (name: string) => ways.filter((w) => w.name !== null && key(w.name) === key(name))
  for (const l of links) {
    const froms = named(l.from).map((w) => endNode(w, l.fromEnd, 'end'))
    const tos = named(l.to).map((w) => endNode(w, l.toEnd, 'start'))
    let best: [number, number, number] | null = null
    for (const f of froms)
      for (const t of tos) {
        const d = distance(nodes[f], nodes[t])
        if (f !== t && (!best || d < best[2])) best = [f, t, d]
      }
    if (best) edges.push({ from: best[0], to: best[1], way: -1, lengthM: best[2] })
  }
}

/** Node sets of the two sides of each cut, limited to nodes near the cut point. */
function cutSides(cut: CutLink, ways: Way[], nodes: LatLon[]): [Set<number>, Set<number>, number[], number[]] {
  const near = { lat: cut.near[0], lon: cut.near[1] }
  const radius = cut.radiusM ?? 150
  const waysOf = (name: string) => ways.map((w, i) => [w, i] as const).filter(([w]) => w.name !== null && key(w.name) === key(name)).map(([, i]) => i)
  const wa = waysOf(cut.a)
  const wb = waysOf(cut.b)
  const close = (ids: number[]) => new Set(ids.flatMap((i) => ways[i].nodes).filter((n) => distance(nodes[n], near) <= radius))
  return [close(wa), close(wb), wa, wb]
}

/** Where a cut's two places share a node, place `b` gets its own copy of it. */
function splitSharedNodes(cuts: CutLink[], ways: Way[], nodes: LatLon[]) {
  for (const cut of cuts) {
    const [a, b, , wb] = cutSides(cut, ways, nodes)
    for (const n of [...b].filter((n) => a.has(n))) {
      const copy = nodes.push({ ...nodes[n] }) - 1
      for (const wi of wb) ways[wi].nodes = ways[wi].nodes.map((x) => (x === n ? copy : x))
    }
  }
}

/** Drops connectors between the two places of each cut, near the cut point. */
function removeCutLinks(cuts: CutLink[], ways: Way[], nodes: LatLon[], edges: Edge[]): Edge[] {
  if (cuts.length === 0) return edges
  const sides = cuts.map((c) => cutSides(c, ways, nodes))
  return edges.filter((e) => e.way >= 0 || !sides.some(([a, b]) => (a.has(e.from) && b.has(e.to)) || (b.has(e.from) && a.has(e.to))))
}

function dedupe(edges: Edge[]): Edge[] {
  const seen = new Set<string>()
  return edges.filter((e) => {
    const k = `${e.from}>${e.to}>${e.way}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** OSM `aerialway:duration` is minutes ("7"), "mm:ss" or "hh:mm:ss". */
export function parseDuration(value: string | undefined): number | null {
  if (!value) return null
  const parts = value.trim().split(':').map(Number)
  if (parts.some((p) => Number.isNaN(p))) return null
  if (parts.length === 1) return parts[0] * 60
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return null
}
