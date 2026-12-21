import { createStore, del, get, set } from 'idb-keyval'
import { knownResortById, resortDataVersion } from '../../core/graph/knownResorts'
import { migrateScale, type Bounds, type ResortGraph, type SkiLevel } from '../../core/model/model'
import { parseSkiAreaIndex, type SkiAreaSummary } from '../../core/skidata/skidata'
import { Capacitor } from '@capacitor/core'
import type { DownloadRequest, DownloadResponse } from './download.worker'

/** A resort saved on this device, as listed in the picker. */
export interface CachedResort {
  id: string
  name: string
  bounds: Bounds
  slopeCount: number
  liftCount: number
  downloadedAtEpochMs: number
  verified: boolean
}

export interface Settings {
  level: SkiLevel
  resortId: string | null
  fromId: string | null
  toId: string | null
  includeClosedLifts: boolean
  /** Riding a snowboard: slower on flats, and routes avoid them. */
  snowboard: boolean
}

const DEFAULT_SETTINGS: Settings = { level: 'BLUE', resortId: null, fromId: null, toId: null, includeClosedLifts: false, snowboard: false }

const store = createStore('skimapper', 'data')
const INDEX = 'resorts'
const graphKey = (id: string) => `resort:${id}`

function summaryOf(graph: ResortGraph): CachedResort {
  const named = (kind: 'SLOPE' | 'LIFT') => new Set(graph.ways.filter((w) => w.kind === kind && w.name).map((w) => w.name)).size
  return {
    id: graph.id,
    name: graph.name,
    bounds: graph.bounds,
    slopeCount: named('SLOPE'),
    liftCount: named('LIFT'),
    downloadedAtEpochMs: Date.now(),
    verified: knownResortById(graph.id) !== undefined,
  }
}

/** Resort graphs in IndexedDB, so they route offline. */
export const resorts = {
  async list(): Promise<CachedResort[]> {
    return (await get<CachedResort[]>(INDEX, store)) ?? []
  },
  async load(id: string): Promise<ResortGraph | null> {
    const graph = await get<ResortGraph>(graphKey(id), store)
    return graph ? migrateScale(graph) : null
  },
  async save(graph: ResortGraph): Promise<CachedResort[]> {
    await set(graphKey(graph.id), graph, store)
    const list = (await this.list()).filter((r) => r.id !== graph.id)
    list.unshift(summaryOf(graph))
    await set(INDEX, list, store)
    return list
  },
  async remove(id: string): Promise<CachedResort[]> {
    await del(graphKey(id), store)
    const list = (await this.list()).filter((r) => r.id !== id)
    await set(INDEX, list, store)
    return list
  },
}

export const settings = {
  async load(): Promise<Settings> {
    return { ...DEFAULT_SETTINGS, ...((await get<Partial<Settings>>('settings', store)) ?? {}) }
  },
  async save(s: Settings): Promise<void> {
    await set('settings', s, store)
  },
}

/**
 * Where the hosted ski data lives. The web app uses its own origin; the Android app ships the verified
 * resorts but fetches other ski areas (about 25 MB in all, not bundled) from the website.
 */
const WEBSITE = 'https://skimapper.vercel.app/'
const dataUrl = (path: string, bundled: boolean) =>
  new URL(path, Capacitor.isNativePlatform() && !bundled ? WEBSITE : document.baseURI).href

let indexPromise: Promise<SkiAreaSummary[]> | null = null

/** Every hosted ski area (skiareas/index.json, ~0.7 MB), fetched once. */
export function skiAreaIndex(): Promise<SkiAreaSummary[]> {
  indexPromise ??= fetch(dataUrl('skiareas/index.json', false))
    .then((r) => {
      if (!r.ok) throw new Error(`The ski area list could not be loaded (HTTP ${r.status}).`)
      return r.text()
    })
    .then(parseSkiAreaIndex)
    .catch((e: unknown) => {
      indexPromise = null
      throw e instanceof TypeError ? new Error('No connection: the ski area list could not be loaded.') : e
    })
  return indexPromise
}

/** Downloads and builds a resort in a Web Worker. */
export function downloadResort(target: { area: SkiAreaSummary } | { knownId: string }): Promise<ResortGraph> {
  let request: DownloadRequest
  if ('knownId' in target) {
    const known = knownResortById(target.knownId)!
    request = { id: known.id, name: known.name, bounds: known.bounds, knownId: known.id, url: dataUrl(`resorts/${known.id}/skidata.json`, true) }
  } else {
    const a = target.area
    request = { id: a.id, name: a.name, bounds: a.bounds, url: dataUrl(`skiareas/${encodeURIComponent(a.id)}.json`, false) }
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./download.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<DownloadResponse>) => {
      worker.terminate()
      if (e.data.ok) resolve(e.data.graph)
      else reject(new Error(e.data.error))
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(new Error(e.message || 'The download failed'))
    }
    worker.postMessage(request)
  })
}

/** True if a saved verified resort was built with older corrections. */
export function isOutdated(graph: ResortGraph): boolean {
  const known = knownResortById(graph.id)
  return known !== undefined && graph.dataVersion !== resortDataVersion(known)
}
