import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { feedLiftType, matchLiftStatus } from '../src/core/status/liftStatus'
import { parseVailTerrainStatusHtml } from '../src/core/status/whistlerBlackcomb'
import { key } from '../src/core/model/names'
import { loadResort } from './helpers'

const parsed = () => parseVailTerrainStatusHtml(readFileSync('test/fixtures/vail-whistler-blackcomb-2026-12-21.html', 'utf8'))

describe('Whistler Blackcomb lift status (Vail TerrainStatusFeed)', () => {
  test('the parser reads every lift with its state, hours, type and mountain', () => {
    const p = parsed()
    expect(p.lifts.length).toBe(22)
    expect(p.updatedAt).toMatch(/^2026-12-20T17:55/)
    expect(p.lifts.find((l) => l.name === 'PEAK 2 PEAK Gondola')).toMatchObject({ state: 'EXPECTED', hours: '09:30 - 15:30', sector: 'Whistler' })
    expect(p.lifts.find((l) => l.name === 'Whistler Village Gondola - Lower')).toMatchObject({ state: 'EXPECTED', hours: '09:00 - 15:00' })
    expect(p.lifts.find((l) => l.name === 'Silver Carpet - Whistler - Olympic Zone')).toMatchObject({ state: 'CLOSED', hours: null })
    expect(feedLiftType(p.lifts.find((l) => l.name === 'Creekside Gondola')!.type)).toBe('GONDOLA')
    expect(feedLiftType(p.lifts.find((l) => l.name === 'Jersey Cream Express')!.type)).toBe('CHAIR_LIFT')
    expect(feedLiftType(p.lifts.find((l) => l.name === 'Super Carpet - Whistler - Olympic Zone')!.type)).toBe('MAGIC_CARPET')
  })

  test('numeric statuses (the page\'s first copy) read the same', () => {
    const html = readFileSync('test/fixtures/vail-whistler-blackcomb-2026-12-21.html', 'utf8')
    const first = html.slice(0, html.lastIndexOf('<script'))
    const p = parseVailTerrainStatusHtml(first)
    expect(p.lifts.map((l) => l.state)).toEqual(parsed().lifts.map((l) => l.state))
    expect(p.updatedAt).toBeNull()
  })

  const r = loadResort('whistler-blackcomb')
  const config = r.known.liftStatus!
  const matched = matchLiftStatus(r.places.places, { ...parsed(), fetchedAtEpochMs: 0 }, config)

  test('every feed lift is matched', () => {
    expect(matched.unmatched.map((e) => key(e.name)).sort()).toEqual([...(config.notInApp ?? [])].sort())
  })

  test('every lift has a status, except those the feed leaves out', () => {
    const without = r.places.places.filter((p) => p.kind === 'LIFT' && !matched.byPlace.has(p.id)).map((p) => p.key.split('|')[0])
    expect([...new Set(without)].sort()).toEqual([...(config.notInFeed ?? [])].sort())
  })
})
