#!/usr/bin/env node
// Opens SkiMapper in headless Chrome like a first-time visitor, taps a resort tile, waits for the plan
// screen, counts the From suggestions, optionally waits for live lift status, and saves a screenshot.
//
//   node tools/smoke_test.mjs "<name on the tile>" [--url URL] [--lift-status] [--out file.png]
import puppeteer from 'puppeteer-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const tileName = args.find((a, i) => !a.startsWith('--') && !['--url', '--out'].includes(args[i - 1]))
if (!tileName) {
  console.error('Usage: node tools/smoke_test.mjs "<name on the tile>" [--url URL] [--lift-status] [--out file.png]')
  process.exit(2)
}
const url = option('--url', 'https://skimapper.vercel.app/')
const out = option('--out', join(tmpdir(), `skimapper-smoke-${Date.now()}.png`))
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const profile = mkdtempSync(join(tmpdir(), 'skimapper-smoke-'))
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir: profile })
const errors = []
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 412, height: 900 })
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(url, { waitUntil: 'networkidle0' })

  const tiles = await page.$$('.resort-tile')
  let tapped = false
  for (const t of tiles) {
    if ((await t.evaluate((e) => e.textContent)).includes(tileName)) {
      await t.click()
      tapped = true
      break
    }
  }
  if (!tapped) throw new Error(`No tile named "${tileName}" (${tiles.length} tiles)`)
  const started = Date.now()
  await page.waitForSelector('.plan-form', { timeout: 120_000 })
  console.log(`Plan screen after ${((Date.now() - started) / 1000).toFixed(1)} s`)

  const from = (await page.$$('input[role=combobox]'))[0]
  await from.click()
  await page.waitForSelector('[role=option]', { timeout: 10_000 })
  await new Promise((r) => setTimeout(r, 500))
  console.log(`From suggestions: ${(await page.$$('[role=option]')).length}`)
  await page.keyboard.press('Escape')

  if (args.includes('--lift-status')) {
    await page.waitForFunction(() => /lifts open|unavailable/.test(document.querySelector('.lift-status-head')?.textContent ?? ''), { timeout: 60_000 })
    console.log(`Lift status: ${await page.$eval('.lift-status-head', (e) => e.textContent.replace('Refresh', '').trim())}`)
  }
  await page.screenshot({ path: out })
  console.log(`Screenshot: ${out}`)
} finally {
  await browser.close()
  rmSync(profile, { recursive: true, force: true })
}
if (errors.length) {
  console.error('Page errors:\n  ' + errors.join('\n  '))
  process.exit(1)
}
