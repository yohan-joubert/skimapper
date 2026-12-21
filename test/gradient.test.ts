import { describe, expect, test } from 'vitest'
import { buildGraph } from '../src/core/graph/builder'
import { PlaceIndex } from '../src/core/graph/places'
import { edgeGradients, FLAT_GRADIENT, MIN_FLAT_M } from '../src/core/routing/gradient'
import { Router } from '../src/core/routing/router'
import { edgeTimeS, glideCapMs, SKIS, SNOWBOARD, steepFactor } from '../src/core/routing/travelTimes'
import { parseSkiData, type RawData } from '../src/core/skidata/skidata'
import { loadResort, place } from './helpers'

/**
 * A made-up mountain. From the top of Lift, two ways down to the bottom of Back:
 * - "Plat" (500 m, almost flat) then "Mur" (500 m, steep): short, but flat first;
 * - "Detour": about 4 km, an even 10 % all the way.
 * Points carry heights (metres); ways never share a point, the builder snaps them.
 */
function mountain() {
  const lines: { tags: Record<string, string>; pts: [number, number, number][] }[] = [
    { tags: { aerialway: 'chair_lift', name: 'Lift', 'aerialway:detachable': 'yes' }, pts: [[44.991, 6.0, 1600], [45.0, 6.0, 2000]] },
    { tags: { 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Plat' }, pts: [[45.0, 6.0001, 2000], [44.9978, 6.0001, 1999], [44.9955, 6.0001, 1998]] },
    { tags: { 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Mur' }, pts: [[44.9955, 6.0002, 1998], [44.991, 6.0002, 1601]] },
    { tags: { 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Detour' }, pts: [[45.0001, 6.0, 2000], [44.9955, 6.024, 1800], [44.991, 6.0003, 1600]] },
    { tags: { aerialway: 'drag_lift', name: 'Back' }, pts: [[44.991, 6.0004, 1600], [44.99, 6.0004, 1650]] },
  ]
  const data: RawData = { nodes: new Map(), ways: [], timestampMs: null }
  let id = 0
  lines.forEach((l, i) => {
    const nodes = l.pts.map(([lat, lon, ele]) => {
      data.nodes.set(++id, { id, lat, lon, ele })
      return id
    })
    data.ways.push({ id: i + 1, nodes, tags: l.tags })
  })
  const graph = buildGraph({ id: 't', name: 'Test', bounds: { south: 44.9, west: 5.9, north: 45.1, east: 6.1 }, data })
  const places = new PlaceIndex(graph)
  return { graph, places, router: new Router(graph), p: (name: string) => places.search(name)[0] }
}

describe('heights and gradients', () => {
  test('ski data files of version 2 carry heights; version 1 still loads, without them', () => {
    const v2 = parseSkiData(JSON.stringify({ v: 2, osmTimestamp: '2026-12-19T01:00:00Z', name: 't', runs: [{ o: 1, n: 'A', d: 'easy', c: [45000000, 6000000, 1000, 0], h: [20000, -55] }], lifts: [] }))
    expect([...v2.nodes.values()].map((n) => n.ele)).toEqual([2000, 1994.5])
    const v1 = parseSkiData(JSON.stringify({ v: 1, osmTimestamp: '2026-12-19T01:00:00Z', name: 't', runs: [{ o: 1, n: 'A', d: 'easy', c: [45000000, 6000000, 1000, 0] }], lifts: [] }))
    expect([...v1.nodes.values()].every((n) => n.ele === undefined)).toBe(true)
  })

  test('each slope edge gets its smoothed drop per metre; lifts get none', () => {
    const { graph } = mountain()
    const g = edgeGradients(graph)
    const of = (name: string) => graph.edges.map((e, i) => ({ e, g: g[i] })).filter((x) => x.e.way >= 0 && graph.ways[x.e.way].name === name).map((x) => x.g)
    for (const x of of('Plat')) expect(x).toBeLessThan(FLAT_GRADIENT)
    for (const x of of('Mur')) expect(x).toBeGreaterThan(0.7)
    for (const x of of('Detour')) expect(x).toBeGreaterThan(0.05)
    for (const x of of('Lift')) expect(Number.isNaN(x)).toBe(true)
  })

  test('times: flats are slow, slower on a board; steep pitches slow a skier at the limit', () => {
    expect(glideCapMs(0.005, SKIS)).toBeLessThan(3)
    expect(glideCapMs(0.005, SNOWBOARD)).toBeLessThan(glideCapMs(0.005, SKIS))
    expect(glideCapMs(0.2, SNOWBOARD)).toBe(Infinity)
    expect(steepFactor(0.2, 'BLACK')).toBe(1)
    expect(steepFactor(0.45, 'BLUE')).toBeLessThan(1)
    const { graph } = mountain()
    const g = edgeGradients(graph)
    const flatEdge = graph.edges.findIndex((e) => e.way >= 0 && graph.ways[e.way].name === 'Plat')
    const e = graph.edges[flatEdge]
    const noHeights = edgeTimeS(graph, e, 'BLUE')
    const skis = edgeTimeS(graph, e, 'BLUE', g[flatEdge], SKIS)
    const board = edgeTimeS(graph, e, 'BLUE', g[flatEdge], SNOWBOARD)
    expect(skis).toBeGreaterThan(noHeights * 1.5)
    expect(board).toBeGreaterThan(skis * 1.5)
  })

  test('skis take the short way over the flat; a snowboard takes the longer way without flats', () => {
    const r = mountain()
    const names = (board: boolean) => {
      const res = r.router.plan(r.p('Lift'), r.p('Back'), 'BLUE', undefined, board ? SNOWBOARD : SKIS)
      if (res.type !== 'found') throw new Error(res.type)
      const fastest = res.options.find((o) => o.modes.includes('FASTEST'))!
      return { steps: fastest.steps.filter((s) => s.kind === 'SLOPE').map((s) => s.name), flatM: fastest.flatM, longest: fastest.longestFlatM, stepFlat: fastest.steps.map((s) => s.longestFlatM) }
    }
    const skis = names(false)
    expect(skis.steps).toEqual(['Plat', 'Mur'])
    expect(skis.longest).toBeGreaterThan(400)
    expect(Math.max(...skis.stepFlat)).toBeGreaterThan(400)
    const board = names(true)
    expect(board.steps).toEqual(['Detour'])
    expect(board.flatM).toBe(0)
  })
})

describe('heights on real data (Tignes)', () => {
  const r = loadResort('tignes-val-disere')
  const g = r.router.gradients

  test('every slope node has a height, and most slope edges a gradient', () => {
    const slopeEdges = r.graph.edges.map((_, i) => i).filter((i) => r.graph.edges[i].way >= 0 && r.graph.ways[r.graph.edges[i].way].kind === 'SLOPE')
    const known = slopeEdges.filter((i) => !Number.isNaN(g[i])).length
    expect(known / slopeEdges.length).toBeGreaterThan(0.95)
  })

  test('long flat stretches show up where the terrain is flat (Santons, Johan Clarey…)', () => {
    const flatOn = (name: string) => {
      let longest = 0
      for (const way of r.graph.ways.keys()) {
        if (r.graph.ways[way].name !== name) continue
        let run = 0
        r.graph.edges.forEach((e, i) => {
          if (e.way !== way) return
          if (g[i] < FLAT_GRADIENT) run += e.lengthM
          else run = 0
          longest = Math.max(longest, run)
        })
      }
      return longest
    }
    // Per edge (smoothed over 40 m each side), the flats come out at 100–180 m: long enough to report.
    for (const n of ['Santons', 'Johan Clarey', 'Poney', 'Traversée du Laisinant']) expect(flatOn(n), n).toBeGreaterThanOrEqual(MIN_FLAT_M)
  })

  test('a snowboard never makes a route impossible, only slower or different', () => {
    for (const [a, b, lv] of [['Bollin', 'Daille', 'BLUE'], ['Solaise', 'Fornet', 'RED'], ['Chaudannes', 'Boisses', 'RED']] as const) {
      const skis = r.router.plan(place(r, a, 'LIFT'), place(r, b, 'LIFT'), lv)
      const board = r.router.plan(place(r, a, 'LIFT'), place(r, b, 'LIFT'), lv, undefined, SNOWBOARD)
      expect(board.type, `${a} → ${b}`).toBe(skis.type)
      if (skis.type === 'found' && board.type === 'found') {
        const t = (p: typeof skis) => p.options.find((o) => o.modes.includes('FASTEST'))!.totalTimeS
        expect(t(board)).toBeGreaterThanOrEqual(t(skis) - 1)
      }
    }
  })
})
