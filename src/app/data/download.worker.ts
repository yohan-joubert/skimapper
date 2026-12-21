/// <reference lib="webworker" />
import { buildGraph } from '../../core/graph/builder'
import { knownResortById, resortDataVersion } from '../../core/graph/knownResorts'
import type { Bounds, ResortGraph } from '../../core/model/model'
import { parseSkiData } from '../../core/skidata/skidata'

/** Downloads a ski area file (OpenSkiData, hosted by SkiMapper) and builds its graph off the main thread. */
export type DownloadRequest = { id: string; name: string; bounds: Bounds; url: string; knownId?: string }
export type DownloadResponse = { ok: true; graph: ResortGraph } | { ok: false; error: string }

self.onmessage = async (e: MessageEvent<DownloadRequest>) => {
  const request = e.data
  try {
    let response: Response
    try {
      response = await fetch(request.url, { signal: AbortSignal.timeout(60_000) })
    } catch {
      throw new Error('No connection: the ski area could not be downloaded.')
    }
    if (!response.ok) throw new Error(`The ski area could not be downloaded (HTTP ${response.status}).`)
    const known = request.knownId ? knownResortById(request.knownId) : undefined
    const graph = buildGraph({ id: request.id, name: request.name, bounds: request.bounds, data: parseSkiData(await response.text()), overrides: known?.overrides })
    if (graph.ways.length === 0) throw new Error('No slopes or lifts found in this area.')
    if (known) graph.dataVersion = resortDataVersion(known)
    self.postMessage({ ok: true, graph } satisfies DownloadResponse)
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies DownloadResponse)
  }
}
