import { distance } from '../model/geo'
import type { ResortGraph } from '../model/model'

/**
 * Slope gradients from the heights OpenSkiData adds to every point (a terrain model, accurate to a few
 * metres). One segment is too short to trust, so each edge gets the average drop over the edge plus
 * SMOOTH_M on each side along its run.
 */

/** Metres added on each side of an edge before measuring its drop. */
export const SMOOTH_M = 40
/** A run that climbs more than this from top to bottom has suspect heights (or a wrong direction the
 * map audit already fixed): its gradients are left unknown rather than trusted. */
const CLIMBING_RUN_M = 10

/** Below this gradient (drop per horizontal metre), a stretch counts as flat. */
export const FLAT_GRADIENT = 0.03
/** Flat stretches shorter than this aren't reported: momentum carries you through. */
export const MIN_FLAT_M = 100

/**
 * Gradient of every edge: drop per horizontal metre, positive downhill. NaN for lifts, connectors and
 * slopes without heights.
 */
export function edgeGradients(graph: ResortGraph): Float32Array {
  const out = new Float32Array(graph.edges.length).fill(NaN)
  // Per slope way: cumulative distance and height at each node.
  const profiles = new Map<number, { along: number[]; ele: number[]; index: Map<string, number> }>()
  graph.ways.forEach((way, wi) => {
    if (way.kind !== 'SLOPE' || way.nodes.length < 2) return
    const ele: number[] = []
    for (const n of way.nodes) {
      const e = graph.nodes[n].ele
      if (e === undefined) return
      ele.push(e)
    }
    if (ele[ele.length - 1] - ele[0] > CLIMBING_RUN_M) return
    const along = [0]
    for (let i = 1; i < way.nodes.length; i++) along.push(along[i - 1] + distance(graph.nodes[way.nodes[i - 1]], graph.nodes[way.nodes[i]]))
    const index = new Map<string, number>()
    for (let i = 1; i < way.nodes.length; i++) {
      const k = `${way.nodes[i - 1]}>${way.nodes[i]}`
      if (!index.has(k)) index.set(k, i)
    }
    profiles.set(wi, { along, ele, index })
  })
  graph.edges.forEach((e, ei) => {
    const p = profiles.get(e.way)
    if (!p) return
    const i = p.index.get(`${e.from}>${e.to}`)
    if (i === undefined) return
    const total = p.along[p.along.length - 1]
    const a = Math.max(0, p.along[i - 1] - SMOOTH_M)
    const b = Math.min(total, p.along[i] + SMOOTH_M)
    if (b - a < 1) return
    out[ei] = (heightAt(p.along, p.ele, a) - heightAt(p.along, p.ele, b)) / (b - a)
  })
  return out
}

/** Height at [s] metres along a profile, interpolated. */
function heightAt(along: number[], ele: number[], s: number): number {
  let lo = 0
  let hi = along.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (along[mid] <= s) lo = mid
    else hi = mid
  }
  const span = along[hi] - along[lo]
  return span > 0 ? ele[lo] + ((ele[hi] - ele[lo]) * (s - along[lo])) / span : ele[lo]
}

/** Is this edge part of a flat stretch? Unknown gradients are not flat. */
export const isFlat = (g: number) => g < FLAT_GRADIENT

/**
 * Length of the flat stretches of at least MIN_FLAT_M among consecutive [edges] (in travel order),
 * as [total, longest].
 */
export function flatStretches(graph: ResortGraph, gradients: Float32Array, edges: number[]): { totalM: number; longestM: number } {
  let totalM = 0
  let longestM = 0
  let run = 0
  const close = () => {
    if (run >= MIN_FLAT_M) {
      totalM += run
      longestM = Math.max(longestM, run)
    }
    run = 0
  }
  for (const ei of edges) {
    if (isFlat(gradients[ei])) run += graph.edges[ei].lengthM
    else close()
  }
  close()
  return { totalM, longestM }
}
