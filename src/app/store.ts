import { useSyncExternalStore } from 'react'
import { knownResortById, type KnownResort } from '../core/graph/knownResorts'
import { locationPlace, MY_LOCATION_ID } from '../core/graph/location'
import { PlaceIndex, type Place } from '../core/graph/places'
import { graphScale, levelOn, type DifficultyScale, type ResortGraph, type SkiLevel } from '../core/model/model'
import type { SkiAreaSummary } from '../core/skidata/skidata'
import { Router, type PlanResult } from '../core/routing/router'
import { SKIS, SNOWBOARD } from '../core/routing/travelTimes'
import { closedWays, matchLiftStatus, type MatchedLiftStatus, type ResortLiftStatus } from '../core/status/liftStatus'
import { fetchLiftStatus, hasLiftStatus, REFRESH_MS } from './data/liftStatus'
import { currentPosition } from './data/geolocation'
import { downloadResort, isOutdated, resorts, settings, type CachedResort } from './data/repository'

/** Live lift openings for the open resort. */
export interface LiftStatusState {
  /** Whether this resort publishes lift openings at all (and the platform shows them). */
  available: boolean
  loading: boolean
  error: string | null
  raw: ResortLiftStatus | null
  matched: MatchedLiftStatus | null
  /** Ways of the lifts that aren't running. */
  closed: ReadonlySet<number>
  openCount: number
  total: number
}

const NO_STATUS: LiftStatusState = { available: false, loading: false, error: null, raw: null, matched: null, closed: new Set(), openCount: 0, total: 0 }

/** Everything the screens show. */
export type PlaceSlot = 'from' | 'to'

export interface LocationState {
  locating: PlaceSlot | null
  /** Why the last attempt failed (no permission, not in the ski area…), for the field that asked. */
  error: { slot: PlaceSlot; text: string } | null
}

/** The resort's difficulty scale, and the saved level read on it (a red skier is blue in North America). */
export const scaleOf = (ui: UiState): DifficultyScale => (ui.resort ? graphScale(ui.resort) : 'europe')
export const levelShown = (ui: UiState): SkiLevel => levelOn(scaleOf(ui), ui.level)

export interface UiState {
  /** The saved level, on any scale: kept as chosen, read on each resort's scale (levelShown). */
  level: SkiLevel
  resort: (ResortGraph & { verified: boolean }) | null
  places: PlaceIndex | null
  from: Place | null
  to: Place | null
  plan: PlanResult | null
  loadingResort: boolean
  /** Name of the resort being downloaded. */
  downloading: string | null
  cached: CachedResort[]
  liftStatus: LiftStatusState
  includeClosedLifts: boolean
  /** Snowboard modifier: flats are slower and avoided (routing/travelTimes.ts, router.ts). */
  snowboard: boolean
  /** The GPS: which field is waiting for a position, or why the last attempt failed. */
  location: LocationState
  /** A short message (mostly errors), shown as a toast. */
  message: string | null
}

let state: UiState = {
  level: 'BLUE',
  resort: null,
  places: null,
  from: null,
  to: null,
  plan: null,
  loadingResort: false,
  downloading: null,
  cached: [],
  liftStatus: NO_STATUS,
  includeClosedLifts: false,
  snowboard: false,
  location: { locating: null, error: null },
  message: null,
}
let router: Router | null = null
const listeners = new Set<() => void>()

