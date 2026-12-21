import { readFileSync } from 'node:fs'
import { buildGraph } from '../src/core/graph/builder'
import { knownResortById, resortDataVersion, type KnownResort } from '../src/core/graph/knownResorts'
import type { ResortOverrides } from '../src/core/graph/overrides'
import { PlaceIndex } from '../src/core/graph/places'
import { parseSkiData } from '../src/core/skidata/skidata'
import { Router } from '../src/core/routing/router'

/** A verified resort built from its shipped snapshot, as the app builds it. */
export function loadResort(id: string, overrides?: ResortOverrides) {
  const known = knownResortById(id) as KnownResort
  const data = parseSkiData(readFileSync(`public/resorts/${id}/skidata.json`, 'utf8'))
  const graph = buildGraph({ id, name: known.name, bounds: known.bounds, data, overrides: overrides ?? known.overrides })
  graph.dataVersion = resortDataVersion(known)
  return { known, graph, places: new PlaceIndex(graph), router: new Router(graph) }
}

export type LoadedResort = ReturnType<typeof loadResort>

/** The place called [name] (by key), of [kind] if given. */
export function place(r: LoadedResort, name: string, kind?: 'SLOPE' | 'LIFT') {
  const found = r.places.search(name, 400).filter((p) => (!kind || p.kind === kind))
  const exact = found.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? found[0]
  if (!exact) throw new Error(`No place "${name}"`)
  return exact
}
