import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { suggestResorts } from '../src/core/graph/resortSearch'
import { parseSkiAreaIndex, searchSkiAreas } from '../src/core/skidata/skidata'

describe('resort search suggestions', () => {
  const index = parseSkiAreaIndex(readFileSync('public/skiareas/index.json', 'utf8'))
  const names = (q: string, i: typeof index | null = index) => suggestResorts(i, q).map((s) => `${s.kind}:${s.name}`)

  test('nothing for an empty query', () => {
    expect(suggestResorts(index, '  ')).toEqual([])
  })

  test('a village of a verified resort suggests that resort first, through the village name', () => {
    const [first] = suggestResorts(index, 'meribel')
    expect(first.kind).toBe('known')
    expect(first.name).toBe('Les 3 Vallées')
    expect(first.detail).toContain('Méribel')
  })

  test('OpenSkiData areas are suggested as you type, biggest first', () => {
    const found = suggestResorts(index, 'zerma')
    expect(found[0]).toMatchObject({ kind: 'area' })
    expect(found[0].name.toLowerCase()).toContain('zermatt')
  })

  test('an area inside a verified resort is replaced by that resort', () => {
    // Val Thorens is its own OpenSkiData area but lies inside Les 3 Vallées.
    const found = names('val thorens')
    expect(found).toContain('known:Les 3 Vallées')
    expect(found.filter((n) => n.startsWith('area:')).some((n) => n.toLowerCase().includes('thorens'))).toBe(false)
  })

  test("an area inside a verified resort suggests it only when the area's name matches word by word", () => {
    // "les ar" is inside "Les Planards" (Chamonix) but starts no word of it.
    expect(names('les ar').filter((n) => n.startsWith('known:'))).toEqual(['known:Paradiski'])
  })

  test('areas whose words start with the query come before mid-word matches', () => {
    const area = (id: string, name: string, places: string[], runs: number) => ({ id, name, places, country: null, bounds: { south: 0, west: 0, north: 1, east: 1 }, runs, lifts: 1 })
    const small = [
      area('mid-name', 'Villars', [], 500), // "ar" inside a word of the name
      area('name-2', 'Big Area', ['Planards'], 400), // "Area" starts a word of the name
      area('place', 'Somewhere', ['Les Arves'], 10), // starts words of a place
      area('name', 'Les Arcs Bas', [], 5), // starts words of the name
    ]
    expect(searchSkiAreas(small, 'les ar').map((a) => a.id)).toEqual(['name', 'place'])
    expect(searchSkiAreas(small, 'ar').map((a) => a.id)).toEqual(['name-2', 'name', 'place', 'mid-name'])
  })

  test('without the ski area list (loading or offline), verified resorts are still suggested', () => {
    expect(names('chamonix', null)).toEqual(['known:Chamonix Mont-Blanc'])
    expect(names('zermatt', null)).toEqual([])
  })

  test('at most 12 suggestions', () => {
    expect(suggestResorts(index, 'a').length).toBeLessThanOrEqual(12)
  })
})
