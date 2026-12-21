import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('Whitefish Mountain Resort', () => {
  const r = loadResort('whitefish')
  const official = loadOfficial('whitefish')

  const fastest = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => {
    const res = r.router.plan(place(r, from, 'LIFT'), place(r, to, 'LIFT'), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }
  const names = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => fastest(from, to, level).map((s) => s.name)

  test('coverage of the official list (2026-27 trail maps, spellings from the snow report)', () => {
    // Missing: glades the map marks with a diamond only (Good Medicine, Bad Medicine, Big Twig, Little
    // Bavaria, Powder Bowl, Chappy Hour, The Back 9, Teepee) and the Minnow Park terrain park.
    checkCoverage(r, official, 0.92, 0)
  })

  test('every official slope and lift is reachable from the Base Lodge, the Village and the North Side base', () => {
    // The Home Access Lift (Elk Highlands homeowners) starts below the ski area: no run leads to its bottom.
    for (const start of ['Chair 6 Base Lodge', 'Chair 2 Swift Creek Express', 'Chair 7 Big Creek Express'])
      expect(checkReachable(r, official, [start], 1), start).toEqual(['Home Access Lift'])
  })

  test('from the summit every way down is blue or harder; the North Side needs blue too', () => {
    expect(r.router.plan(place(r, 'Chair 1 Big Mountain Express', 'LIFT'), place(r, 'Chair 6 Base Lodge', 'LIFT'), 'GREEN')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLUE' })
    expect(r.router.plan(place(r, 'Chair 1 Big Mountain Express', 'LIFT'), place(r, 'Chair 7 Big Creek Express', 'LIFT'), 'GREEN')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLUE' })
    for (const [a, b] of [
      ['Chair 1 Big Mountain Express', 'Chair 7 Big Creek Express'],
      ['Chair 7 Big Creek Express', 'Chair 1 Big Mountain Express'],
      ['Chair 5 East Rim', 'Chair 1 Big Mountain Express'],
    ])
      for (const s of fastest(a, b, 'BLUE')) if (s.kind === 'CONNECTOR') expect(s.lengthM, `${a} → ${b}`).toBeLessThan(150)
  })

  test('Chair 2 to Chair 3 at green: Interstate, Home Again, Hope Slope', () => {
    expect(names('Chair 2 Swift Creek Express', 'Chair 3 Tenderfoot', 'GREEN')).toEqual(expect.arrayContaining(['Interstate', 'Home Again', 'Hope Slope']))
  })

  test('Hellroaring Basin: Hell Fire from the summit to Chair 8; One Grand Parade from Chair 11', () => {
    const toChair8 = names('Chair 1 Big Mountain Express', 'Chair 8 Hellroaring', 'BLUE')
    expect(toChair8).toContain('Hell Fire')
    expect(toChair8).not.toContain('Gray Wolf')
    expect(names('Chair 11 Flower Point', 'Chair 1 Big Mountain Express', 'BLUE')).toContain('One Grand Parade')
  })

  test('map names and colours: Russ\'s Street and Inspiration split by colour, double blacks', () => {
    expect(place(r, "Upper Russ's Street", 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, "Russ's Street", 'SLOPE').difficulty).toBe('GREEN')
    expect(place(r, 'Inspiration', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, 'Lower Inspiration', 'SLOPE').difficulty).toBe('GREEN')
    expect(place(r, 'Over the Hill Gang', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, "Gray's Golf Course", 'SLOPE').difficulty).toBe('BLACK')
    for (const n of ['N.B.C.', 'Wing and a Prayer', 'Bighorn', 'Haskill Slide']) expect(place(r, n, 'SLOPE').difficulty, n).toBe('DOUBLE_BLACK')
    expect(place(r, 'Heritage T-Bar', 'LIFT')).toBeTruthy()
  })

  test('removed: OSM names the map does not use', () => {
    const all = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Slalom', "Heaven's", "Lower Mully's", 'Tunnel Run', 'Over Easy', 'Unnamed Cat Track', 'Caribou Cut-Across', 'Elk Highlands Chair (Private Homeowner Lift)', 'Heratage T-Bar (Intermittent)'])
      expect(all.has(key(n)), n).toBe(false)
  })
})
