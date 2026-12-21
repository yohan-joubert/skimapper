import { describe, expect, test } from 'vitest'
import { locationPlace, MAX_OFFSET_M, MY_LOCATION_ID } from '../src/core/graph/location'
import { loadResort, place } from './helpers'

describe('My location (GPS)', () => {
  const r = loadResort('tignes-val-disere')
  const g = r.graph
  // A point 30 m east of the bottom of the Palafour chairlift.
  const palafour = g.ways.find((w) => w.kind === 'LIFT' && w.name === 'Palafour')!
  const bottom = g.nodes[palafour.nodes[0]]
  const near = { lat: bottom.lat, lon: bottom.lon + 30 / 78_000, accuracyM: 10 }

  test('ties a position to the nearest routable points, and names a landmark', () => {
    const res = locationPlace(g, near, 1)
    expect(res.type).toBe('found')
    if (res.type !== 'found') return
    const p = res.place
    expect(p.id).toBe(MY_LOCATION_ID)
    expect(p.starts.length).toBeGreaterThan(0)
    expect(p.position).toMatchObject({ lat: near.lat, lon: near.lon, accuracyM: 10, atEpochMs: 1 })
    expect(p.position!.offsetM).toBeLessThan(60)
    expect(p.position!.nearName).toBeTruthy()
    // Every start is a node some edge uses.
    const used = new Set(g.edges.flatMap((e) => [e.from, e.to]))
    expect(p.starts.every((n) => used.has(n))).toBe(true)
  })

  test('routes from my location and to it', () => {
    const res = locationPlace(g, near)
    if (res.type !== 'found') throw new Error('not found')
    const up = r.router.plan(res.place, place(r, 'Grande Motte', 'LIFT'), 'BLACK')
    expect(up.type).toBe('found')
    if (up.type === 'found') expect(up.options[0].steps.some((s) => s.name === 'Palafour' || s.kind === 'LIFT')).toBe(true)
    expect(r.router.plan(place(r, 'Grande Motte', 'LIFT'), res.place, 'BLACK').type).toBe('found')
  })

  test('far from every slope and lift: not in the ski area, with the distance', () => {
    const res = locationPlace(g, { lat: 45.764, lon: 4.8357, accuracyM: 20 }) // Lyon
    expect(res.type).toBe('tooFar')
    if (res.type === 'tooFar') expect(res.distanceM).toBeGreaterThan(100_000)
    // Just past the limit, a little off the slopes.
    const off = locationPlace(g, { lat: bottom.lat + (MAX_OFFSET_M + 300) / 111_000, lon: bottom.lon, accuracyM: 5 })
    expect(off.type === 'tooFar' || (off.type === 'found' && off.place.position!.offsetM <= MAX_OFFSET_M + 5)).toBe(true)
  })

  test('a poor fix widens the limit by its accuracy', () => {
    const p = { lat: bottom.lat + 0.006, lon: bottom.lon, accuracyM: 5 }
    const tight = locationPlace(g, p)
    const loose = locationPlace(g, { ...p, accuracyM: 2_000 })
    if (tight.type === 'tooFar') expect(loose.type).toBe('found')
  })
})
