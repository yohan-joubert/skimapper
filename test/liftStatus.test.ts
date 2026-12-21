import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { feedLiftType } from '../src/core/status/liftStatus'
import { parseLumiplanLifts } from '../src/core/status/lumiplan'
import { parseLumiplayLifts, type LumiplayDynamic, type LumiplayStatic } from '../src/core/status/lumiplay'

describe('Lumiplan widget (Tignes)', () => {
  const parsed = parseLumiplanLifts(readFileSync('test/fixtures/lumiplan-tignes-2026-12-20.html', 'utf8'))

  test('reads every lift with its state, type, hours and sector', () => {
    expect(parsed.lifts.length).toBe(72)
    expect(parsed.updatedAt).toMatch(/décembre 2026/)
    expect(parsed.lifts.find((l) => l.name === 'TSD DES LANCHES')).toEqual({ name: 'TSD DES LANCHES', type: 'Télésiège débrayable', state: 'OPEN', hours: '09:15 - 16:15', sector: 'GRANDE MOTTE' })
    expect(new Set(parsed.lifts.map((l) => l.state))).toEqual(new Set(['OPEN', 'CLOSED', 'EXPECTED']))
  })

  test('slopes and walks are not lifts', () => {
    expect(parsed.lifts.some((l) => /Ski Alpin|Piéton/.test(l.type))).toBe(false)
  })
})

describe('Lumiplay map (Paradiski)', () => {
  const fixture = JSON.parse(readFileSync('test/fixtures/lumiplay-paradiski-2026-12-20.json', 'utf8')) as { static: LumiplayStatic; dynamic: LumiplayDynamic }
  const lifts = parseLumiplayLifts(fixture.static, fixture.dynamic)

  test('reads every lift; OPEN → open, FORECAST → opening, anything else → closed', () => {
    expect(lifts.length).toBe(129)
    expect(lifts.every((l) => ['OPEN', 'EXPECTED', 'CLOSED'].includes(l.state))).toBe(true)
    const champagny = lifts.find((l) => l.name === 'CHAMPAGNY')!
    expect(champagny).toMatchObject({ type: 'Télécabine', state: 'OPEN', hours: '09:00 - 16:10' })
    expect(lifts.filter((l) => l.sector?.startsWith('La Plagne – ')).length).toBeGreaterThan(20)
    expect(lifts.filter((l) => l.sector?.startsWith('Les Arcs – ')).length).toBeGreaterThan(20)
  })
})

test('feed lift types', () => {
  expect(['Télésiège débrayable', 'Téléski', 'Télécabine', 'Téléphérique', 'Funiculaire', 'Tapis', 'Snowpark'].map(feedLiftType)).toEqual(['CHAIR_LIFT', 'DRAG_LIFT', 'GONDOLA', 'CABLE_CAR', 'FUNICULAR', 'MAGIC_CARPET', null])
})
