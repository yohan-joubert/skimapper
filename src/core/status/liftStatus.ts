import type { Place } from '../graph/places'
import type { LiftType } from '../model/model'
import { fold, key } from '../model/names'
import type { LiftStatusEntry, ResortLiftStatus } from './lumiplan'

export { parseLumiplanLifts, type LiftState, type LiftStatusEntry, type ResortLiftStatus } from './lumiplan'

/** How a resort's feed names relate to SkiMapper's lift names (src/resorts/<id>/lift-status.json). */
export interface LiftStatusConfig {
  source: string
  /**
   * Feed name → SkiMapper lift keys, where key() alone doesn't match. The feed name is looked up
   * folded in full first ("tk lanches"), then as a key ("lanches").
   */
  aliases: Record<string, string[]>
  /** Feed lifts with no counterpart in the map data (keys). */
  notInApp?: string[]
  /** SkiMapper lifts the feed doesn't list (keys). */
  notInFeed?: string[]
}

/** The lift type a feed type stands for ("Télésiège débrayable" → CHAIR_LIFT). */
export function feedLiftType(type: string): LiftType | null {
  const t = fold(type)
  if (t.startsWith('telesiege')) return 'CHAIR_LIFT'
  if (t.startsWith('teleski') || t.startsWith('telecorde')) return 'DRAG_LIFT'
  if (t.startsWith('telecabine') || t.startsWith('funitel')) return 'GONDOLA'
  if (t.startsWith('telepherique')) return 'CABLE_CAR'
  if (t.startsWith('funiculaire')) return 'FUNICULAR'
  if (t.startsWith('tapis')) return 'MAGIC_CARPET'
  return null
}

export interface MatchedLiftStatus {
  /** By way index. */
  byWay: Map<number, LiftStatusEntry>
  /** By place id. */
  byPlace: Map<string, LiftStatusEntry>
  /** Feed lifts that matched no SkiMapper lift. */
  unmatched: LiftStatusEntry[]
}

/**
 * Matches the feed's lifts to the app's lift places: by key() (or an alias), then by the feed's lift
 * type when one name fits several places. Places are keyed "name" or "name|near lift".
 */
export function matchLiftStatus(places: Place[], status: ResortLiftStatus, config: LiftStatusConfig): MatchedLiftStatus {
  const liftsByKey = new Map<string, Place[]>()
  for (const p of places) {
    if (p.kind !== 'LIFT') continue
    for (const k of new Set([p.key, p.key.split('|')[0]])) liftsByKey.set(k, [...(liftsByKey.get(k) ?? []), p])
  }
  const aliases = new Map(Object.entries(config.aliases))
  const byWay = new Map<number, LiftStatusEntry>()
  const byPlace = new Map<string, LiftStatusEntry>()
  const unmatched: LiftStatusEntry[] = []
  for (const entry of status.lifts) {
    const keys = aliases.get(fold(entry.name)) ?? aliases.get(key(entry.name)) ?? [key(entry.name)]
    let found = keys.flatMap((k) => liftsByKey.get(k) ?? [])
    if (found.length > 1 && !aliases.has(fold(entry.name)) && !aliases.has(key(entry.name))) {
      const type = feedLiftType(entry.type)
      const sameType = found.filter((p) => p.liftType === type)
      if (sameType.length > 0) found = sameType
    }
    if (found.length === 0) {
      unmatched.push(entry)
      continue
    }
    for (const p of found) {
      byPlace.set(p.id, entry)
      for (const w of p.ways) byWay.set(w, entry)
    }
  }
  return { byWay, byPlace, unmatched }
}

/** Way indices of the lifts that aren't running. */
export function closedWays(matched: MatchedLiftStatus): Set<number> {
  const out = new Set<number>()
  for (const [w, e] of matched.byWay) if (e.state !== 'OPEN') out.add(w)
  return out
}
