import type { Bounds } from '../model/model'
import { fold } from '../model/names'
import type { LiftStatusConfig } from '../status/liftStatus'
import type { ResortOverrides } from './overrides'
import tignesOverrides from '../../resorts/tignes-val-disere/overrides.json'
import tignesOfficial from '../../resorts/tignes-val-disere/official.json'
import tignesLiftStatus from '../../resorts/tignes-val-disere/lift-status.json'
import troisValleesOverrides from '../../resorts/les-3-vallees/overrides.json'
import troisValleesOfficial from '../../resorts/les-3-vallees/official.json'
import paradiskiOverrides from '../../resorts/paradiski/overrides.json'
import paradiskiOfficial from '../../resorts/paradiski/official.json'
import paradiskiLiftStatus from '../../resorts/paradiski/lift-status.json'
import chamonixOverrides from '../../resorts/chamonix/overrides.json'
import chamonixOfficial from '../../resorts/chamonix/official.json'
import chamonixLiftStatus from '../../resorts/chamonix/lift-status.json'
import serreChevalierOverrides from '../../resorts/serre-chevalier/overrides.json'
import serreChevalierOfficial from '../../resorts/serre-chevalier/official.json'
import laClusazOverrides from '../../resorts/la-clusaz/overrides.json'
import laClusazOfficial from '../../resorts/la-clusaz/official.json'
import laClusazLiftStatus from '../../resorts/la-clusaz/lift-status.json'
import whistlerBlackcombOverrides from '../../resorts/whistler-blackcomb/overrides.json'
import whistlerBlackcombOfficial from '../../resorts/whistler-blackcomb/official.json'
import whistlerBlackcombLiftStatus from '../../resorts/whistler-blackcomb/lift-status.json'
import mammothOverrides from '../../resorts/mammoth/overrides.json'
import mammothOfficial from '../../resorts/mammoth/official.json'
import whitefishLiftStatus from '../../resorts/whitefish/lift-status.json'
import jacksonHoleLiftStatus from '../../resorts/jackson-hole/lift-status.json'
import banffSunshineLiftStatus from '../../resorts/banff-sunshine/lift-status.json'
import lakeLouiseLiftStatus from '../../resorts/lake-louise/lift-status.json'
import whitefishOverrides from '../../resorts/whitefish/overrides.json'
import whitefishOfficial from '../../resorts/whitefish/official.json'
import jacksonHoleOverrides from '../../resorts/jackson-hole/overrides.json'
import jacksonHoleOfficial from '../../resorts/jackson-hole/official.json'
import banffSunshineOverrides from '../../resorts/banff-sunshine/overrides.json'
import banffSunshineOfficial from '../../resorts/banff-sunshine/official.json'
import lakeLouiseOverrides from '../../resorts/lake-louise/overrides.json'
import lakeLouiseOfficial from '../../resorts/lake-louise/official.json'

/** A resort whose OSM data was checked against its official piste map. */
export interface KnownResort {
  id: string
  name: string
  bounds: Bounds
  /**
   * OpenSkiData ski areas (stable ids, as in public/skiareas/index.json) that make up the resort, when the box
   * also holds a neighbour: the extractor (tools/build_openskidata.py) then keeps only their runs and lifts.
   */
  skiAreas?: string[]
  overrides: ResortOverrides
  /** Other names people search for: villages and resorts of the ski area. */
  aliases: string[]
  /** The main villages, shown on the tile (2–4). */
  villages: string[]
  /** Slopes and lifts on the official list (official.json). */
  officialSlopes: number
  officialLifts: number
  /** Sky gradient (top, bottom) of the tile: one unlike the others. */
  tileSky: [string, string]
  /** Live lift openings, when the resort publishes them (served by api/lift-status.ts). */
  liftStatus?: LiftStatusConfig
}

type Official = { slopes: unknown[]; lifts: unknown[] }
const counts = (o: Official) => ({ officialSlopes: o.slopes.length, officialLifts: o.lifts.length })

