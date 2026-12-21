import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('Mammoth Mountain', () => {
  const r = loadResort('mammoth')
  const official = loadOfficial('mammoth')

  const fastest = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => {
    const res = r.router.plan(place(r, from, 'LIFT'), place(r, to, 'LIFT'), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }
  const names = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => fastest(from, to, level).map((s) => s.name)

  test('coverage of the official list (2026-27 trail map)', () => {
    // Missing from OSM: Main Traverse, Roma's Road and Glades, Upper Solitude, Relief, Canyon Connector,
    // Walters, Ricardo Bluffs, Sliver, Triangle, Exhibition, Europa Cup, Reds Lake Run, Rigley's Bowl,
    // Lower Arriba, Outpost Glades and a few others (see official.json).
    checkCoverage(r, official, 0.84, 0)
  })

  test('every official slope and lift is reachable from Main Lodge, Canyon Lodge, Eagle Lodge and The Village', () => {
    // Round Robin: OSM's piece starts away from any lift or run. Santiago Bowl: hike-to from the back side.
    for (const start of ['Broadway Express', 'Canyon Express', 'Eagle Express', 'Village Gondola'])
      expect(checkReachable(r, official, [start], 2), start).toEqual(['Round Robin', 'Santiago Bowl'])
  })

  test('from the summit every way down is Difficult or harder (black in the app)', () => {
    const top = place(r, 'Upper Road Runner', 'SLOPE')
    expect(r.router.plan(top, place(r, 'Broadway Express', 'LIFT'), 'BLUE')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLACK' })
    expect(r.router.plan(top, place(r, 'Broadway Express', 'LIFT'), 'BLACK').type).toBe('found')
  })

  test('Canyon Lodge to Main Lodge: Easy Rider at green to Chair 2, then blue to Broadway', () => {
    expect(names('Canyon Express', 'Stump Alley Express', 'GREEN')).toContain('Easy Rider')
    expect(r.router.plan(place(r, 'Canyon Express', 'LIFT'), place(r, 'Broadway Express', 'LIFT'), 'GREEN')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLUE' })
    expect(names('Village Gondola', 'Broadway Express', 'BLUE')).toEqual(expect.arrayContaining(['Canyon Express', 'Easy Rider']))
  })

  test('Main Lodge to The Village at blue: Gold Rush Express, then the Village Ski Back Trail', () => {
    expect(names('Broadway Express', 'Village Gondola', 'BLUE')).toEqual(expect.arrayContaining(['Gold Rush Express', 'Village Ski Back Trail']))
  })

  test('map names and colours: Difficult runs are black, double blacks, gondolas', () => {
    for (const n of ['Roller Coaster', 'Wall Street', 'Center Bowl', 'Upper Road Runner', 'Goldhill']) expect(place(r, n, 'SLOPE').difficulty, n).toBe('BLACK')
    for (const n of ['Climax', 'Hangman\'s Hollow', 'Dropout Chutes', 'Paranoid Chutes', 'Dragon\'s Back', 'The Hemlocks']) expect(place(r, n, 'SLOPE').difficulty, n).toBe('DOUBLE_BLACK')
    expect(place(r, 'Village Ski Back Trail', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, 'Road Runner', 'SLOPE').difficulty).toBe('BLUE')
    for (const n of ['Lower Panorama Gondola', 'Upper Panorama Gondola', 'Discovery Chair', 'Village Gondola']) expect(place(r, n, 'LIFT'), n).toBeTruthy()
  })

  test('removed: OSM names the map does not use, the Festival Poma and carpets', () => {
    const all = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Gretel', 'Gus Pasture', 'Powder Bowl', 'Sign Line', 'The Hump', 'East Bowl', 'Baby Gravy', 'P1', 'Festival Poma', 'Panorama Gondola Lower', 'Discovery Express'])
      expect(all.has(key(n)), n).toBe(false)
  })
})
