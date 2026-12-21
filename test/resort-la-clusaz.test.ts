import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { matchLiftStatus } from '../src/core/status/liftStatus'
import { parseLumiplayLifts } from '../src/core/status/lumiplay'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('La Clusaz – Manigod', () => {
  const r = loadResort('la-clusaz')
  const official = loadOfficial('la-clusaz')

  const fastest = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'RED' | 'BLACK') => {
    const res = r.router.plan(place(r, from, 'LIFT'), place(r, to, 'LIFT'), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }

  test('coverage of the official list (Lumiplay data, checked against the 2026-27 map)', () => {
    // Missing: beginner slopes at Beauregard and Manigod the data doesn't draw, Candide Thovex and the
    // Bergerie variant at Balme; lifts Mélèzes (carpet), Flocons and Cabeau.
    checkCoverage(r, official, 0.79, 3)
  })

  test('every official slope and lift is reachable from L\'Aiguille, Beauregard and Manigod', () => {
    for (const start of ['Transval', 'Beauregard', 'Croix Fry']) expect(checkReachable(r, official, [start], 0), start).toEqual([])
  })

  test('the Transval crosses the village both ways', () => {
    const transval = r.graph.ways.find((w) => w.name === 'Transval')!
    expect(transval.twoWay).toBe(true)
  })

  test('Manigod ↔ La Clusaz at blue level', () => {
    fastest('Croix Fry', 'Combe des Juments', 'BLUE')
    fastest('Combe des Juments', 'Croix Fry', 'BLUE')
  })

  test('removed: La Giettaz beyond the Col des Aravis, kids\' club lifts, the boardercross', () => {
    const names = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Abbaye Droite', 'Col des Aravis Gauche', 'Maigre Droite', 'Portatif', 'Baby Chou', 'Club des Oursons', 'Boarder Cross'])
      expect(names.has(key(n)), n).toBe(false)
  })

  test('live lift status: every feed lift is matched, every lift has a status', () => {
    const fixture = JSON.parse(readFileSync('test/fixtures/lumiplay-la-clusaz-2026-12-20.json', 'utf8'))
    const lifts = parseLumiplayLifts(fixture.static, fixture.dynamic)
    const config = r.known.liftStatus!
    const matched = matchLiftStatus(r.places.places, { updatedAt: null, fetchedAtEpochMs: 0, lifts }, config)
    expect(matched.unmatched.map((e) => key(e.name)).sort()).toEqual([...(config.notInApp ?? [])].sort())
    const officialKeys = new Set(official.lifts.map((l) => key(l.osmName ?? l.name)))
    const withoutStatus = r.places.places.filter((p) => p.kind === 'LIFT' && officialKeys.has(p.key.split('|')[0]) && !matched.byPlace.has(p.id))
    expect(withoutStatus.map((p) => p.name)).toEqual([])
  })
})
