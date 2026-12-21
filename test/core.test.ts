import { describe, expect, test } from 'vitest'
import { buildGraph, parseDuration } from '../src/core/graph/builder'
import { PlaceIndex } from '../src/core/graph/places'
import { levelFromOsm, liftTypeFromOsm } from '../src/core/model/model'
import { fold, key } from '../src/core/model/names'
import { Router } from '../src/core/routing/router'
import type { RawData } from '../src/core/skidata/skidata'

/** A tiny resort: lines of [lat, lon] points with OSM-style tags. Points are never shared. */
function resort(lines: { tags: Record<string, string>; pts: [number, number][] }[]) {
  const data: RawData = { nodes: new Map(), ways: [], timestampMs: null }
  let id = 0
  lines.forEach((l, i) => {
    const nodes = l.pts.map(([lat, lon]) => {
      data.nodes.set(++id, { id, lat, lon })
      return id
    })
    data.ways.push({ id: i + 1, nodes, tags: l.tags })
  })
  const graph = buildGraph({ id: 't', name: 'Test', bounds: { south: 44.9, west: 5.9, north: 45.1, east: 6.1 }, data })
  const places = new PlaceIndex(graph)
  return { graph, places, router: new Router(graph), p: (name: string) => places.search(name)[0] }
}

// Base Lift climbs from the base; from its top a red run (Rouge, starting ~20 m away: not a shared
// point) reaches the bottom of Second, and a green run (Verte) only goes back to the base.
const lines: { tags: Record<string, string>; pts: [number, number][] }[] = [
  { tags: { aerialway: 'chair_lift', name: 'TSD Base Lift', 'aerialway:detachable': 'yes' }, pts: [[45.0, 6.0], [45.01, 6.0]] as [number, number][] },
  { tags: { 'piste:type': 'downhill', 'piste:difficulty': 'intermediate', name: 'Rouge' }, pts: [[45.0101, 6.0002], [45.007, 6.004], [45.003, 6.008], [45.0001, 6.0101]] as [number, number][] },
  { tags: { aerialway: 'drag_lift', name: 'Second' }, pts: [[45.0, 6.0102], [45.008, 6.012]] as [number, number][] },
  { tags: { 'piste:type': 'downhill', 'piste:difficulty': 'novice', name: 'Verte' }, pts: [[45.0102, 5.9998], [45.005, 5.997], [45.0003, 5.9998]] as [number, number][] },
]

describe('model', () => {
  test('OSM difficulty → colour, unknown is null (routed as red)', () => {
    expect(['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'extreme'].map((v) => levelFromOsm(v))).toEqual(['GREEN', 'BLUE', 'RED', 'BLACK', 'BLACK', 'BLACK', 'BLACK'])
    expect(levelFromOsm(undefined)).toBeNull()
  })
  test('lift types', () => {
    expect(liftTypeFromOsm('t-bar', undefined)).toBe('DRAG_LIFT')
    expect(liftTypeFromOsm(undefined, 'funicular')).toBe('FUNICULAR')
    expect(liftTypeFromOsm('zip_line', undefined)).toBeNull()
  })
  test('fold and key', () => {
    expect(fold('Télésiège du Lac')).toBe('telesiege du lac')
    expect(key('TSD6 Aiguille Rouge')).toBe('aiguille rouge')
    expect(key('Boulevard des Échauds')).toBe('boulevard echauds')
    expect(key('Le Mur')).toBe('mur')
  })
  test('aerialway:duration', () => {
    expect(parseDuration('7')).toBe(420)
    expect(parseDuration('6:30')).toBe(390)
    expect(parseDuration('x')).toBeNull()
  })
})

describe('graph and routing', () => {
  const r = resort(lines)

  test('a slope starting near a lift top is connected (snapping)', () => {
    const plan = r.router.plan(r.p('Base Lift'), r.p('Second'), 'RED')
    expect(plan.type).toBe('found')
    if (plan.type !== 'found') return
    expect(plan.options[0].steps.map((s) => s.name)).toEqual(['TSD Base Lift', 'Rouge'])
    expect(plan.options[0].hardest).toBe('RED')
  })

  test('identical routes from several modes share one option', () => {
    const plan = r.router.plan(r.p('Base Lift'), r.p('Second'), 'BLACK')
    expect(plan.type === 'found' && plan.options.length === 1 && plan.options[0].modes).toEqual(['FASTEST', 'EASIEST', 'FEWEST_LIFTS'])
  })

  test('a green skier never takes a red slope, and is told which level works', () => {
    expect(r.router.plan(r.p('Base Lift'), r.p('Second'), 'GREEN')).toEqual({ type: 'noRoute', levelThatWorks: 'RED' })
  })

  test('closed lifts are skipped, and reported when they block the route', () => {
    const second = r.graph.ways.findIndex((w) => w.name === 'Second')
    const base = r.graph.ways.findIndex((w) => w.name === 'TSD Base Lift')
    expect(r.router.plan(r.p('Rouge'), r.p('Second'), 'RED', new Set([second])).type).toBe('found')
    expect(r.router.plan(r.p('Base Lift'), r.p('Second'), 'RED', new Set([base]))).toEqual({ type: 'noRoute', levelThatWorks: null, withClosedLifts: true })
  })

  test('edges of one way merge into one step', () => {
    const plan = r.router.plan(r.p('Rouge'), r.p('Second'), 'RED')
    expect(plan.type === 'found' && plan.options[0].steps.map((s) => s.kind)).toEqual(['SLOPE'])
  })

  test('picking the place you are at', () => {
    expect(r.router.plan(r.p('Rouge'), r.p('Rouge'), 'RED').type).toBe('alreadyThere')
  })

  test('place search: prefix first, every word must match', () => {
    expect(r.places.search('ver').map((p) => p.name)).toEqual(['Verte'])
    expect(r.places.search('base lift').map((p) => p.name)).toEqual(['TSD Base Lift'])
    expect(r.places.search('').length).toBe(4)
  })
})
