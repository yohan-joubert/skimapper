import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { matchLiftStatus } from '../src/core/status/liftStatus'
import { parseLumiplanBulletin } from '../src/core/status/lumiplan'
import { loadResort, place } from './helpers'
import { checkCoverage, loadOfficial, unreachable } from './verified'

describe('Chamonix Mont-Blanc', () => {
  const r = loadResort('chamonix')
  const official = loadOfficial('chamonix')
  const area = (...sectors: string[]) => new Set([...official.slopes, ...official.lifts].filter((e) => sectors.includes(e.sector ?? '')).map((e) => e.name))

  test('coverage of the official list (Lumiplan bulletin, checked against the 2026-27 maps)', () => {
    // Missing: the village beginner areas (La Poya, La Vormaine...), a few short slopes the data doesn't name,
    // and the Brévent "2000" funicular.
    checkCoverage(r, official, 0.83, 1)
  })

  test('four separate ski areas: everything in each is reachable from its main lift', () => {
    const cases: [string, string[], string[]][] = [
      ['Planpraz', ['Brevent', 'Flegere'], []],
      ['Lognan', ['Grands Montets'], []],
      ['Charamillon', ['Domaine de Balme'], []],
      ['Vallorcine', ['Domaine de Balme'], []],
      // Piste à Léon and the Grand Bois stadium start from the Bellevue drag lifts' tops, which the data leaves short.
      ['Prarion', ['Les Houches'], ['Piste à Léon', 'Stade Grand Bois']],
    ]
    for (const [start, sectors, allowed] of cases) {
      const inArea = area(...sectors)
      expect(unreachable(r, official, [start]).filter((n) => inArea.has(n)).sort(), start).toEqual(allowed)
    }
  })

  test('the Liaison cable car joins Brévent and Flégère both ways; the areas are not linked by ski', () => {
    // Between the mountain lifts: the runs down to the valley stations (Les Praz, Chamonix) are black.
    for (const [a, b] of [['Planpraz', 'Index'], ['Index', 'Brévent']]) {
      const res = r.router.plan(place(r, a, 'LIFT'), place(r, b, 'LIFT'), 'BLUE')
      expect(res.type, `${a} → ${b}`).toBe('found')
    }
    expect(r.router.plan(place(r, 'Planpraz', 'LIFT'), place(r, 'Lognan', 'LIFT'), 'BLACK').type).not.toBe('found')
  })

  test('map colours win: Les Alpages red, Béchat blue, Écuries red at Balme', () => {
    expect(place(r, 'Alpages', 'SLOPE').difficulty).toBe('RED')
    expect(place(r, 'Béchat', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, 'Écuries', 'SLOPE').difficulty).toBe('RED')
  })

  test('removed: neighbours (Flaine, Plaine Joux), the Vallée Blanche and other off-piste, the Aiguille du Midi', () => {
    const names = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Grandes Platières', 'Lucifer', 'Barmus', 'Vallée Blanche classique', 'Pas du Chevre', 'Couloir de Poubelle', 'TPH Aiguille du Midi', 'TC Mer de Glace', 'Point de vue'])
      expect(names.has(key(n)), n).toBe(false)
  })

  test('live lift status: every feed lift is matched, every lift has a status', () => {
    const lifts = parseLumiplanBulletin(readFileSync('test/fixtures/lumiplan-bulletin-chamonix-2026-12-20.html', 'utf8')).lifts
    expect(lifts.length).toBe(64)
    const config = r.known.liftStatus!
    const matched = matchLiftStatus(r.places.places, { updatedAt: null, fetchedAtEpochMs: 0, lifts }, config)
    expect(matched.unmatched.map((e) => key(e.name)).sort()).toEqual([...(config.notInApp ?? [])].sort())
    const officialKeys = new Set(official.lifts.map((l) => key(l.osmName ?? l.name)))
    const withoutStatus = r.places.places.filter((p) => p.kind === 'LIFT' && officialKeys.has(p.key.split('|')[0]) && !matched.byPlace.has(p.id))
    expect(withoutStatus.map((p) => p.name)).toEqual([])
  })
})
