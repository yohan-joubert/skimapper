import { fold } from '../model/names'
import type { SkiAreaSummary } from '../skidata/skidata'
import { searchSkiAreas } from '../skidata/skidata'
import { KNOWN_RESORTS, matchResort, type KnownResort } from './knownResorts'

/** One suggestion of the resort search: a verified resort, or an OpenSkiData ski area. */
export type ResortSuggestion =
  | { kind: 'known'; id: string; name: string; detail: string; known: KnownResort }
  | { kind: 'area'; id: string; name: string; detail: string; area: SkiAreaSummary }

const centre = (b: SkiAreaSummary['bounds']) => [(b.south + b.north) / 2, (b.west + b.east) / 2] as const

/** The verified resort whose bounds hold the area's centre: it covers that area. */
export function coveringResort(area: SkiAreaSummary): KnownResort | undefined {
  const [lat, lon] = centre(area.bounds)
  return KNOWN_RESORTS.find((r) => lat >= r.bounds.south && lat <= r.bounds.north && lon >= r.bounds.west && lon <= r.bounds.east)
}

/** Every word of [query] starts a word of [name] ("val tho" → "Val Thorens", not "Les Planards" for "ar"). */
function startsWords(name: string, query: string): boolean {
  const words = fold(name).split(/[^a-z0-9]+/)
  return fold(query).split(' ').every((q) => words.some((w) => w.startsWith(q)))
}

/**
 * Suggestions for [query]: verified resorts first (by name, alias or village, or because a matching ski
 * area lies inside them), then OpenSkiData ski areas, biggest first. [index] is null while the ski area
 * list is loading or when it couldn't be loaded: only verified resorts are suggested then.
 */
export function suggestResorts(index: SkiAreaSummary[] | null, query: string, limit = 12): ResortSuggestion[] {
  if (!query.trim()) return []
  const known = new Map<string, { k: KnownResort; via: string | null }>()
  for (const k of KNOWN_RESORTS) {
    const via = matchResort(k, query)
    if (via !== null) known.set(k.id, { k, via })
  }
  const areas: SkiAreaSummary[] = []
  for (const a of index ? searchSkiAreas(index, query, 40) : []) {
    const k = coveringResort(a)
    if (!k) areas.push(a)
    // A small area inside a verified resort suggests that resort only when its name really matches.
    else if (!known.has(k.id) && startsWords(a.name, query)) known.set(k.id, { k, via: a.name })
  }
  const out: ResortSuggestion[] = [...known.values()].map(({ k, via }) => ({
    kind: 'known',
    id: `known:${k.id}`,
    name: k.name,
    detail: [via && via !== k.name ? via : null, 'checked against the official map'].filter(Boolean).join(' · '),
    known: k,
  }))
  for (const a of areas) {
    if (out.length >= limit) break
    out.push({
      kind: 'area',
      id: `area:${a.id}`,
      name: a.name,
      detail: [a.places.slice(0, 2).join(', '), a.country, `${a.runs} runs · ${a.lifts} lifts`].filter(Boolean).join(' · '),
      area: a,
    })
  }
  return out
}