export const TIGNES_VAL_DISERE: KnownResort = {
  id: 'tignes-val-disere',
  name: "Tignes – Val d'Isère",
  bounds: { south: 45.4, west: 6.855, north: 45.515, east: 7.08 },
  overrides: tignesOverrides as unknown as ResortOverrides,
  aliases: ['Tignes', "Val d'Isère", 'Espace Killy', 'Tignes Le Lac', 'Val Claret', 'Tignes 1800', 'Les Brévières', 'Le Fornet', 'La Daille'],
  villages: ['Tignes', "Val d'Isère"],
  ...counts(tignesOfficial as Official),
  tileSky: ['#311b92', '#7986cb'],
  liftStatus: tignesLiftStatus as LiftStatusConfig,
}

export const LES_3_VALLEES: KnownResort = {
  id: 'les-3-vallees',
  name: 'Les 3 Vallées',
  bounds: { south: 45.2, west: 6.48, north: 45.456, east: 6.68 },
  overrides: troisValleesOverrides as unknown as ResortOverrides,
  aliases: ['Val Thorens', 'Les Menuires', 'Saint-Martin-de-Belleville', 'Méribel', 'Méribel-Mottaret', 'Courchevel', 'La Tania', 'Brides-les-Bains', 'Orelle'],
  villages: ['Val Thorens', 'Les Menuires', 'Méribel', 'Courchevel'],
  ...counts(troisValleesOfficial as Official),
  tileSky: ['#0d47a1', '#4fc3f7'],
}

export const PARADISKI: KnownResort = {
  id: 'paradiski',
  name: 'Paradiski',
  bounds: { south: 45.446, west: 6.621, north: 45.624, east: 6.892 },
  overrides: paradiskiOverrides as unknown as ResortOverrides,
  aliases: ['Les Arcs', 'Arc 1600', 'Arc 1800', 'Arc 1950', 'Arc 2000', 'Peisey-Vallandry', 'Villaroger', 'La Plagne', 'Plagne Centre', 'Belle Plagne', 'Montchavin', 'Les Coches', 'Montalbert', 'Champagny'],
  villages: ['Les Arcs', 'Peisey-Vallandry', 'La Plagne', 'Champagny'],
  ...counts(paradiskiOfficial as Official),
  tileSky: ['#1b5e20', '#81c784'],
  liftStatus: paradiskiLiftStatus as LiftStatusConfig,
}

/** Four ski areas with no ski link between them (one lift pass): routes stay inside one area. */
export const CHAMONIX: KnownResort = {
  id: 'chamonix',
  name: 'Chamonix Mont-Blanc',
  bounds: { south: 45.866, west: 6.722, north: 46.05, east: 6.978 },
  // Not Flaine (Le Grand Massif), Passy - Plaine Joux, Megève or Saint-Gervais' Evasion Mont Blanc in the box.
  skiAreas: ['osm-way-642247840', 'osm-way-642251577', 'osm-way-642249053', 'osm-relation-5993393', 'osm-way-642256846', 'osm-way-294934330', 'osm-way-642270217', 'osm-way-642252996', 'osm-way-642233789'],
  overrides: chamonixOverrides as unknown as ResortOverrides,
  aliases: ['Chamonix', 'Brévent', 'Flégère', 'Grands Montets', 'Argentière', 'Balme', 'Le Tour', 'Vallorcine', 'Les Houches', 'Prarion'],
  villages: ['Brévent-Flégère', 'Grands Montets', 'Balme', 'Les Houches'],
  ...counts(chamonixOfficial as Official),
  tileSky: ['#4a148c', '#ce93d8'],
  liftStatus: chamonixLiftStatus as LiftStatusConfig,
}

