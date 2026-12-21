import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, fastestSteps, loadOfficial } from './verified'

describe('Banff Sunshine Village', () => {
  const r = loadResort('banff-sunshine')
  const official = loadOfficial('banff-sunshine')

  test('coverage of the official list (2026-27 trail maps, North American colours)', () => {
    // Missing: The Yellowhead (green) and Yellowhead North (blue) near the Great Divide base, not in OSM.
    checkCoverage(r, official, 0.98, 0)
  })

  test('every official slope and lift is reachable from the gondola base and the Village', () => {
    for (const start of ['Village Gondola', 'Strawberry Express Quad', 'Super Angel Luxury Express'])
      expect(checkReachable(r, official, [start], 0), start).toEqual([])
  })

  test('the gondola stops at Goat\'s Eye on its way up to the Village', () => {
    const gondola = r.graph.ways.find((w) => w.name === 'Village Gondola')!
    expect(gondola.stops?.length).toBe(3)
  })

  test('Village → Goat\'s Eye at green: Banff Ave., Jackrabbit Quad, Banff Ave.', () => {
    const steps = fastestSteps(r, 'Strawberry Express Quad', "Goat's Eye Express Quad", 'GREEN')
    expect(steps).toEqual(expect.arrayContaining(['Banff Ave.', 'Jackrabbit Quad']))
  })

  test('Village → parking lot at green takes Banff Ave. and the Jackrabbit Quad (as the map advises)', () => {
    const steps = fastestSteps(r, 'Wawa Quad', 'Village Gondola', 'GREEN') as string[]
    expect(steps).toEqual(expect.arrayContaining(['Banff Ave.', 'Jackrabbit Quad']))
    expect(steps).not.toContain('Powerline')
  })

  test('Goat\'s Eye → Village at blue rides the gondola up from its Goat\'s Eye station', () => {
    expect(fastestSteps(r, "Goat's Eye Express Quad", 'Strawberry Express Quad', 'BLUE')).toContain('Village Gondola')
  })

  test('the Great Divide and Goat\'s Eye summits have no green way down', () => {
    expect(fastestSteps(r, 'Great Divide Express Quad', 'Strawberry Express Quad', 'GREEN')).toBe('noRoute')
    expect(fastestSteps(r, 'Great Divide Express Quad', 'Strawberry Express Quad', 'BLUE')).toContain('World Cup Downhill')
    expect(fastestSteps(r, "Goat's Eye Express Quad", 'Wolverine Express Quad', 'GREEN')).toBe('noRoute')
  })

  test('colours follow the map: Standish and Upper Canyon are blue, the upper Ecstasy black', () => {
    const colours = (name: string) => new Set(r.graph.ways.filter((w) => w.name === name).map((w) => w.difficulty))
    expect([...colours('Standish')]).toEqual(['BLUE'])
    expect([...colours('Upper Canyon')]).toEqual(['BLUE'])
    expect([...colours('Ecstasy')]).toEqual(['BLACK'])
    expect([...colours('Bronze Ecstasy')]).toEqual(['BLUE'])
    expect(place(r, 'Mitey Mite Conveyor', 'LIFT')).toBeTruthy()
  })

  test('removed: Delirium Dive and Wild West freeride lines, Saddledome; OSM names replaced by the map\'s', () => {
    const names = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Milky Way', 'Galaxy Chutes Traverse', 'Bre X', 'Kain Cliffs', "Peyto's", "Wheeler's", 'Exit', 'Saddledome', 'Ski-Out', 'Power Line', 'Paris Traverse', 'Boundry Bowl', 'Super Angel Express'])
      expect(names.has(key(n)), n).toBe(false)
  })
})
