#!/usr/bin/env node
// Lists the requests a page makes (XHR/fetch and scripts), to find a resort's live lift-status feed.
//
//   node tools/record_requests.mjs "<openings page URL>" [--seconds 15]
import puppeteer from 'puppeteer-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [url] = process.argv.slice(2)
if (!url) {
  console.error('Usage: node tools/record_requests.mjs "<page URL>" [--seconds 15]')
  process.exit(2)
}
const seconds = Number(process.argv.includes('--seconds') ? process.argv[process.argv.indexOf('--seconds') + 1] : 15)
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const profile = mkdtempSync(join(tmpdir(), 'skimapper-record-'))
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir: profile })
try {
  const page = await browser.newPage()
  page.on('request', (r) => {
    if (!['xhr', 'fetch'].includes(r.resourceType())) return
    const body = r.postData()
    console.log(`${r.method()} ${r.url()}${body ? `\n    body: ${body.slice(0, 300)}` : ''}`)
  })
  page.on('response', async (r) => {
    if (!['xhr', 'fetch'].includes(r.request().resourceType())) return
    console.log(`  ← ${r.status()} ${r.headers()['content-type'] ?? ''} ${r.url().slice(0, 120)}`)
  })
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 60_000 })
  await new Promise((r) => setTimeout(r, seconds * 1000))
} finally {
  await browser.close()
  rmSync(profile, { recursive: true, force: true })
}
