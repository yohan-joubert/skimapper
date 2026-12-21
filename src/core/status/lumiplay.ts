import type { LiftState, LiftStatusEntry } from './lumiplan.js'

/** public.lumiplay.link/interactive-map/v1/map/<id>/staticPoiData?lang=fr (only what we read). */
export interface LumiplayStatic {
  items: { data: { id: number; name: string; type: string; liftType?: string } }[]
  /** Sector members are listed as strings ("3862"), item ids as numbers. */
  resorts: { name: string; sectors: { name: string; itemIds: (number | string)[] }[] }[]
}

/** …/dynamicPoiData?lang=fr */
export interface LumiplayDynamic {
  items: { id: number; openingStatus?: string; openingTimesReal?: { beginTime: string; endTime: string }[] }[]
}

/** Lumiplay lift types, as French names (what Lumiplan feeds use, so matching works the same way). */
const LIFT_TYPE_NAMES: Record<string, string> = {
  DETACHABLE_CHAIRLIFT: 'Télésiège débrayable',
  DETACHABLE_BUBBLE_CHAIRLIFT: 'Télésiège débrayable',
  CHAIRLIFT: 'Télésiège',
  GONDOLA: 'Télécabine',
  CABRIOLET_GONDOLA: 'Télécabine',
  FUNITEL: 'Télécabine',
  TRAM: 'Téléphérique',
  FUNICULAR: 'Funiculaire',
  SURFACE_LIFT: 'Téléski',
  ROPE_TOW: 'Téléski',
  MAGIC_CARPET: 'Tapis',
}

function state(status: string | undefined): LiftState {
  if (status === 'OPEN') return 'OPEN'
  if (status === 'FORECAST') return 'EXPECTED'
  return 'CLOSED'
}

/** The sector of each item: "<resort> – <sector>". */
export function lumiplaySectors(data: LumiplayStatic): Map<number, string> {
  const out = new Map<number, string>()
  for (const r of data.resorts) for (const s of r.sectors) for (const id of s.itemIds) out.set(Number(id), `${r.name} – ${s.name}`)
  return out
}

/** Lifts with their live state. OPEN → open, FORECAST → opening, anything else → closed. */
export function parseLumiplayLifts(data: LumiplayStatic, live: LumiplayDynamic): LiftStatusEntry[] {
  const sectors = lumiplaySectors(data)
  const byId = new Map(live.items.map((i) => [i.id, i]))
  return data.items
    .filter((i) => i.data.type === 'LIFT')
    .map(({ data: d }) => {
      const l = byId.get(d.id)
      const times = l?.openingTimesReal ?? []
      return {
        name: d.name,
        type: LIFT_TYPE_NAMES[d.liftType ?? ''] ?? '',
        state: state(l?.openingStatus),
        hours: times.length ? times.map((t) => `${t.beginTime} - ${t.endTime}`).join(' / ') : null,
        sector: sectors.get(d.id) ?? null,
      }
    })
}