export const SERRE_CHEVALIER: KnownResort = {
  id: 'serre-chevalier',
  name: 'Serre Chevalier',
  bounds: { south: 44.883, west: 6.481, north: 44.979, east: 6.638 },
  overrides: serreChevalierOverrides as unknown as ResortOverrides,
  aliases: ['Serre Chevalier Vallée', 'Briançon', 'Chantemerle', 'Villeneuve', 'La Salle-les-Alpes', 'Le Monêtier-les-Bains', 'Monêtier', 'Saint-Chaffrey'],
  villages: ['Briançon', 'Chantemerle', 'Villeneuve', 'Le Monêtier'],
  ...counts(serreChevalierOfficial as Official),
  tileSky: ['#e65100', '#ffcc80'],
}

export const LA_CLUSAZ: KnownResort = {
  id: 'la-clusaz',
  name: 'La Clusaz – Manigod',
  bounds: { south: 45.85, west: 6.393, north: 45.918, east: 6.509 },
  overrides: laClusazOverrides as unknown as ResortOverrides,
  aliases: ['La Clusaz', 'Manigod', 'Croix Fry', 'Merdassier', "L'Étale", 'Beauregard', "L'Aiguille", 'Balme', 'Aravis'],
  villages: ['La Clusaz', 'Manigod'],
  ...counts(laClusazOfficial as Official),
  tileSky: ['#006064', '#80deea'],
  liftStatus: laClusazLiftStatus as LiftStatusConfig,
}

export const WHITEFISH: KnownResort = {
  id: 'whitefish',
  name: 'Whitefish Mountain Resort',
  bounds: { south: 48.465, west: -114.382, north: 48.526, east: -114.312 },
  overrides: whitefishOverrides as unknown as ResortOverrides,
  aliases: ['Whitefish', 'Whitefish Mountain', 'Big Mountain', 'Whitefish Montana', 'Big Mountain Village', 'Base Lodge', 'Summit House', 'Hellroaring Basin', 'North Side', 'Flower Point', 'Big Creek', 'Grand Junction'],
  villages: ['Village', 'Base Lodge', 'Summit House', 'North Side'],
  ...counts(whitefishOfficial as Official),
  tileSky: ['#1a237e', '#9fa8da'],
  liftStatus: whitefishLiftStatus as LiftStatusConfig,
}

export const JACKSON_HOLE: KnownResort = {
  id: 'jackson-hole',
  name: 'Jackson Hole',
  bounds: { south: 43.571, west: -110.884, north: 43.618, east: -110.815 },
  overrides: jacksonHoleOverrides as unknown as ResortOverrides,
  aliases: ['Jackson Hole Mountain Resort', 'JHMR', 'Teton Village', 'Jackson', 'Jackson Hole Wyoming', 'Rendezvous Mountain', 'Après Vous Mountain', 'Casper', "Corbet's"],
  villages: ['Teton Village', 'Rendezvous Mountain', 'Après Vous'],
  ...counts(jacksonHoleOfficial as Official),
  tileSky: ['#3e2723', '#bcaaa4'],
  liftStatus: jacksonHoleLiftStatus as LiftStatusConfig,
}

export const BANFF_SUNSHINE: KnownResort = {
  id: 'banff-sunshine',
  name: 'Banff Sunshine Village',
  bounds: { south: 51.06, west: -115.8, north: 51.123, east: -115.738 },
  overrides: banffSunshineOverrides as unknown as ResortOverrides,
  aliases: ['Sunshine Village', 'Sunshine', 'Banff Sunshine', 'Banff', "Goat's Eye", "Goat's Eye Mountain", 'Lookout Mountain', 'Mount Standish', 'Standish', 'Sunshine Meadows', 'Bourgeau', 'Sunshine Village Gondola'],
  villages: ['Sunshine Village', "Goat's Eye", 'Gondola Base'],
  ...counts(banffSunshineOfficial as Official),
  tileSky: ['#f9a825', '#fff59d'],
  liftStatus: banffSunshineLiftStatus as LiftStatusConfig,
}

