import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { feedLiftType, matchLiftStatus } from '../src/core/status/liftStatus'
import { parseSkiBanffHtml, parseSkiLouiseXml, parseSkiWhitefishHtml, parseZaneray } from '../src/core/status/northAmerica'
import { key } from '../src/core/model/names'
import { loadResort } from './helpers'

const fixture = (name: string) => readFileSync(`test/fixtures/${name}`, 'utf8')

const FEEDS = {
  'jackson-hole': () => parseZaneray(JSON.parse(fixture('zaneray-jackson-hole-2026-12-21.json'))),
  'lake-louise': () => parseSkiLouiseXml(fixture('skilouise-status-lake-louise-2026-12-21.xml')),
  'banff-sunshine': () => parseSkiBanffHtml(fixture('skibanff-banff-sunshine-2026-12-21.html')),
  whitefish: () => parseSkiWhitefishHtml(fixture('skiwhitefish-whitefish-2026-12-21.html')),
}

describe('North American lift feeds', () => {
  test('Jackson Hole (Zaneray): every lift, FORECAST before opening time → opening', () => {
    const p = FEEDS['jackson-hole']()
    expect(p.lifts.length).toBe(13)
    expect(p.updatedAt).toMatch(/^2026-12-20/)
    expect(p.lifts.find((l) => l.name === 'Aerial Tram')).toMatchObject({ state: 'EXPECTED', hours: 'from 09:00 AM' })
    expect(feedLiftType(p.lifts.find((l) => l.name === 'Aerial Tram')!.type)).toBe('CABLE_CAR')
    expect(feedLiftType(p.lifts.find((l) => l.name === 'Bridger Gondola')!.type)).toBe('GONDOLA')
  })

  test('Lake Louise (XML): every lift with its area', () => {
    const p = FEEDS['lake-louise']()
    expect(p.lifts.length).toBe(13)
    expect(p.updatedAt).toBe('2026-12-20T17:59:52-06:00')
    expect(p.lifts.find((l) => l.name === 'Grizzly Gondola')).toMatchObject({ state: 'OPEN', sector: 'Front Side' })
    expect(new Set(p.lifts.map((l) => l.sector)).size).toBeGreaterThan(2)
  })

  test('Banff Sunshine (HTML): names, hours, states', () => {
    const p = FEEDS['banff-sunshine']()
    expect(p.lifts.length).toBe(12)
    expect(p.lifts.find((l) => l.name === "Goat's Eye Express Quad")).toMatchObject({ state: 'OPEN', hours: '9:30am-4:30pm' })
    expect(p.lifts.every((l) => l.name.length > 2 && !l.name.includes('<'))).toBe(true)
  })

  test('Whitefish (JSON-LD): lifts only, not the terrain parks', () => {
    const p = FEEDS.whitefish()
    expect(p.lifts.length).toBe(13)
    expect(p.lifts.some((l) => /terrain park/i.test(l.name))).toBe(false)
    expect(p.lifts.find((l) => l.name === 'Chair 1 - Big Mountain Express')).toMatchObject({ state: 'OPEN', hours: '9:30am - 4pm' })
  })
})

describe.each(Object.keys(FEEDS) as (keyof typeof FEEDS)[])('%s lift status', (id) => {
  const r = loadResort(id)
  const config = r.known.liftStatus!
  const matched = matchLiftStatus(r.places.places, { ...FEEDS[id](), fetchedAtEpochMs: 0 }, config)

  test('every feed lift is matched', () => {
    expect(matched.unmatched.map((e) => key(e.name)).sort()).toEqual([...(config.notInApp ?? [])].sort())
  })

  test('every lift has a status, except those the feed leaves out', () => {
    const without = r.places.places.filter((p) => p.kind === 'LIFT' && !matched.byPlace.has(p.id)).map((p) => p.key.split('|')[0])
    expect([...new Set(without)].sort()).toEqual([...(config.notInFeed ?? [])].sort())
  })
})
