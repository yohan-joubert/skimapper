import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('Whistler Blackcomb', () => {
  const r = loadResort('whistler-blackcomb')
  const official = loadOfficial('whistler-blackcomb')

  const fastest = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => {
    const res = r.router.plan(place(r, from, 'LIFT'), place(r, to, 'LIFT'), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }
  const names = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => fastest(from, to, level).map((s) => s.name)

  test('coverage of the official list (2026-27 trail map, North American colours)', () => {
    // Missing from the data: Pumpkin Way, Showcase Bowl, Brownlie Basin, Jersey Cream Bowl, Glissando, T-Bar Bowl.
    checkCoverage(r, official, 0.97, 0)
  })

  test('every official run and lift is reachable from the Whistler Village, Blackcomb and Creekside gondolas', () => {
    // These four start inside or at the foot of the Whistler Bowl area marked CLOSED FOR 2027: the data only
    // reaches them through the closed terrain, which is left out.
    const closedAccess = ['Surprise', 'Shale Slope', 'Doom & Gloom', 'Grande Finale']
    for (const start of ['Whistler Village Gondola - Lower', 'Blackcomb Gondola - Lower', 'Creekside Gondola'])
      expect(checkReachable(r, official, [start], 4), start).toEqual(closedAccess)
  })

  test('Peak 2 Peak links the mountains both ways at green', () => {
    expect(names('Emerald 6 Express', '7th Heaven Express', 'GREEN')).toEqual(expect.arrayContaining(['Peak 2 Peak Gondola', 'Expressway']))
    expect(names('7th Heaven Express', 'Emerald 6 Express', 'GREEN')).toEqual(expect.arrayContaining(['Southside Green', 'Peak 2 Peak Gondola']))
    for (const s of fastest('Jersey Cream Express', 'Big Red Express', 'BLUE')) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(350)
  })

  test('ski-outs: Lower Olympic to Whistler Village, Greenline to the Blackcomb base, Franz\'s to Creekside', () => {
    expect(names('Whistler Village Gondola - Upper', 'Fitzsimmons Express', 'GREEN')).toContain('Lower Olympic')
    expect(names('Blackcomb Gondola - Upper', 'Magic Chair', 'GREEN')).toEqual(expect.arrayContaining(['Greenline', 'Mainline - Lower']))
    expect(names('Big Red Express', 'Creekside Gondola', 'BLUE')).toContain("Franz's")
    // No green way down to Creekside, and the Showcase Quad serves expert terrain only.
    expect(r.router.plan(place(r, 'Whistler Village Gondola - Upper', 'LIFT'), place(r, 'Creekside Gondola', 'LIFT'), 'GREEN')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLUE' })
    expect(r.router.plan(place(r, 'Showcase Quad', 'LIFT'), place(r, 'Glacier Express', 'LIFT'), 'BLUE')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLACK' })
  })

  test('gondola mid-stations: the upper sections start where the lower ones end', () => {
    expect(names('Whistler Village Gondola - Lower', 'Emerald 6 Express', 'GREEN')).toContain('Whistler Village Gondola - Upper')
    expect(names('Excalibur Gondola - Lower', 'Excelerator Express', 'GREEN')).toContain('Excalibur Gondola - Upper')
  })

  test('map colours: double blacks, Harmony Horseshoes black, Big Easy blue, Lower Ratfink green', () => {
    for (const n of ['Saudan Couloir', "Spanky's Ladder", 'Flute Bowl', 'North Flute Bowl', 'The Couloir', "Stefan's Chute", 'Horstman Face'])
      expect(place(r, n, 'SLOPE').difficulty, n).toBe('DOUBLE_BLACK')
    expect(place(r, 'Harmony Horseshoes', 'SLOPE').difficulty).toBe('BLACK')
    expect(place(r, 'Upper Glacier Road', 'SLOPE').difficulty).toBe('BLACK')
    expect(place(r, 'Glacier Road', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, 'Big Easy', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, 'Lower Ratfink', 'SLOPE').difficulty).toBe('GREEN')
    expect(place(r, 'Expressway (Whistler)', 'SLOPE').difficulty).toBe('GREEN')
  })

  test('removed: terrain closed for 2027, unmarked lines, the private Kadenwood Gondola, OSM-only names', () => {
    const all = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Whistler Bowl (CLOSED FOR 2027)', 'West Cirque (CLOSED FOR 2027)', 'West Ridge', 'Kadenwood Gondola', 'Chamonix Chutes', 'Horseshoe 1', 'Bushrat', 'T-Bar 2', 'Blackcomb Upper Halfpipe', 'Stephan\'s Chute', 'Matthew\'s Traverse'])
      expect(all.has(key(n)), n).toBe(false)
  })
})
