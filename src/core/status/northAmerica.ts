// Lift-status feeds of the North American resorts. No runtime imports: this file also runs in the Vercel
// function (api/lift-status.ts), which imports it with a .js extension.
import type { LiftState, LiftStatusEntry, ResortLiftStatus } from './lumiplan.js'

type Parsed = Omit<ResortLiftStatus, 'fetchedAtEpochMs'>

const decode = (s: string): string =>
  s
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()

/** The lift type a North American name or feed type stands for, in the words feedLiftType() reads. */
function typeFromWords(text: string): string {
  const t = text.toLowerCase()
  if (/tram/.test(t)) return 'Téléphérique'
  if (/gondola/.test(t)) return 'Télécabine'
  if (/carpet|conveyor/.test(t)) return 'Tapis'
  if (/t-bar|platter|rope tow|surface/.test(t)) return 'Téléski'
  if (/chair|quad|double|triple|six|express/.test(t)) return 'Télésiège'
  return ''
}

/**
 * Jackson Hole: the resort website's backend (Zaneray), GET jacksonhole-prod.zaneray.com/api/all.json.
 * `lifts` is keyed by id; openingStatus OPEN, CLOSED, or FORECAST (expected to open: before opening time).
 */
export interface ZanerayFeed {
  lastModified?: string
  lifts: Record<string, { name: string; liftType?: string; openingStatus?: string; openingTime?: string }>
}

const ZANERAY_TYPE: Record<string, string> = {
  TRAM: 'Téléphérique',
  GONDOLA: 'Télécabine',
  CHAIRLIFT: 'Télésiège',
  DETACHABLE_CHAIRLIFT: 'Télésiège débrayable',
  SURFACE_LIFT: 'Téléski',
  MAGIC_CARPET: 'Tapis',
}

export function parseZaneray(feed: ZanerayFeed): Parsed {
  const lifts = Object.values(feed.lifts ?? {}).map(
    (l): LiftStatusEntry => ({
      name: l.name.trim(),
      type: ZANERAY_TYPE[l.liftType ?? ''] ?? typeFromWords(l.name),
      state: l.openingStatus === 'OPEN' ? 'OPEN' : l.openingStatus === 'FORECAST' ? 'EXPECTED' : 'CLOSED',
      hours: l.openingTime ? `from ${l.openingTime}` : null,
      sector: null,
    }),
  )
  return { updatedAt: feed.lastModified ?? null, lifts }
}

/**
 * Lake Louise: the resort's status app, GET ski-louise-status-page.vercel.app/api/ski-data (XML).
 * `<area name>` holds `<lift name status="Open|Closed" realtime=…>`. `status` is the day's opening, which
 * the resort's own page shows; `realtime` reads "Closed" outside opening hours, so it isn't used.
 */
export function parseSkiLouiseXml(xml: string): Parsed {
  const attrs = (tag: string): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const m of tag.matchAll(/([\w-]+)="([^"]*)"/g)) out[m[1]] = decode(m[2])
    return out
  }
  const lifts: LiftStatusEntry[] = []
  for (const area of xml.matchAll(/<area\b([^>]*)>([\s\S]*?)<\/area>/g)) {
    const sector = attrs(area[1]).name ?? null
    for (const tag of area[2].matchAll(/<lift\b[^>]*>/g)) {
      const a = attrs(tag[0])
      if (!a.name) continue
      lifts.push({ name: a.name, type: typeFromWords(a.name), state: a.status?.toLowerCase() === 'open' ? 'OPEN' : 'CLOSED', hours: null, sector })
    }
  }
  const updated = /<report\b[^>]*\bupdated="([^"]*)"/.exec(xml)
  return { updatedAt: updated ? updated[1] : null, lifts }
}

/**
 * Banff Sunshine: the resort's Lifts & Trails Report page (server-rendered HTML), GET
 * skibanff.com/the-mountain/mountain-report/lifts-trails-report. Each lift is a `node--type-lift` block
 * with its name in `.title`, hours in `.hours` and the state as hidden text: Open, Closed or Standby.
 */
export function parseSkiBanffHtml(html: string): Parsed {
  const lifts: LiftStatusEntry[] = []
  const blocks = html.split(/<div[^>]*class="[^"]*\bnode--type-lift\b/).slice(1)
  for (const raw of blocks) {
    const block = raw.split(/<div[^>]*class="[^"]*\bnode--type-(?!lift)/)[0]
    const title = /class="[^"]*\btitle\b[^"]*">([\s\S]*?)(?:<div|<\/div>)/.exec(block)
    if (!title) continue
    const name = decode(title[1].replace(/<[^>]+>/g, ' '))
    const hours = /class="[^"]*\bhours\b[^"]*">([\s\S]*?)<\/div>/.exec(block)
    const hidden = /class="visually-hidden">([\s\S]*?)<\/span>/.exec(block)
    const word = hidden ? decode(hidden[1]).toLowerCase() : ''
    const state: LiftState = word === 'open' ? 'OPEN' : word === 'standby' ? 'EXPECTED' : 'CLOSED'
    if (name) lifts.push({ name, type: typeFromWords(name), state, hours: hours ? decode(hours[1]) || null : null, sector: null })
  }
  return { updatedAt: null, lifts }
}

/**
 * Whitefish: the resort's snow report page, GET skiwhitefish.com/snowreport/. Its JSON-LD (schema.org
 * `@graph`) has an ItemList "#lifts" of Places with `additionalProperty` Status (Open / Closed) and
 * Operating Hours. "Terrain Parks" is listed there too and is skipped.
 */
export function parseSkiWhitefishHtml(html: string): Parsed {
  type Node = { '@id'?: string; '@type'?: string; itemListElement?: { item?: Place }[] }
  type Place = { name?: string; additionalProperty?: { name?: string; value?: string }[] }
  const lifts: LiftStatusEntry[] = []
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data: { '@graph'?: Node[] } & Node
    try {
      data = JSON.parse(m[1])
    } catch {
      continue
    }
    for (const node of data['@graph'] ?? [data]) {
      if (!node['@id']?.endsWith('#lifts')) continue
      for (const { item } of node.itemListElement ?? []) {
        const name = item?.name?.trim()
        if (!name || /terrain park/i.test(name)) continue
        const prop = (p: string) => item?.additionalProperty?.find((x) => x.name === p)?.value?.trim()
        lifts.push({ name, type: typeFromWords(name), state: prop('Status')?.toLowerCase() === 'open' ? 'OPEN' : 'CLOSED', hours: prop('Operating Hours') || null, sector: null })
      }
    }
  }
  return { updatedAt: null, lifts }
}
