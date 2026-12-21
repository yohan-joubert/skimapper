// Lift status of Vail Resorts' websites (Whistler Blackcomb). No runtime imports: this file also runs in the
// Vercel function (api/lift-status.ts), which imports it with a .js extension.
import type { LiftState, LiftStatusEntry, ResortLiftStatus } from './lumiplan.js'

type Parsed = Omit<ResortLiftStatus, 'fetchedAtEpochMs'>

interface VailLift {
  Name?: string
  Status?: string | number
  Type?: string
  Mountain?: string
  OpenTime?: string | null
  CloseTime?: string | null
}

interface VailFeed {
  Date?: string
  Lifts?: VailLift[]
  GroomingAreas?: { Name?: string; Lifts?: VailLift[] }[]
}

/** Status words, and the numbers the page's first copy of the feed uses for them. */
const STATE: Record<string, LiftState> = {
  open: 'OPEN',
  '1': 'OPEN',
  onhold: 'EXPECTED',
  '2': 'EXPECTED',
  scheduled: 'EXPECTED',
  '3': 'EXPECTED',
  closed: 'CLOSED',
  '0': 'CLOSED',
}

/** Vail's lift types (gondola, quad, six, triple, conveyor…) in the words feedLiftType() reads. */
function liftType(type: string, name: string): string {
  const t = `${type} ${name}`.toLowerCase()
  if (/tram/.test(t)) return 'Téléphérique'
  if (/gondola/.test(t)) return 'Télécabine'
  if (/conveyor|carpet/.test(t)) return 'Tapis'
  if (/t-?bar|platter|surface|rope/.test(t)) return 'Téléski'
  if (/chair|double|triple|quad|six|eight|express/.test(t)) return 'Télésiège'
  return ''
}

const clean = (s: string): string =>
  s
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

/** The JSON object that starts at text[start] ("{"), cut by brace matching outside strings. */
function objectAt(text: string, start: number): string | null {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1)
  }
  return null
}

/**
 * Whistler Blackcomb (Vail Resorts): the Terrain & Lift Status page, GET
 * whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx. The page embeds
 * `FR.TerrainStatusFeed = {…}` twice (statuses as numbers, then as words); `Lifts` lists every lift with
 * Status Open, OnHold, Scheduled (opens later today) or Closed, OpenTime and CloseTime, and Mountain.
 */
export function parseVailTerrainStatusHtml(html: string): Parsed {
  const feeds: VailFeed[] = []
  const marker = /TerrainStatusFeed\s*=\s*\{/g
  for (let m = marker.exec(html); m; m = marker.exec(html)) {
    const json = objectAt(html, m.index + m[0].length - 1)
    if (!json) continue
    try {
      feeds.push(JSON.parse(json) as VailFeed)
    } catch {
      // a copy that isn't plain JSON: try the next one
    }
  }
  const lifted = (f: VailFeed) => f.Lifts ?? (f.GroomingAreas ?? []).flatMap((a) => a.Lifts ?? [])
  // Prefer the copy whose statuses are words; both carry the same lifts.
  const feed = feeds.find((f) => lifted(f).some((l) => typeof l.Status === 'string')) ?? feeds[0]
  if (!feed) throw new Error('No TerrainStatusFeed in the page')
  const lifts = lifted(feed)
    .filter((l) => l.Name)
    .map((l): LiftStatusEntry => {
      const name = clean(l.Name!)
      return {
        name,
        type: liftType(l.Type ?? '', name),
        state: STATE[String(l.Status ?? '').toLowerCase().replace(/\s+/g, '')] ?? 'CLOSED',
        hours: l.OpenTime && l.CloseTime ? `${l.OpenTime} - ${l.CloseTime}` : null,
        sector: l.Mountain ? clean(l.Mountain.replace(/\s*Lifts$/i, '')) : null,
      }
    })
  const date = typeof feed.Date === 'string' && !feed.Date.startsWith('/Date') ? feed.Date : null
  return { updatedAt: date, lifts }
}
