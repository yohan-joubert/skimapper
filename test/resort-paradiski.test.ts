import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { matchLiftStatus } from '../src/core/status/liftStatus'
import { parseLumiplayLifts } from '../src/core/status/lumiplay'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('Paradiski', () => {
  const r = loadResort('paradiski')
  const official = loadOfficial('paradiski')

  /** Steps of the fastest route between a lift/slope and another, at [level]. */
  const fastest = (from: string, fromKind: 'LIFT' | 'SLOPE', to: string, toKind: 'LIFT' | 'SLOPE', level: 'GREEN' | 'BLUE' | 'RED' | 'BLACK') => {
    const res = r.router.plan(place(r, from, fromKind), place(r, to, toKind), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }

  test('coverage of the official list (Lumiplay data, checked against the 2026-27 piste maps)', () => {
    // Missing: beginner areas the data doesn't draw, and pieces OSM draws as one way with their neighbour
    // (Levasset Bas, Mira Bas, Montalbert Bas, Fornelet Bas, Edmond Blanchoz Bas...). Lifts: the down
    // direction of Glaciers 1, the Indiens carpet and the Azure rope tow aren't in the data.
    checkCoverage(r, official, 0.94, 3)
  })

  test('every official slope and lift is reachable from Les Arcs and from La Plagne', () => {
    // Only the valley lifts with no ski-in: the funicular from Bourg-Saint-Maurice and the Télévillage.
    expect(checkReachable(r, official, ['Transarc 1'], 2).sort()).toEqual(['Funiculaire', 'Télévillage'])
    expect(checkReachable(r, official, ['Roche de Mio 1'], 2).sort()).toEqual(['Funiculaire', 'Télévillage'])
  })

  test('the Vanoise Express links Les Arcs and La Plagne both ways, at blue level', () => {
    const toArcs = fastest('Les Coches', 'LIFT', 'Vallandry', 'LIFT', 'BLUE').map((s) => s.name)
    expect(toArcs).toContain('Vanoise Express Montchavin')
    expect(toArcs).not.toContain('Vanoise Express Peisey')
    const toPlagne = fastest('Vallandry', 'LIFT', 'Les Coches', 'LIFT', 'BLUE').map((s) => s.name)
    expect(toPlagne).toContain('Vanoise Express Peisey')
    expect(toPlagne).not.toContain('Vanoise Express Montchavin')
  })

  test('Villaroger → Lys is skied from the top of the Villaroger gondola, not walked', () => {
    const steps = fastest('Villaroger', 'LIFT', 'Lys', 'SLOPE', 'BLUE')
    expect(steps[0]).toMatchObject({ kind: 'LIFT', name: 'Villaroger' })
    for (const s of steps) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(60)
  })

  test('Arc 2000 → Villaroger: Rhonaz, the Villaroger blue, then the red Aiguille Rouge and Lys (map)', () => {
    const steps = fastest('Varet', 'LIFT', 'Villaroger', 'LIFT', 'RED')
    const names = steps.map((s) => s.name)
    expect(names).toEqual(expect.arrayContaining(['Rhonaz', 'Villaroger', 'Aiguille Rouge', 'Lys']))
    expect(steps.filter((s) => s.name === 'Aiguille Rouge').map((s) => s.difficulty)).toEqual(['RED'])
    for (const s of steps) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(100)
  })

  test('Aiguille Rouge is black from the summit and red down to Villaroger', () => {
    const colours = new Set(r.graph.ways.filter((w) => w.kind === 'SLOPE' && w.name === 'Aiguille Rouge').map((w) => w.difficulty))
    expect([...colours].sort()).toEqual(['BLACK', 'RED'])
  })

  test('Les Coches: the Lac Noir gondola returns to Bijolin on the blue Retour Lac Noir (no walk)', () => {
    const steps = fastest('Lac Noir', 'LIFT', 'Bijolin', 'LIFT', 'BLUE')
    expect(steps.map((s) => s.name)).toEqual(['Lac Noir', 'Retour Lac Noir'])
  })

  test('Coqs: black at Aime 2000, red (Les Coqs) at Arc 1800', () => {
    const coqs = r.places.places.filter((p) => p.kind === 'SLOPE' && p.key.split('|')[0] === 'coqs')
    expect(coqs.map((p) => p.difficulty).sort()).toEqual(['BLACK', 'RED'])
  })

  test('removed: Tignes and La Rosière pieces, private lifts, race stadiums, speed and fun tracks', () => {
    const names = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Grattalu', 'Aiguille Percée', 'Merles', 'Marcassin', 'Petit Bois', 'Club Med', 'Piou Piou', 'Mini Club',
      'Stade de slalom Jean-Luc Crétier', 'Stade de la Buffette', 'Kilometre Lance', 'KL', 'Ninja', 'Boardercross', 'Fun Slope'])
      expect(names.has(key(n)), n).toBe(false)
  })

  test('live lift status: every feed lift is matched, every lift has a status', () => {
    const fixture = JSON.parse(readFileSync('test/fixtures/lumiplay-paradiski-2026-12-20.json', 'utf8'))
    const lifts = parseLumiplayLifts(fixture.static, fixture.dynamic)
    const config = r.known.liftStatus!
    const matched = matchLiftStatus(r.places.places, { updatedAt: null, fetchedAtEpochMs: 0, lifts }, config)
    expect(matched.unmatched.map((e) => key(e.name)).sort()).toEqual([...(config.notInApp ?? [])].sort())
    const officialKeys = new Set(official.lifts.map((l) => key(l.osmName ?? l.name)))
    const withoutStatus = r.places.places
      .filter((p) => p.kind === 'LIFT' && officialKeys.has(p.key.split('|')[0]) && !matched.byPlace.has(p.id))
      .map((p) => p.key.split('|')[0])
    expect(withoutStatus.filter((k) => !(config.notInFeed ?? []).includes(k))).toEqual([])
  })

  test('the funicular stops at Les Granges: Millerette is no longer a dead end', () => {
    const res = r.router.plan(place(r, 'Millerette', 'LIFT'), place(r, 'Transarc 1', 'LIFT'), 'BLACK')
    expect(res.type).toBe('found')
    if (res.type === 'found') expect(res.options[0].steps.map((s) => s.name)).toContain('Funiculaire')
  })

  test('Glaciers 1 also carries skiers down to Roche de Mio', () => {
    const res = r.router.plan(place(r, 'Glaciers 2', 'LIFT'), place(r, 'Roche de Mio 1', 'LIFT'), 'BLACK')
    expect(res.type).toBe('found')
    if (res.type === 'found') expect(res.options[0].steps.map((s) => s.name)).toContain('Glaciers 1 - Vers Live3000')
  })
})
