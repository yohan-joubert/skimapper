import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { matchLiftStatus, parseLumiplanLifts, type LiftStatusConfig } from '../src/core/status/liftStatus'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

const ID = 'tignes-val-disere'

describe("Tignes – Val d'Isère", () => {
  const r = loadResort(ID)
  const official = loadOfficial(ID)
  /** Fastest route's step names between two lifts (bottom stations), or the plan type. */
  const liftSteps = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'RED' | 'BLACK') => {
    const res = r.router.plan(place(r, from, 'LIFT'), place(r, to, 'LIFT'), level)
    // Lifts and runs only: a short walk at either end can come and go as times change.
    return res.type === 'found' ? res.options.find((o) => o.modes.includes('FASTEST'))!.steps.filter((s) => s.kind !== 'CONNECTOR').map((s) => s.name) : res.type
  }
  const slopeKeys = new Set(r.graph.ways.filter((w) => w.kind === 'SLOPE' && w.name).map((w) => key(w.name!)))

  test('coverage and colours match the 2026-27 piste map', () => {
    // 154/161 slopes, 71/72 lifts. Missing: Dépôt, Les Chartreux, Alpha Park Junior, Stade Olympique,
    // Village Perdu, Lac Ouillette, Zone Tranquille de Madeleine (zones or runs not drawn in the ski data);
    // the Balmes magic carpets.
    checkCoverage(r, official, 0.95, 1)
  })

  test('every official place is reachable from a main lift of each village', () => {
    checkReachable(r, official, ['Paquis', 'Bollin', 'Tovière', 'Brévières', 'Daille', 'Olympique', 'Solaise', 'Fornet'], 0)
  })

  test('Val Claret → Les Gamelles: Creux runs straight into Diebold, never through Edelweiss (official map)', () => {
    for (const level of ['BLUE', 'RED', 'BLACK'] as const) {
      const res = r.router.plan(place(r, 'Val Claret'), place(r, 'Les Gamelles'), level)
      expect(res.type).toBe('found')
      if (res.type !== 'found') return
      const fastest = res.options.find((o) => o.modes.includes('FASTEST'))!
      expect(fastest.steps.map((s) => s.name)).toEqual(['Val Claret', 'Short traverse', 'Tufs', 'Creux', 'Diebold'])
      for (const o of res.options) expect(o.steps.map((s) => s.name)).not.toContain('Edelweiss')
    }
  })

  test('Edelweiss is still reachable after the Creux junction is cut', () => {
    expect(r.router.plan(place(r, 'Tufs'), place(r, 'Edelweiss'), 'BLACK').type).toBe('found')
  })

  test('Grande Motte: Génépy starts at the top of the funicular, so blue skiers get back to Val Claret', () => {
    expect(liftSteps('Grande Motte', 'Bollin', 'BLUE')).toEqual(['Génépy', 'Prariond', 'Henri', 'Bollin'])
    expect(liftSteps('Grande Motte', 'Bollin', 'RED')).toEqual(['Génépy', 'Rabotch', 'Double M'])
  })

  test('sample routes from the map', () => {
    expect(liftSteps('Bollin', 'Daille', 'BLUE')).toEqual(['Bollin', 'Henri', 'Tufs', 'Creux', 'Diebold'])
    expect(liftSteps('Solaise', 'Fornet', 'RED')).toEqual(['Solaise', 'Lac-Parc à Moutons', 'Piste L', 'Laisinant', "Table d'Orientation", 'Mangard'])
    expect(liftSteps('Chaudannes', 'Boisses', 'RED')).toEqual(['Chaudannes', 'Petit Col', 'Rhododendron', 'Mélèzes', 'Chardons', 'Mélèzes'])
    // Nothing easier than red leads down to Le Fornet or to Tignes 1800 / Les Brévières.
    expect(liftSteps('Solaise', 'Fornet', 'BLUE')).toBe('noRoute')
    expect(liftSteps('Paquis', 'Brévières', 'BLUE')).toBe('noRoute')
  })

  test('off-piste, race stadiums and names the map does not use stay absent', () => {
    for (const n of ['Saxifrage', 'Vallée Perdue', 'Vallons de la Sache', 'Col Pers', 'Les Grands Vallons', 'Triffollet', 'Pylônes', 'Leisse',
      'Couloir de la Table d\'orientation', 'Grand Stade', 'Stade de Lognan-Compétitions', 'Stade de Slalom', 'Termignon', 'Coupe du Monde', 'Mont Blanc'])
      expect(slopeKeys.has(key(n)), n).toBe(false)
    // The Pays Désert glacier crossing and the long Cugnaï descent are freeride ways.
    expect(r.graph.ways.some((w) => [224967187, 1484652450, 52876760].includes(w.osmId))).toBe(false)
  })

  test('Gypaète, Col, La Verte and the Mont Blanc ski tranquille area exist', () => {
    for (const n of ['Gypaète', 'Col', 'La Verte', 'Ski tranquille Mont Blanc', 'Joubarbe'])
      expect(r.places.places.some((p) => p.kind === 'SLOPE' && p.key.split('|')[0] === key(n)), n).toBe(true)
    const gyp = r.graph.ways.find((w) => w.name === 'Gypaète')!
    expect(gyp.difficulty).toBe('GREEN')
    expect(r.router.plan(place(r, 'Olympique', 'LIFT'), place(r, 'Gypaète', 'SLOPE'), 'GREEN').type).toBe('found')
  })

  test('live lift status: every feed lift matches an app lift, every official lift has a status', () => {
    const status = parseLumiplanLifts(readFileSync('test/fixtures/lumiplan-tignes-2026-12-20.html', 'utf8'))
    const config: LiftStatusConfig = JSON.parse(readFileSync(`src/resorts/${ID}/lift-status.json`, 'utf8'))
    const matched = matchLiftStatus(r.places.places, { ...status, fetchedAtEpochMs: 0 }, config)
    expect(matched.unmatched.map((l) => key(l.name)).filter((k) => !config.notInApp?.includes(k))).toEqual([])
    const lifts = r.places.places.filter((p) => p.kind === 'LIFT')
    const officialKeys = new Set(official.lifts.map((l) => key(l.name)))
    const without = lifts.filter((p) => officialKeys.has(p.key.split('|')[0]) && !matched.byPlace.has(p.id)).map((p) => p.key.split('|')[0])
    expect(without.filter((k) => !config.notInFeed?.includes(k))).toEqual([])
  })
})
