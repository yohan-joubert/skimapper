import type { Place } from '../graph/places'
import { allows, buildOutgoing, graphScale, hardestOf, isConnector, levelOn, rankOn, SCALE_LEVELS, unknownLevel, type DifficultyScale, type ResortGraph, type SkiLevel } from '../model/model'
import { edgeGradients, flatStretches, isFlat } from './gradient'
import { summarize, type Step } from './summarizer'
import { edgeTimeS, SKIS, type Rider } from './travelTimes'

export const ROUTE_MODES = ['FASTEST', 'EASIEST', 'FEWEST_LIFTS'] as const
export type RouteMode = (typeof ROUTE_MODES)[number]
export const MODE_LABEL: Record<RouteMode, string> = { FASTEST: 'Fastest', EASIEST: 'Easiest', FEWEST_LIFTS: 'Fewest lifts' }

export interface RouteOption {
  /** Every mode that produced this route, e.g. [FASTEST, FEWEST_LIFTS]. */
  modes: RouteMode[]
  edges: number[]
  steps: Step[]
  totalTimeS: number
  liftCount: number
  hardest: SkiLevel | null
  /** Flat stretches of MIN_FLAT_M or more (gradient.ts): their total and the longest, in metres. */
  flatM: number
  longestFlatM: number
}

export type PlanResult =
  | { type: 'found'; options: RouteOption[]; destination: Place }
  /** levelThatWorks: the easiest harder level that has a route. withClosedLifts: closed lifts block it. */
  | { type: 'noRoute'; levelThatWorks: SkiLevel | null; withClosedLifts?: true }
  | { type: 'alreadyThere' }

const NONE: ReadonlySet<number> = new Set()
/** Fewest lifts: each lift costs this much extra (s). */
const LIFT_PENALTY_S = 900
/** On a snowboard, time on flat slope pieces counts this many times over, so routes avoid flats. */
const BOARD_FLAT_FACTOR = 2.5

/** Binary min-heap of (node, distance). */
class Heap {
  private nodes: number[] = []
  private dists: number[] = []
  get size() {
    return this.nodes.length
  }
  push(node: number, dist: number) {
    const { nodes, dists } = this
    let i = nodes.length
    nodes.push(node)
    dists.push(dist)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (dists[p] <= dist) break
      nodes[i] = nodes[p]
      dists[i] = dists[p]
      i = p
    }
    nodes[i] = node
    dists[i] = dist
  }
  pop(): [number, number] {
    const { nodes, dists } = this
    const top: [number, number] = [nodes[0], dists[0]]
    const lastNode = nodes.pop()!
    const lastDist = dists.pop()!
    const n = nodes.length
    if (n > 0) {
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        if (l >= n) break
        const r = l + 1
        const c = r < n && dists[r] < dists[l] ? r : l
        if (dists[c] >= lastDist) break
        nodes[i] = nodes[c]
        dists[i] = dists[c]
        i = c
      }
      nodes[i] = lastNode
      dists[i] = lastDist
    }
    return top
  }
}

/**
 * Dijkstra over the resort graph. Slopes harder than the skier's level are never used, nor lifts that
 * aren't running. Routes start at any start of the From place and end at any start of the To place.
 */
export class Router {
  private readonly outgoing: Int32Array[]
  /** Per edge: drop per metre, NaN when unknown (gradient.ts). */
  readonly gradients: Float32Array
  /** The resort's difficulty scale: levels are read on it (a red skier is blue in North America). */
  readonly scale: DifficultyScale

  constructor(private readonly graph: ResortGraph) {
    this.scale = graphScale(graph)
    this.outgoing = buildOutgoing(graph)
    this.gradients = edgeGradients(graph)
  }

