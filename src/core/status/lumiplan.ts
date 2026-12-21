// No imports: this file also runs in the Vercel function (api/lift-status.ts).

export type LiftState = 'OPEN' | 'EXPECTED' | 'CLOSED'

/** One lift as the resort's feed reports it. */
export interface LiftStatusEntry {
  /** The feed's name, e.g. "TSD DES LANCHES". */
  name: string
  /** The feed's type, e.g. "Télésiège débrayable". */
  type: string
  state: LiftState
  /** Today's hours, e.g. "09:15 - 16:15", if given. */
  hours: string | null
  sector: string | null
}

/** What /api/lift-status returns. */
export interface ResortLiftStatus {
  /** The feed's own "updated" text, if it has one. */
  updatedAt: string | null
  fetchedAtEpochMs: number
  lifts: LiftStatusEntry[]
}

const LIFT_ICONS = /^icon-(telesiege|teleski|telecabine|telepherique|funiculaire|tapis-roulant|telecorde|funitel)/

const STATE_BY_CLASS: Record<string, LiftState> = { ouvert: 'OPEN', prevision: 'EXPECTED', ferme: 'CLOSED', 'hors-periode': 'CLOSED' }

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Lifts from Lumiplan's openings widget (the `details` HTML of admin-ajax.php
 * action=get_lumiplan_data_pistes). Each sector has an <h3> name, then lists of entries:
 * an icon, "NAME - Type", a status span (ouvert, ferme, prevision, hors-periode) and hours.
 */
export function parseLumiplanLifts(html: string): { updatedAt: string | null; lifts: LiftStatusEntry[] } {
  const lifts: LiftStatusEntry[] = []
  const updated = /class="datas__maj">\s*Mise à jour le\s*([^<]+)</.exec(html)
  // Split by sector header, keeping the sector names.
  const parts = html.split(/<h3>/)
  for (const part of parts.slice(1)) {
    const sector = decode(part.slice(0, part.indexOf('</h3>')))
    const entries = part.split('class="datas__detail"').slice(1)
    for (const entry of entries) {
      const icon = /<i class="(icon-[^"]+)"/.exec(entry)?.[1] ?? ''
      if (!LIFT_ICONS.test(icon)) continue
      const rawName = /class="datas__detail-name">([\s\S]*?)<\/span>\s*(?:<span|<div)/.exec(entry)?.[1]
      const stateClass = /class="datas__detail-status ([a-z-]+)"/.exec(entry)?.[1]
      if (!rawName || !stateClass) continue
      const full = decode(rawName)
      const dash = full.lastIndexOf(' - ')
      const hours = /class="datas__detail-horaires">([\s\S]*?)<\/div>/.exec(entry)?.[1]
      lifts.push({
        name: dash > 0 ? full.slice(0, dash) : full,
        type: dash > 0 ? full.slice(dash + 3) : '',
        state: STATE_BY_CLASS[stateClass] ?? 'CLOSED',
        hours: hours ? decode(hours.replace(/<br\s*\/?>/g, ' / ')).replace(/\s*\/\s*$/, '') || null : null,
        sector: sector || null,
      })
    }
  }
  return { updatedAt: updated ? updated[1].trim() : null, lifts }
}

const BULLETIN_LIFTS: Record<string, string> = {
  GONDOLA: 'Télécabine',
  TRAM: 'Téléphérique',
  CHAIRLIFT: 'Télésiège',
  DETACHABLE_CHAIRLIFT: 'Télésiège débrayable',
  SURFACE_LIFT: 'Téléski',
  ROPE_TOW: 'Fil neige',
  MAGIC_CARPET: 'Tapis',
  FUNICULAR: 'Funiculaire',
}

const BULLETIN_STATE: Record<string, LiftState> = { opened: 'OPEN', delayed: 'EXPECTED', scheduled: 'EXPECTED', closed: 'CLOSED' }

/**
 * Lifts from a Lumiplan bulletin page (bulletinv3.lumiplan.pro/bulletin.php?station=…, Chamonix). Each sector
 * is an <h2 class="bloc_title_text">; each entry a <div class="POI_info"> with a type picture
 * (image/type/GONDOLA.svg…), a name (<span class="nom">), hours (<div class="heure">) and a state picture
 * (image/etats/lp_runway_trail_opened|delayed|scheduled|closed.svg). Slopes and other entries are skipped.
 */
export function parseLumiplanBulletin(html: string): { updatedAt: string | null; lifts: LiftStatusEntry[] } {
  const lifts: LiftStatusEntry[] = []
  for (const part of html.split('<h2 class="bloc_title_text">').slice(1)) {
    const sector = decode(part.slice(0, part.indexOf('<')))
    for (const entry of part.split('<div class="POI_info">').slice(1)) {
      const type = /src="image\/type\/([A-Z_]+)\.svg"/.exec(entry)?.[1]
      if (!type || !BULLETIN_LIFTS[type]) continue
      const name = /<span class="nom">([^<]*)<\/span>/.exec(entry)?.[1]
      const state = /src="image\/etats\/lp_runway_trail_([a-z_]+)\.svg"/.exec(entry)?.[1]
      if (!name || !state) continue
      const hours = /<div class="heure">([\s\S]*?)<\/div>/.exec(entry)?.[1]
      lifts.push({
        name: decode(name),
        type: BULLETIN_LIFTS[type],
        state: BULLETIN_STATE[state] ?? 'CLOSED',
        hours: hours ? decode(hours) || null : null,
        sector: sector || null,
      })
    }
  }
  return { updatedAt: null, lifts }
}
