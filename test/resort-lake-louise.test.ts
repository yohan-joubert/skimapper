import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('Lake Louise', () => {
  const r = loadResort('lake-louise')
  const official = loadOfficial('lake-louise')

  const fastest = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => {
    const res = r.router.plan(place(r, from, 'LIFT'), place(r, to, 'LIFT'), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }
  const names = (steps: { name: string | null }[]) => steps.map((s) => s.name)

  test('coverage of the official list (2025-26 trail maps, run list from the resort status feed)', () => {
    // Missing: glades and tree runs the data doesn't draw (Grizzly Bowl, Mirkwood, Kernahan's, Eagle Trees,
    // Lower Grouse, Exhibition Trees, Ptarmigan Glades, East Bowl Trees, Upper Alley, Hell's Kitchen, Lily Pad),
    // Lake Lindsey Way (black, front base) and the blue Pikaboo connector (Pika covers it at green).
    checkCoverage(r, official, 0.91, 0)
  })

  test('every official slope and lift is reachable from the base (Grizzly Gondola, Glacier Express)', () => {
    for (const start of ['Grizzly Gondola', 'Glacier Express']) expect(checkReachable(r, official, [start], 0), start).toEqual([])
  })

  test('the Larch area at green: over the top by Pika, back by Ptarmigan Chair or Ski Out', () => {
    expect(names(fastest('Grizzly Gondola', 'Larch Express', 'GREEN'))).toContain('Pika')
    const back = names(fastest('Larch Express', 'Grizzly Gondola', 'GREEN'))
    expect(back.includes('Ptarmigan Chair') || back.includes('Ski Out'), back.join(' → ')).toBe(true)
  })

  test("Richardson's Ridge from Larch by Prunepickers, and back to the front by Paradise Chair at blue", () => {
    expect(names(fastest('Larch Express', "Richardson's Ridge Express", 'GREEN'))).toContain('Prunepickers')
    for (const s of fastest("Richardson's Ridge Express", 'Glacier Express', 'BLUE')) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(150)
  })

  test('the Summit Chair top has only blue and black runs', () => {
    expect(r.router.plan(place(r, 'Summit Chair', 'LIFT'), place(r, 'Grizzly Gondola', 'LIFT'), 'GREEN')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLUE' })
    expect(names(fastest('Summit Chair', 'Grizzly Gondola', 'BLUE')).some((n) => n === 'Skyline' || n === 'Sunset')).toBe(true)
  })

  test('map names: the lifts keep their names apart from the runs; Saddleback green, Saddleback Bowl blue', () => {
    expect(place(r, 'Ptarmigan Chair', 'LIFT')).toBeTruthy()
    expect(place(r, 'Ptarmigan', 'SLOPE').difficulty).toBe('BLACK')
    expect(place(r, 'Saddleback', 'SLOPE').difficulty).toBe('GREEN')
    expect(place(r, 'Saddleback Bowl', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, 'Grizzly Gully', 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, '30 Goats', 'SLOPE').difficulty).toBe('GREEN')
    expect(place(r, 'Bobcat', 'SLOPE').difficulty).toBe('BLUE')
  })

  test('removed: names the map does not use', () => {
    const all = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ["Ladies' Downhill", 'Upper 5', "Upper Kiddies'", 'Larch Poma to Larch Connector', 'Marmot to Lookout connector', 'Lower Meadowlark'])
      expect(all.has(key(n)), n).toBe(false)
  })
})