  /** [closed]: way indices of lifts that aren't running. [rider]: skis, or a snowboard (avoids flats). */
  plan(from: Place, to: Place, level: SkiLevel, closed: ReadonlySet<number> = NONE, rider: Rider = SKIS): PlanResult {
    level = levelOn(this.scale, level)
    const sources = from.starts
    const targets = new Set(to.starts)
    if (from.id === to.id || sources.some((s) => targets.has(s))) return { type: 'alreadyThere' }

    const options: RouteOption[] = []
    for (const mode of ROUTE_MODES) {
      const path = this.shortestPath(sources, targets, level, mode, closed, rider)
      if (!path) continue
      const steps = summarize(this.graph, path, level, this.gradients, rider)
      const signature = steps.map((s) => `${s.kind}:${s.name}`).join('|')
      const same = options.find((o) => o.steps.map((s) => `${s.kind}:${s.name}`).join('|') === signature)
      if (same) {
        same.modes.push(mode)
        continue
      }
      const flat = flatStretches(this.graph, this.gradients, path)
      options.push({
        flatM: flat.totalM,
        longestFlatM: flat.longestM,
        modes: [mode],
        edges: path,
        steps,
        totalTimeS: steps.reduce((t, s) => t + s.durationS, 0),
        liftCount: steps.filter((s) => s.kind === 'LIFT').length,
        // From the raw edges: a short red piece folded into a blue step still counts.
        hardest: hardestOf(
          path
            .map((ei) => this.graph.edges[ei])
            .filter((e) => !isConnector(e) && this.graph.ways[e.way].kind === 'SLOPE')
            .map((e) => this.graph.ways[e.way].difficulty ?? unknownLevel(this.scale)),
        ),
      })
    }
    if (options.length > 0) return { type: 'found', options, destination: to }

    const levelThatWorks =
      SCALE_LEVELS[this.scale].filter((l) => rankOn(this.scale, l) > rankOn(this.scale, level)).find((l) => this.shortestPath(sources, targets, l, 'FASTEST', closed, rider) !== null) ?? null
    const withClosedLifts = closed.size > 0 && this.shortestPath(sources, targets, level, 'FASTEST', NONE, rider) !== null
    return withClosedLifts ? { type: 'noRoute', levelThatWorks, withClosedLifts } : { type: 'noRoute', levelThatWorks }
  }

  /** Edge indices of the cheapest path from any source to any target, or null. */
  shortestPath(sources: number[], targets: Set<number>, level: SkiLevel, mode: RouteMode, closed: ReadonlySet<number> = NONE, rider: Rider = SKIS): number[] | null {
    const n = this.graph.nodes.length
    const dist = new Float64Array(n).fill(Infinity)
    const prevEdge = new Int32Array(n).fill(-1)
    const queue = new Heap()
    for (const s of sources) {
      dist[s] = 0
      queue.push(s, 0)
    }
    while (queue.size > 0) {
      const [u, d] = queue.pop()
      if (d > dist[u]) continue
      if (targets.has(u)) return this.buildPath(u, prevEdge)
      for (const ei of this.outgoing[u]) {
        const c = this.cost(ei, level, mode, closed, rider)
        if (c === null) continue
        const e = this.graph.edges[ei]
        const nd = d + c
        if (nd < dist[e.to]) {
          dist[e.to] = nd
          prevEdge[e.to] = ei
          queue.push(e.to, nd)
        }
      }
    }
    return null
  }

  /** Nodes reachable from [sources] by a skier of [level]. */
  reachable(sources: number[], level: SkiLevel): Uint8Array {
    const seen = new Uint8Array(this.graph.nodes.length)
    const stack = [...sources]
    for (const s of sources) seen[s] = 1
    while (stack.length > 0) {
      const u = stack.pop()!
      for (const ei of this.outgoing[u]) {
        if (this.cost(ei, level, 'FASTEST') === null) continue
        const v = this.graph.edges[ei].to
        if (!seen[v]) {
          seen[v] = 1
          stack.push(v)
        }
      }
    }
    return seen
  }

  /** Walks back from [target]; sources have no previous edge (their distance is 0). */
  private buildPath(target: number, prevEdge: Int32Array): number[] {
    const path: number[] = []
    for (let v = target; prevEdge[v] !== -1; v = this.graph.edges[prevEdge[v]].from) path.push(prevEdge[v])
    return path.reverse()
  }

  /** Cost of an edge for [mode], or null if the skier can't use it. */
  private cost(edgeIndex: number, level: SkiLevel, mode: RouteMode, closed: ReadonlySet<number> = NONE, rider: Rider = SKIS): number | null {
    const e = this.graph.edges[edgeIndex]
    const gradient = this.gradients[edgeIndex]
    let time = edgeTimeS(this.graph, e, level, gradient, rider)
    if (isConnector(e)) return time
    const way = this.graph.ways[e.way]
    if (way.kind === 'SLOPE') {
      const diff = way.difficulty ?? unknownLevel(this.scale)
      if (!allows(levelOn(this.scale, level), diff)) return null
      if (rider.board && isFlat(gradient)) time *= BOARD_FLAT_FACTOR
      if (mode === 'EASIEST' && level !== 'GREEN') {
        const margin = rankOn(this.scale, level) - rankOn(this.scale, diff)
        return time * (margin === 0 ? 3 : margin === 1 ? 1.3 : 1)
      }
      return time
    }
    if (closed.has(e.way)) return null
    return mode === 'FEWEST_LIFTS' ? time + LIFT_PENALTY_S : time
  }
}