function update(patch: Partial<UiState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export function useUi(): UiState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

/** Recomputes the routes after any change of start, destination, level or lift status. */
function replan(patch: Partial<UiState> = {}) {
  const next = { ...state, ...patch }
  let plan: PlanResult | null = null
  if (router && next.from && next.to) {
    const closed = next.includeClosedLifts ? new Set<number>() : next.liftStatus.closed
    plan = router.plan(next.from, next.to, next.level, closed, next.snowboard ? SNOWBOARD : SKIS)
  }
  update({ ...patch, plan })
}

function persist() {
  void settings.save({
    level: state.level,
    resortId: state.resort?.id ?? null,
    fromId: state.from?.id ?? null,
    toId: state.to?.id ?? null,
    includeClosedLifts: state.includeClosedLifts,
    snowboard: state.snowboard,
  })
}

// Opening a resort is asynchronous: only the latest request may change the state.
let openToken = 0
let refreshTimer: ReturnType<typeof setInterval> | null = null

/**
 * Shows a resort. "My location" is the default start: with no other start, the GPS is asked for one.
 * A "My location" place from before is tied again to the (possibly rebuilt) graph.
 */
function showResort(graph: ResortGraph, from: Place | null = null, to: Place | null = null, locateTo = false) {
  router = new Router(graph)
  const places = new PlaceIndex(graph)
  const known = knownResortById(graph.id)
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = null
  const liftStatus: LiftStatusState = hasLiftStatus(known) ? { ...NO_STATUS, available: true, loading: true } : NO_STATUS
  replan({
    resort: { ...graph, verified: known !== undefined },
    places,
    from: rebind(graph, places, from),
    to: rebind(graph, places, to),
    liftStatus,
    loadingResort: false,
    location: { locating: null, error: null },
  })
  persist()
  if (!state.from) void actions.useMyLocation('from', { quiet: true })
  if (locateTo && !state.to) void actions.useMyLocation('to', { quiet: true })
  if (liftStatus.available) {
    void actions.refreshLiftStatus()
    refreshTimer = setInterval(() => void actions.refreshLiftStatus(), REFRESH_MS)
  }
}

function rebind(graph: ResortGraph, places: PlaceIndex, p: Place | null): Place | null {
  if (!p) return null
  if (p.id === MY_LOCATION_ID && p.position) {
    const r = locationPlace(graph, p.position, p.position.atEpochMs)
    return r.type === 'found' ? r.place : null
  }
  return places.byId(p.id) ?? null
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const actions = {
  /** Loads settings, the saved resorts and the last resort. */
  async init() {
    const [s, cached] = await Promise.all([settings.load(), resorts.list()])
    update({ level: s.level, includeClosedLifts: s.includeClosedLifts, snowboard: s.snowboard, cached })
    if (!s.resortId || state.resort || state.loadingResort) return
    const token = ++openToken
    update({ loadingResort: true })
    const graph = await resorts.load(s.resortId)
    if (token !== openToken) return
    if (!graph) return update({ loadingResort: false })
    const places = new PlaceIndex(graph)
    // A saved "My location" is not reused: the start defaults to a fresh fix; a destination asks for one.
    showResort(graph, s.fromId ? (places.byId(s.fromId) ?? null) : null, s.toId ? (places.byId(s.toId) ?? null) : null, s.toId === MY_LOCATION_ID)
    if (isOutdated(graph)) void actions.refreshOutdated(graph)
  },

  /** Opens a saved resort. Saved verified resorts built with older corrections are rebuilt. */
  async openResort(id: string): Promise<boolean> {
    const token = ++openToken
    update({ loadingResort: true })
    try {
      const graph = await resorts.load(id)
      if (token !== openToken) return false
      if (!graph) {
        update({ loadingResort: false, message: 'This resort is no longer on the device.' })
        return false
      }
      showResort(graph)
      if (isOutdated(graph)) void actions.refreshOutdated(graph)
      return true
    } catch (e) {
      if (token === openToken) update({ loadingResort: false, message: errorText(e) })
      return false
    }
  },

  /** Rebuilds a saved verified resort with the current corrections; keeps the old copy if that fails. */
  async refreshOutdated(old: ResortGraph) {
    try {
      const graph = await downloadResort({ knownId: old.id })
      const cached = await resorts.save(graph)
      update({ cached })
      if (state.resort?.id === graph.id) showResort(graph, state.from, state.to)
    } catch {
      // Offline or servers busy: keep routing with the saved copy.
    }
  },

  async download(target: { known: KnownResort } | { area: SkiAreaSummary }): Promise<boolean> {
    const name = 'known' in target ? target.known.name : target.area.name
    const token = ++openToken
    update({ downloading: name })
    try {
      const graph = await downloadResort('known' in target ? { knownId: target.known.id } : { area: target.area })
      const cached = await resorts.save(graph)
      update({ cached, downloading: null })
      if (token !== openToken) return false
      showResort(graph)
      return true
    } catch (e) {
      update({ downloading: null, message: errorText(e) })
      return false
    }
  },

  async deleteResort(id: string) {
    const cached = await resorts.remove(id)
    if (state.resort?.id === id) {
      router = null
      if (refreshTimer) clearInterval(refreshTimer)
      update({ cached, resort: null, places: null, from: null, to: null, plan: null, liftStatus: NO_STATUS })
      persist()
    } else update({ cached })
  },

  /**
   * Sets [slot] to "My location" from a fresh GPS fix. [quiet]: the automatic default start, which
   * gives way to any place picked meanwhile. Errors show under the field, not as a toast.
   */
  async useMyLocation(slot: PlaceSlot, { quiet = false }: { quiet?: boolean } = {}) {
    const resortId = state.resort?.id
    if (!resortId) return
    const before = state[slot]
    update({ location: { locating: slot, error: null } })
    try {
      const fix = await currentPosition()
      // Another resort, or a place picked meanwhile: drop this fix.
      if (state.resort?.id !== resortId || !router) return
      if (state[slot] !== before && state[slot]?.id !== MY_LOCATION_ID)
        return update({ location: { ...state.location, locating: state.location.locating === slot ? null : state.location.locating } })
      const r = locationPlace(state.resort, fix)
      if (r.type === 'tooFar') {
        const km = r.distanceM >= 10_000 ? Math.round(r.distanceM / 1000) : Math.round(r.distanceM / 100) / 10
        return update({ location: { locating: null, error: { slot, text: `You are ${km} km from the slopes of ${state.resort.name}.` } } })
      }
      replan({ [slot]: r.place, location: { locating: null, error: null } })
      persist()
    } catch (e) {
      if (state.resort?.id !== resortId) return
      update({ location: { locating: null, error: quiet && state[slot] ? null : { slot, text: errorText(e) } } })
    }
  },

  /** A newer fix for "My location", if it is used and the last one is over a minute old. */
  refreshMyLocation() {
    for (const slot of ['from', 'to'] as const) {
      const p = state[slot]
      if (p?.id === MY_LOCATION_ID && p.position && Date.now() - p.position.atEpochMs > 60_000 && !state.location.locating)
        void actions.useMyLocation(slot, { quiet: true })
    }
  },

  setFrom(p: Place | null) {
    // A place picked by hand ends any wait for "My location" in this field (a late fix is dropped).
    const error = state.location.error?.slot === 'from' ? null : state.location.error
    const locating = state.location.locating === 'from' ? null : state.location.locating
    replan({ from: p, location: { locating, error } })
    persist()
  },
  setTo(p: Place | null) {
    // A place picked by hand ends any wait for "My location" in this field (a late fix is dropped).
    const error = state.location.error?.slot === 'to' ? null : state.location.error
    const locating = state.location.locating === 'to' ? null : state.location.locating
    replan({ to: p, location: { locating, error } })
    persist()
  },
  swap() {
    replan({ from: state.to, to: state.from })
    persist()
  },
  setLevel(level: SkiLevel) {
    replan({ level })
    persist()
  },
  setSnowboard(snowboard: boolean) {
    replan({ snowboard })
    persist()
  },
  setIncludeClosedLifts(includeClosedLifts: boolean) {
    replan({ includeClosedLifts })
    persist()
  },

  async refreshLiftStatus() {
    const resort = state.resort
    const known = resort ? knownResortById(resort.id) : undefined
    if (!resort || !known?.liftStatus || !state.places) return
    update({ liftStatus: { ...state.liftStatus, loading: true } })
    try {
      const raw = await fetchLiftStatus(resort.id)
      if (state.resort?.id !== resort.id || !state.places) return
      const matched = matchLiftStatus(state.places.places, raw, known.liftStatus)
      replan({
        liftStatus: {
          available: true,
          loading: false,
          error: null,
          raw,
          matched,
          closed: closedWays(matched),
          openCount: raw.lifts.filter((l) => l.state === 'OPEN').length,
          total: raw.lifts.length,
        },
      })
    } catch (e) {
      if (state.resort?.id === resort.id) update({ liftStatus: { ...state.liftStatus, loading: false, error: errorText(e) } })
    }
  },

  clearMessage() {
    update({ message: null })
  },
}
