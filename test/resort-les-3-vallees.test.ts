import { describe, expect, test } from 'vitest'
import { loadResort } from './helpers'
import { checkCoverage, checkReachable, fastestSteps, loadOfficial } from './verified'

describe('Les 3 Vallées', () => {
  const r = loadResort('les-3-vallees')
  const official = loadOfficial('les-3-vallees')
  const steps = (from: string, to: string, level: 'GREEN' | 'BLUE' | 'RED' | 'BLACK') => fastestSteps(r, from, to, level)

  test('coverage of the official list, every colour as on the 2026-27 maps', () => {
    // 329/386 slopes (the rest: beginner and fun zones, snowparks, reserved race stadiums, names no map draws),
    // 146/158 lifts (the rest: magic carpets missing from the ski data).
    checkCoverage(r, official, 0.84, 12)
  })

  test('every valley reaches the whole area (Orelle and Brides valley lifts and the Freeride Lab aside)', () => {
    for (const start of ['Péclet', 'Bruyères 1', 'Pas du Lac 1', 'Verdons']) checkReachable(r, official, [start], 3)
  })

  test('off-piste itineraries, couloirs, race stadiums and the ski-jump funicular are removed', () => {
    const names = new Set(r.graph.ways.map((w) => w.name))
    for (const n of ['Couloir des Belges', 'Couloir Emile Allais', 'Couloir sous les Cables', 'Itinéraire du Mont Vallon',
      'Le Lac de Lou par la Masse', 'Caron-Lac du Lou', 'Bouchet - Lory', 'Stade de compétition', 'Stade Yannick Richard',
      'Stade Courchevel 1850', 'Funiculaire des Tremplins de Courchevel', 'Brelin', "Roc'n'Bob"])
      expect(names.has(n), n).toBe(false)
    for (const n of ['Sapins', 'Arolles', 'Couloir Tournier', 'Grand Couloir']) expect(names.has(n), n).toBe(true)
  })

  test('Val Thorens ↔ Méribel over the Col de la Chambre, no green way across', () => {
    const there = steps('Péclet', 'Pas du Lac 1', 'BLUE')
    expect(there).toContain('Funitel 3 Vallées')
    expect(there).toContain('Lac de la Chambre Bleue')
    expect(steps('Péclet', 'Pas du Lac 1', 'GREEN')).toBe('noRoute')
    const back = steps('Pas du Lac 1', 'Péclet', 'BLUE')
    expect(back).toContain('Côte Brune')
    expect(back).toContain('Pluviomètre')
  })

  test('Les Menuires ↔ Méribel (Mont de la Chambre, Roc des 3 Marches)', () => {
    // Blue crosses on Lac de la Chambre Bleue, reached by Mont de la Chambre or by Bruyères 2: with
    // gradient-based times the two are within a minute of each other.
    const blue = steps('Bruyères 1', 'Pas du Lac 1', 'BLUE')
    expect(blue).toContain('Lac de la Chambre Bleue')
    expect(blue.includes('Mont de la Chambre') || blue.includes('Bruyères 2')).toBe(true)
    const red = steps('Bruyères 1', 'Pas du Lac 1', 'RED')
    expect(red).toContain('Roc 2')
    expect(red).toContain('Mouflon')
    expect(steps('Pas du Lac 1', 'Bruyères 1', 'BLUE')).toContain('Côte Brune')
  })

  test('Méribel ↔ Courchevel (Saulire, Col de la Loze)', () => {
    // From the Saulire top a blue way follows the ridge to the Pas du Lac and Biche (Méribel map).
    expect(steps('Saulire', 'Pas du Lac 1', 'BLUE')).toEqual(expect.arrayContaining(['Saulire', 'Biche']))
    expect(steps('Rhodos 1', 'La Tania', 'BLUE')).toEqual(expect.arrayContaining(['Loze', 'Col de la Loze']))
    expect(steps('La Tania', 'Rhodos 1', 'BLUE')).toEqual(expect.arrayContaining(['Dou des Lanches', 'Boulevard de la Loze']))
    expect(steps('Pas du Lac 1', 'Verdons', 'RED')).toEqual(expect.arrayContaining(['Pas du Lac 2', 'Combe de la Saulire']))
  })

  test('Val Thorens ↔ Orelle', () => {
    expect(steps('Péclet', 'Orelle Caron', 'BLUE')).toEqual(expect.arrayContaining(['Thorens', 'Lory']))
    expect(steps('Orelle Caron', 'Péclet', 'BLUE')).toEqual(expect.arrayContaining(['Rosaël', 'Chamois']))
  })

  test('junctions inside the valleys follow the maps', () => {
    // Pâturages starts at the Sunny Express top (Les Menuires map), Chardonneret at the Pas du Lac mid-station.
    expect(steps('Sunny Express', 'Paturages', 'BLUE')).toEqual(['Sunny Express'])
    expect(steps('Pas du Lac 2', 'Adret', 'BLUE')[0]).toBe('Chardonneret Bleue')
    // Provères ends at the Grangettes gondola in Courchevel Village.
    expect(steps('Cospillot', 'Grangettes', 'BLUE')).not.toBe('noRoute')
  })

  test('Olympe 2 stops at Le Raffort: skiers from the Raffort run board there', () => {
    const olympe2 = r.graph.ways.findIndex((w) => w.name === 'Olympe 2')
    expect(r.graph.ways[olympe2].stops?.length).toBe(3)
    const raffortBottom = r.graph.ways.filter((w) => w.name === 'Raffort').map((w) => w.nodes.at(-1)!)
    const seen = r.router.reachable(raffortBottom, 'BLACK')
    expect(seen[r.graph.ways[olympe2].nodes.at(-1)!]).toBe(1)
  })
})
