// Relays resorts' lift-opening feeds as JSON: they have no CORS headers and some return HTML.
// Imports need .js extensions here (Vercel runs this file as plain ESM).
import { request as httpsRequest } from 'node:https'
import { parseLumiplanBulletin, parseLumiplanLifts, type ResortLiftStatus } from '../src/core/status/lumiplan.js'
import { parseLumiplayLifts, type LumiplayDynamic, type LumiplayStatic } from '../src/core/status/lumiplay.js'
import { parseVailTerrainStatusHtml } from '../src/core/status/whistlerBlackcomb.js'
import { parseSkiBanffHtml, parseSkiLouiseXml, parseSkiWhitefishHtml, parseZaneray, type ZanerayFeed } from '../src/core/status/northAmerica.js'

const USER_AGENT = 'SkiMapper/0.2 (+https://skimapper.vercel.app)'
const TIMEOUT_MS = 15_000

type Source = () => Promise<Omit<ResortLiftStatus, 'fetchedAtEpochMs'>>

/** The Lumiplan widget of a WordPress site: POST admin-ajax.php, HTML in data.details. */
function lumiplanWordpress(url: string, params: Record<string, string> = {}): Source {
  return async () => {
    const body = new URLSearchParams({ action: 'get_lumiplan_data_pistes', station: 'all', type: 'details', saison: 'hiver', lang: 'fr_FR', ...params })
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`Lumiplan answered HTTP ${response.status}`)
    const json = (await response.json()) as { data?: { details?: string } }
    const html = json.data?.details
    if (typeof html !== 'string') throw new Error('Lumiplan answered without lift data')
    return parseLumiplanLifts(html)
  }
}

/**
 * GET a page with node:https. fetch() can't be used for servers slow to finish the TLS handshake: its
 * connect timeout (10 s, handshake included) can't be raised without the undici package. Lumiplan's
 * bulletin server takes 9–15 s to handshake (December 2026).
 */
function httpsGetText(url: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { headers: { 'User-Agent': USER_AGENT }, timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        return reject(new Error(`Lumiplan answered HTTP ${res.statusCode}`))
      }
      res.setEncoding('utf8')
      let body = ''
      res.on('data', (chunk: string) => (body += chunk))
      res.on('end', () => resolve(body))
      res.on('error', reject)
    })
    const timer = setTimeout(() => req.destroy(new Error('Lumiplan took too long to answer')), timeoutMs)
    req.on('close', () => clearTimeout(timer))
    req.on('timeout', () => req.destroy(new Error('Lumiplan took too long to answer')))
    req.on('error', reject)
    req.end()
  })
}

/** A Lumiplan bulletin page (HTML), like Chamonix's. The server is slow: allow 18 s (the app waits 20). */
function lumiplanBulletin(station: string): Source {
  return async () =>
    parseLumiplanBulletin(await httpsGetText(`https://bulletinv3.lumiplan.pro/bulletin.php?station=${encodeURIComponent(station)}`, 18_000))
}

/** A Lumiplay interactive map: static items (names, types) plus dynamic states. `lang` is required. */
function lumiplay(mapId: string): Source {
  const base = `https://public.lumiplay.link/interactive-map/v1/map/${mapId}`
  const get = async <T>(path: string): Promise<T> => {
    const response = await fetch(`${base}/${path}?lang=fr`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response.ok) throw new Error(`Lumiplay answered HTTP ${response.status}`)
    return (await response.json()) as T
  }
  return async () => {
    const [data, live] = await Promise.all([get<LumiplayStatic>('staticPoiData'), get<LumiplayDynamic>('dynamicPoiData')])
    return { updatedAt: null, lifts: parseLumiplayLifts(data, live) }
  }
}

/** GET a page or feed with fetch() and parse its text. */
function page(url: string, parse: (text: string) => Omit<ResortLiftStatus, 'fetchedAtEpochMs'>): Source {
  return async () => {
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response.ok) throw new Error(`The resort answered HTTP ${response.status}`)
    return parse(await response.text())
  }
}

const SOURCES: Record<string, Source> = {
  'tignes-val-disere': lumiplanWordpress('https://www.tignes.net/wp-admin/admin-ajax.php'),
  paradiski: lumiplay('49e0e3f9-d0a6-40c1-858e-6afeca4e7b75'),
  chamonix: lumiplanBulletin('chamonix'),
  'la-clusaz': lumiplay('e6173163-ed58-4409-98e8-c88d34e48599'),
  whitefish: page('https://skiwhitefish.com/snowreport/', parseSkiWhitefishHtml),
  'jackson-hole': page('https://jacksonhole-prod.zaneray.com/api/all.json', (text) => parseZaneray(JSON.parse(text) as ZanerayFeed)),
  'banff-sunshine': page('https://www.skibanff.com/the-mountain/mountain-report/lifts-trails-report', parseSkiBanffHtml),
  'lake-louise': page('https://ski-louise-status-page.vercel.app/api/ski-data', parseSkiLouiseXml),
  'whistler-blackcomb': page('https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx', parseVailTerrainStatusHtml),
}

const json = (body: unknown, status: number, cache: string) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } })

export async function GET(request: Request): Promise<Response> {
  const resort = new URL(request.url).searchParams.get('resort') ?? ''
  const source = Object.hasOwn(SOURCES, resort) ? SOURCES[resort] : undefined
  if (!source) return json({ error: 'No lift status for this resort' }, 404, 'public, max-age=3600')
  try {
    const status = await source()
    if (status.lifts.length === 0) throw new Error('The feed listed no lifts')
    return json({ ...status, fetchedAtEpochMs: Date.now() } satisfies ResortLiftStatus, 200, 'public, max-age=60, s-maxage=300, stale-while-revalidate=600')
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'The feed failed' }, 502, 'no-store')
  }
}
