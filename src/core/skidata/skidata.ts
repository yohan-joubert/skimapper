import type { Bounds } from '../model/model'
import { fold } from '../model/names'

/**
 * Ski data from OpenSkiData (https://openskidata.org), built from OpenStreetMap by OpenSkiMap.org.
 * tools/build_openskidata.py turns its daily download into small files SkiMapper hosts itself
 * (OpenSkiMap's own tile server may not be used by other apps):
 * - skiareas/index.json: every operating downhill ski area, for search;
 * - skiareas/<id>.json and resorts/<verified id>/skidata.json: runs and lifts.
 * Attribution: OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL).
 */
export const SKIDATA_ATTRIBUTION = 'OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL)'

export interface RawNode {
  id: number
  lat: number
  lon: number
  /** Height in metres, from OpenSkiData's terrain model (files of version 2). */
  ele?: number
}

/** A run or lift, with OpenStreetMap-style tags so the builder reads both the same way. */
export interface RawWay {
  /** The OpenStreetMap way id (overrides use it), or a negative id when there is none. */
  id: number
  nodes: number[]
  tags: Record<string, string>
}

export interface RawData {
  nodes: Map<number, RawNode>
  ways: RawWay[]
  /** When the OpenStreetMap data dates from, epoch ms. */
  timestampMs: number | null
}

interface SkiDataRun {
  o: number | null
  n: string | null
  d: string | null
  c: number[]
  /** Heights: delta-encoded integer decimetres, one per point (version 2). */
  h?: number[]
}

interface SkiDataLift {
  o: number | null
  n: string | null
  t: string
  s: number | null
  x: boolean | null
  c: number[]
  h?: number[]
}

interface SkiDataFile {
  v: 1 | 2
  osmTimestamp: string
  name: string
  runs: SkiDataRun[]
  lifts: SkiDataLift[]
}

/** A ski area file → nodes and tagged ways. Identical points become one node, so junctions are kept. */
export function parseSkiData(text: string): RawData {
  const file = JSON.parse(text) as SkiDataFile
  if (file.v !== 1 && file.v !== 2) throw new Error('This ski area file is in an unknown format.')
  const nodes = new Map<number, RawNode>()
  const ids = new Map<string, number>()
  const decode = (c: number[], h?: number[]): number[] => {
    const out: number[] = []
    let lat = 0
    let lon = 0
    let dm = 0
    const heights = h && h.length * 2 === c.length ? h : undefined
    for (let i = 0; i + 1 < c.length; i += 2) {
      lat += c[i]
      lon += c[i + 1]
      if (heights) dm += heights[i / 2]
      const k = `${lat},${lon}`
      let id = ids.get(k)
      if (id === undefined) {
        id = ids.size + 1
        ids.set(k, id)
        nodes.set(id, heights ? { id, lat: lat / 1e6, lon: lon / 1e6, ele: dm / 10 } : { id, lat: lat / 1e6, lon: lon / 1e6 })
      } else if (heights && nodes.get(id)!.ele === undefined) nodes.get(id)!.ele = dm / 10
      if (out[out.length - 1] !== id) out.push(id)
    }
    return out
  }
  let noId = 0
  const wayId = (o: number | null) => o ?? -1_000_000 - ++noId
  const ways: RawWay[] = []
  for (const r of file.runs) {
    const tags: Record<string, string> = { 'piste:type': 'downhill' }
    if (r.n) tags.name = r.n
    if (r.d) tags['piste:difficulty'] = r.d
    ways.push({ id: wayId(r.o), nodes: decode(r.c, r.h), tags })
  }
  for (const l of file.lifts) {
    const tags: Record<string, string> = l.t === 'funicular' ? { railway: 'funicular' } : { aerialway: l.t }
    if (l.n) tags.name = l.n
    if (l.s) tags['aerialway:duration'] = `${Math.floor(l.s / 60)}:${String(Math.round(l.s % 60)).padStart(2, '0')}`
    if (l.x) tags['aerialway:detachable'] = 'yes'
    ways.push({ id: wayId(l.o), nodes: decode(l.c, l.h), tags })
  }
  const ts = Date.parse(file.osmTimestamp)
  return { nodes, ways, timestampMs: Number.isNaN(ts) ? null : ts }
}

/** A ski area from skiareas/index.json. */
export interface SkiAreaSummary {
  id: string
  name: string
  /** Villages and regions it covers. */
  places: string[]
  country: string | null
  bounds: Bounds
  runs: number
  lifts: number
}

interface IndexFile {
  v: 1
  osmTimestamp: string
  areas: (Omit<SkiAreaSummary, 'bounds'> & { bounds: [number, number, number, number] })[]
}

export function parseSkiAreaIndex(text: string): SkiAreaSummary[] {
  const file = JSON.parse(text) as IndexFile
  return file.areas.map((a) => ({ ...a, bounds: { south: a.bounds[0], west: a.bounds[1], north: a.bounds[2], east: a.bounds[3] } }))
}

/**
 * Ski areas whose name or places contain every word of [query], best first:
 * name starting with the query, every word starting a word of the name, of a place, then words found
 * inside the name, inside a place ("les ar" → Les Arcs before Villars); the biggest areas first in each.
 */
export function searchSkiAreas(index: SkiAreaSummary[], query: string, limit = 10): SkiAreaSummary[] {
  const q = fold(query)
  if (!q) return []
  const words = q.split(' ')
  const startsWords = (text: string) => {
    const parts = text.split(/[^a-z0-9]+/)
    return words.every((w) => parts.some((p) => p.startsWith(w)))
  }
  const contains = (text: string) => words.every((w) => text.includes(w))
  const rank = (a: SkiAreaSummary) => {
    const name = fold(a.name)
    const places = a.places.map(fold)
    if (name.startsWith(q)) return 0
    if (startsWords(name)) return 1
    if (places.some(startsWords)) return 2
    if (contains(name)) return 3
    if (places.some(contains)) return 4
    return 5
  }
  return index
    .map((a) => ({ a, r: rank(a) }))
    .filter((x) => x.r < 5)
    .sort((x, y) => x.r - y.r || y.a.runs - x.a.runs)
    .slice(0, limit)
    .map((x) => x.a)
}
