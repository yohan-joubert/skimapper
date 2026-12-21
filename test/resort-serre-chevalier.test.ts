import { describe, expect, test } from 'vitest'
import { key } from '../src/core/model/names'
import { loadResort, place } from './helpers'
import { checkCoverage, checkReachable, loadOfficial } from './verified'

describe('Serre Chevalier', () => {
  const r = loadResort('serre-chevalier')
  const official = loadOfficial('serre-chevalier')

  const fastest = (from: string, fromKind: 'LIFT' | 'SLOPE', to: string, toKind: 'LIFT' | 'SLOPE', level: 'GREEN' | 'BLUE' | 'RED' | 'BLACK') => {
    const res = r.router.plan(place(r, from, fromKind), place(r, to, toKind), level)
    expect(res.type, `${from} → ${to} at ${level}`).toBe('found')
    if (res.type !== 'found') return []
    return res.options.find((o) => o.modes.includes('FASTEST'))!.steps
  }

  test('coverage of the official list (Digisnow map widget, colours read on the 2026-27 map)', () => {
    checkCoverage(r, official, 0.98, 0)
  })

  test('every official slope and lift is reachable from Briançon, Chantemerle, Villeneuve and Le Monêtier', () => {
    for (const start of ['Prorel 1', 'Serre Chevalier', 'Aravet', 'Pontillas']) expect(checkReachable(r, official, [start], 0), start).toEqual([])
  })

  test('the whole valley is skiable at blue level from Briançon to Le Monêtier; back down to Briançon is red', () => {
    for (const s of fastest('Prorel 1', 'LIFT', 'Bachas', 'LIFT', 'BLUE')) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(250)
    // The runs into Briançon (Vauban, Luc Alphand) are red on the map.
    expect(r.router.plan(place(r, 'Pontillas', 'LIFT'), place(r, 'Prorel 1', 'LIFT'), 'BLUE')).toMatchObject({ type: 'noRoute', levelThatWorks: 'RED' })
    for (const s of fastest('Pontillas', 'LIFT', 'Prorel 1', 'LIFT', 'RED')) if (s.kind === 'CONNECTOR') expect(s.lengthM).toBeLessThan(250)
  })

  test('map names: the two Cibouïts apart, Pas de l\'Âne, Route Aravet; the Aravet gondola keeps its name', () => {
    const cibouit = r.places.places.filter((p) => p.kind === 'SLOPE' && p.name.startsWith('Cibouït')).map((p) => `${p.name} ${p.difficulty}`)
    expect(new Set(cibouit)).toEqual(new Set(['Cibouït noire BLACK', 'Cibouït rouge RED']))
    expect(place(r, "Pas de l'Âne", 'SLOPE').difficulty).toBe('BLUE')
    expect(place(r, 'Route Aravet', 'SLOPE').difficulty).toBe('GREEN')
    expect(place(r, 'Aravet', 'LIFT')).toBeTruthy()
  })

  test('removed: beginner areas, sledge runs, freeride and village carpets', () => {
    const names = new Set(r.graph.ways.map((w) => w.name && key(w.name)))
    for (const n of ['Luge Villeneuve', 'Bois', 'Pitchoune', 'École Fréjus', 'Exercice Ratier 1', 'Oursons de Pralong', 'Télécorde de Fréjus', 'Siflotte'])
      expect(names.has(key(n)), n).toBe(false)
  })
})
