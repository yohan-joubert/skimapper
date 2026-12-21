import { describe, expect, it } from 'vitest'
import { levelFromOsm, levelFromOsmNorthAmerica, levelOn, migrateScale, rankOn, scaleAt, type ResortGraph } from '../src/core/model/model'
import { loadResort, place } from './helpers'

describe('difficulty scales', () => {
  it('picks the scale from where the area is', () => {
    expect(scaleAt({ south: 45.4, west: 6.8, north: 45.5, east: 7.0 })).toBe('europe') // Tignes
    expect(scaleAt({ south: 43.57, west: -110.88, north: 43.62, east: -110.82 })).toBe('north_america') // Jackson Hole
    expect(scaleAt({ south: 51.06, west: -115.8, north: 51.12, east: -115.74 })).toBe('north_america') // Banff
    expect(scaleAt({ south: -33.4, west: -70.3, north: -33.3, east: -70.2 })).toBe('europe') // Valle Nevado
    expect(scaleAt({ south: 36.8, west: 138.4, north: 36.9, east: 138.5 })).toBe('europe') // Japan
  })

  it('reads OSM difficulties on each scale', () => {
    expect(['novice', 'easy', 'intermediate', 'advanced', 'expert'].map(levelFromOsm)).toEqual(['GREEN', 'BLUE', 'RED', 'BLACK', 'BLACK'])
    expect(['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride'].map(levelFromOsmNorthAmerica)).toEqual([
      'GREEN', 'GREEN', 'BLUE', 'BLACK', 'DOUBLE_BLACK', 'DOUBLE_BLACK',
    ])
  })

  it('reads a saved level on the resort scale', () => {
    expect(levelOn('north_america', 'RED')).toBe('BLUE')
    expect(levelOn('europe', 'DOUBLE_BLACK')).toBe('BLACK')
    expect(levelOn('north_america', 'DOUBLE_BLACK')).toBe('DOUBLE_BLACK')
    expect(rankOn('north_america', 'BLACK') - rankOn('north_america', 'BLUE')).toBe(1)
  })

  it('moves an old saved North American area to its scale', () => {
    const way = (difficulty: 'GREEN' | 'BLUE' | 'RED' | 'BLACK') => ({ difficulty }) as ResortGraph['ways'][number]
    const g = { bounds: { south: 48.47, west: -114.37, north: 48.52, east: -114.32 }, ways: [way('BLUE'), way('RED'), way('BLACK')] } as ResortGraph
    expect(migrateScale(g).ways.map((w) => w.difficulty)).toEqual(['GREEN', 'BLUE', 'BLACK'])
    expect(g.scale).toBe('north_america')
    const verified = { bounds: g.bounds, dataVersion: 'x', ways: [way('BLUE')] } as ResortGraph
    expect(migrateScale(verified).ways[0].difficulty).toBe('BLUE')
  })
})

describe('double blacks at Jackson Hole', () => {
  const r = loadResort('jackson-hole')
  const corbets = place(r, "Corbet's Couloir", 'SLOPE')

  it("has Corbet's as a double black", () => {
    expect(r.graph.scale).toBe('north_america')
    expect(corbets.difficulty).toBe('DOUBLE_BLACK')
  })

  it("never sends a black-level skier down Corbet's", () => {
    const usesCorbets = (level: 'BLACK' | 'DOUBLE_BLACK') => {
      const res = r.router.plan(place(r, 'Aerial Tram', 'LIFT'), place(r, 'Bridger Gondola', 'LIFT'), level)
      if (res.type !== 'found') throw new Error(res.type)
      return res.options.some((o) => o.steps.some((s) => s.name === "Corbet's Couloir"))
    }
    expect(usesCorbets('BLACK')).toBe(false)
    expect(r.router.plan(place(r, 'Aerial Tram', 'LIFT'), place(r, 'Bridger Gondola', 'LIFT'), 'BLACK').type).toBe('found')
  })

  it('reads a European red skier as blue here', () => {
    const red = r.router.plan(place(r, 'Bridger Gondola', 'LIFT'), place(r, 'Teewinot Quad', 'LIFT'), 'RED')
    const blue = r.router.plan(place(r, 'Bridger Gondola', 'LIFT'), place(r, 'Teewinot Quad', 'LIFT'), 'BLUE')
    expect(red).toEqual(blue)
  })
})

describe('double blacks in Europe', () => {
  it('reads a double-black level as black in Tignes', () => {
    const r = loadResort('tignes-val-disere')
    expect(r.graph.scale).toBe('europe')
    const from = place(r, 'Grande Motte', 'LIFT')
    const to = place(r, 'Aiguille Percée', 'SLOPE')
    expect(r.router.plan(from, to, 'DOUBLE_BLACK')).toEqual(r.router.plan(from, to, 'BLACK'))
  })
})