export const LAKE_LOUISE: KnownResort = {
  id: 'lake-louise',
  name: 'Lake Louise',
  bounds: { south: 51.426, west: -116.173, north: 51.485, east: -116.092 },
  overrides: lakeLouiseOverrides as unknown as ResortOverrides,
  aliases: ['Lake Louise Ski Resort', 'Ski Louise', 'Lake Louise Ski Area', 'Lake Louise Mountain Resort', 'Whitehorn', 'Temple', 'Larch', 'Paradise', 'Back Bowls', 'West Bowl', "Richardson's Ridge", 'Banff', 'Banff National Park'],
  villages: ['Lake Louise', 'Whitehorn', 'Temple Lodge', 'Larch'],
  ...counts(lakeLouiseOfficial as Official),
  tileSky: ['#004d40', '#80cbc4'],
  liftStatus: lakeLouiseLiftStatus as LiftStatusConfig,
}

export const WHISTLER_BLACKCOMB: KnownResort = {
  id: 'whistler-blackcomb',
  name: 'Whistler Blackcomb',
  bounds: { south: 50.033, west: -123.001, north: 50.128, east: -122.855 },
  overrides: whistlerBlackcombOverrides as unknown as ResortOverrides,
  aliases: ['Whistler', 'Blackcomb', 'Whistler Mountain', 'Blackcomb Mountain', 'Whistler Village', 'Upper Village', 'Blackcomb Base', 'Creekside', 'Whistler Creekside', 'Base 2', 'Peak 2 Peak'],
  villages: ['Whistler Village', 'Upper Village', 'Creekside'],
  ...counts(whistlerBlackcombOfficial as Official),
  tileSky: ['#01579b', '#b3e5fc'],
  liftStatus: whistlerBlackcombLiftStatus as LiftStatusConfig,
}

export const MAMMOTH: KnownResort = {
  id: 'mammoth',
  name: 'Mammoth Mountain',
  bounds: { south: 37.616, west: -119.064, north: 37.662, east: -118.977 },
  overrides: mammothOverrides as unknown as ResortOverrides,
  aliases: ['Mammoth', 'Mammoth Lakes', 'Main Lodge', 'Canyon Lodge', 'Eagle Lodge', 'The Village', 'Village at Mammoth', 'McCoy Station', 'Panorama Gondola', 'The Outpost', 'Chair 2 Parking Lot'],
  villages: ['Main Lodge', 'Canyon Lodge', 'Eagle Lodge', 'The Village'],
  ...counts(mammothOfficial as Official),
  tileSky: ['#bf360c', '#ffab91'],
  // No live lift status: the only feed (Alterra MtnFeed) needs a token from the site's code. See
  // src/resorts/mammoth/lift-status.json.
}

export const KNOWN_RESORTS: KnownResort[] = [LES_3_VALLEES, PARADISKI, TIGNES_VAL_DISERE, CHAMONIX, SERRE_CHEVALIER, LA_CLUSAZ, WHITEFISH, JACKSON_HOLE, BANFF_SUNSHINE, LAKE_LOUISE, WHISTLER_BLACKCOMB, MAMMOTH]

export const knownResortById = (id: string): KnownResort | undefined => KNOWN_RESORTS.find((r) => r.id === id)

/** The name or village that [query] matches ("meribel" → "Méribel"), or null. */
export function matchResort(resort: KnownResort, query: string): string | null {
  const q = fold(query)
  if (!q) return null
  return (
    [resort.name, ...resort.aliases].find((candidate) => {
      const f = fold(candidate)
      return f.startsWith(q) || f.includes(` ${q}`) || q.startsWith(f)
    }) ?? null
  )
}

/** Raise when the way the builder applies overrides changes: saved resorts are then rebuilt. */
const BUILDER_REVISION = 5

/** Changes whenever a verified resort's corrections (or the builder) change. */
export function resortDataVersion(known: KnownResort): string {
  const text = JSON.stringify([BUILDER_REVISION, known.bounds, known.overrides])
  let h = 0x811c9dc5 // FNV-1a
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}
