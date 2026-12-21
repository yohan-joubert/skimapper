import { readFileSync } from 'node:fs'
import { expect } from 'vitest'
import type { SkiLevel } from '../src/core/model/model'
import { key } from '../src/core/model/names'
import type { LoadedResort } from './helpers'
import { place } from './helpers'

interface OfficialEntry {
  name: string
  osmName?: string
  colour?: SkiLevel
  type?: string
  sector?: string
}
export interface Official {
  slopes: OfficialEntry[]
  lifts: OfficialEntry[]
}

export const loadOfficial = (id: string): Official => JSON.parse(readFileSync(`src/resorts/${id}/official.json`, 'utf8'))

const entryKey = (e: OfficialEntry) => key(e.osmName ?? e.name)

/** What the built graph has of each official slope and lift (after overrides). */
export function coverage(r: LoadedResort, official: Official) {
  const slopeColours = new Map<string, Set<SkiLevel | null>>()
  const lifts = new Set<string>()
  for (const w of r.graph.ways) {
    if (!w.name) continue
    if (w.kind === 'SLOPE') (slopeColours.get(key(w.name)) ?? slopeColours.set(key(w.name), new Set()).get(key(w.name))!).add(w.difficulty)
    else lifts.add(key(w.name))
  }
  const missingSlopes = official.slopes.filter((s) => !slopeColours.has(entryKey(s))).map((s) => s.name)
  const colourGaps = official.slopes
    .filter((s) => slopeColours.has(entryKey(s)) && s.colour && !slopeColours.get(entryKey(s))!.has(s.colour))
    .map((s) => s.name)
  const missingLifts = official.lifts.filter((l) => !lifts.has(entryKey(l))).map((l) => l.name)
  return { missingSlopes, colourGaps, missingLifts, slopeShare: 1 - missingSlopes.length / Math.max(official.slopes.length, 1) }
}

/** Asserts coverage stays at least as good as now. */
export function checkCoverage(r: LoadedResort, official: Official, minSlopeShare: number, maxMissingLifts: number, knownColourGaps: string[] = []) {
  const c = coverage(r, official)
  expect(c.slopeShare, `missing slopes: ${c.missingSlopes.join(', ')}`).toBeGreaterThanOrEqual(minSlopeShare)
  expect(c.missingLifts.length, `missing lifts: ${c.missingLifts.join(', ')}`).toBeLessThanOrEqual(maxMissingLifts)
  expect(c.colourGaps.filter((n) => !knownColourGaps.includes(n)), 'colours that differ from the official map').toEqual([])
  return c
}

/** Official slopes and lifts a black-level skier can't reach from any of [startLifts]. */
export function unreachable(r: LoadedResort, official: Official, startLifts: string[]): string[] {
  const sources = startLifts.flatMap((n) => place(r, n, 'LIFT').starts)
  const seen = r.router.reachable(sources, 'DOUBLE_BLACK')
  const byKey = new Map<string, number[]>()
  for (const p of r.places.places) byKey.set(p.key.split('|')[0], [...(byKey.get(p.key.split('|')[0]) ?? []), ...p.starts])
  return [...official.slopes, ...official.lifts]
    .filter((e) => byKey.has(entryKey(e)) && !byKey.get(entryKey(e))!.some((n) => seen[n]))
    .map((e) => e.name)
}

export function checkReachable(r: LoadedResort, official: Official, startLifts: string[], maxUnreachable: number) {
  const u = unreachable(r, official, startLifts)
  expect(u.length, `unreachable: ${u.join(', ')}`).toBeLessThanOrEqual(maxUnreachable)
  return u
}

/** Fastest route's step names, or the plan type when there is none. */
export function fastestSteps(r: LoadedResort, from: string, to: string, level: SkiLevel): string[] | string {
  const res = r.router.plan(place(r, from), place(r, to), level)
  if (res.type !== 'found') return res.type
  return res.options.find((o) => o.modes.includes('FASTEST'))!.steps.map((s) => s.name)
}
