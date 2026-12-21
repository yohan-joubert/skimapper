import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('Jackson Hole', () => {
  const r = loadResort('jackson-hole')
  const official = loadOfficial('jackson-hole')

  const fastest = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'BLACK') => {
    const res = r.router.plan(place(r, from, 'LIFT'), place(r, to, 'LIFT'), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }

  test('coverage of the official list (2026-27 trail map, North American colours)', () => {
    // Missing from the data: Moran Face, Easiest Way, Saratoga Bowl, Yeti or Not.
    checkCoverage(r, official, 0.97, 0)
  })

  test('every official run and lift is reachable from Teton Village (Tram, Bridger Gondola, Teewinot)', () => {
    for (const start of ['Aerial Tram', 'Bridger Gondola', 'Teewinot Quad']) expect(checkReachable(r, official, [start], 0), start).toEqual([])
  })

  test('the Tram summit is black only; the Bridger Gondola top needs blue to get down', () => {
    expect(r.router.plan(place(r, 'Aerial Tram', 'LIFT'), place(r, 'Bridger Gondola', 'LIFT'), 'BLUE')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLACK' })
    expect(r.router.plan(place(r, 'Bridger Gondola', 'LIFT'), place(r, 'Teewinot Quad', 'LIFT'), 'GREEN')).toMatchObject({ type: 'noRoute', levelThatWorks: 'BLUE' })
    for (const s of fastest('Bridger Gondola', 'Teewinot Quad', 'BLUE')) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(150)
  })

  test('the Sweetwater Gondola mid-station (Solitude Station) serves the green runs', () => {
    const steps = fastest('Sweetwater Gondola', 'Teewinot Quad', 'GREEN').map((s) => s.name)
    expect(steps).toContain('Antelope Flats')
  })

  test('sample routes from the map: Teton → Casper on Togwotee Pass Traverse, Casper → Après Vous at blue', () => {
    expect(fastest('Teton Quad', 'Casper Quad', 'BLUE').map((s) => s.name)).toContain('Togwotee Pass Traverse')
    for (const s of fastest('Casper Quad', 'Après Vous Quad', 'BLUE')) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(150)
  })

  test("map names: Eagle's Rest Quad and the green Eagle's Rest apart, one Sweetwater Gondola, Headwall reached on foot", () => {
    expect(place(r, "Eagle's Rest Quad", 'LIFT')).toBeTruthy()
    expect(place(r, "Eagle's Rest", 'SLOPE').difficulty).toBe('GREEN')
    expect(r.graph.ways.filter((w) => w.kind === 'LIFT' && w.name === 'Sweetwater Gondola')).toHaveLength(1)
    expect(fastest('Teton Quad', 'Casper Quad', 'BLACK').length).toBeGreaterThan(0)
    expect(r.router.plan(place(r, 'Teton Quad', 'LIFT'), place(r, 'Sheridan Bowl', 'SLOPE'), 'BLACK').type).toBe('found')
  })

  test('removed: gated backcountry, terrain parks, ski-school carpets, OSM-only names', () => {
    const names = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Cody Bowl', 'Rock Springs Bowl', 'S&S Couloir', 'Bronco', 'The Stash', 'Kids Ranch Magic Carpet', 'Solitude Station Magic Carpet', 'Solitude Way', 'Headwall Traverse', 'Cirque Bowl', 'Teton Lift'])
      expect(names.has(key(n)), n).toBe(false)
  })
})
